import { create } from 'zustand';
import type { GameEvent, GameState } from '../engine/types';
import { nextPlayerEventAt } from '../engine/time';
import { timeStands } from '../engine/world';
import { HOURS_PER_DAY } from '../data/rules';
import { useGame } from './gameStore';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../data/achievements';
import { seasonOf } from '../data/seasons';

/**
 * Real time. The world clock runs at the world's speed (25× by default: a game hour every 2 min 24 s)
 * and never waits for the player. The engine is asked to catch up only when something the player cares
 * about is due, or a few times a second; in between, the screen works out the moment from the clock
 * (countdowns, resources ticking up).
 *
 * A played world keeps going while the game is closed: on the way back in, the time away is played
 * out (up to MAX_AWAY_HOURS), with a summary afterwards. Outside Ironman the player may pause.
 * An observer can also watch faster than the world's speed.
 */
export type Watch = 1 | 2 | 4 | 8 | 16;
export const WATCH_SPEEDS: Watch[] = [1, 2, 4, 8, 16];
/** Time away played out on return, in game hours. Anything longer is skipped. */
export const MAX_AWAY_HOURS = 10 * HOURS_PER_DAY;
/** The engine catches up at least this often (real ms), even when nothing is due. */
const SYNC_MS = 500;
/** A gap this long between frames (real ms) means the tab was hidden: play it out as time away. */
const HIDDEN_GAP_MS = 4000;
/** A catch-up goes in steps of about this long (real ms): the progress bar moves, and little time goes into redrawing. */
const CATCH_UP_STEP_MS = 120;
/** Game hours a step may cover at most. */
const CATCH_UP_MAX_HOURS = 24;
const PAUSE_ON_ATTACK_KEY = 'emberwild.pauseOnAttack';

export interface Away {
  from: number;
  to: number;
  /** Game hours skipped beyond the cap. */
  skipped: number;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'alert';
}

interface Clock {
  /** The game hour on screen. Runs ahead of the engine's time between syncs. */
  now: number;
  /** Observer only: how many times faster than the world's own speed. */
  watch: Watch;
  /** Time away being played out. */
  catchUp: { from: number; to: number; at: number } | null;
  /** What happened while the player was away, until dismissed. */
  away: Away | null;
  toasts: Toast[];
  pauseOnAttack: boolean;
  setWatch(w: Watch): void;
  /** Pauses or resumes (never in Ironman). */
  togglePause(): void;
  setPauseOnAttack(on: boolean): void;
  /** Advances the clock by real milliseconds. Called every animation frame. */
  tick(ms: number): void;
  /** Plays out time spent away (a loaded game, a hidden tab). */
  catchUpFrom(realAt: number | undefined): Promise<void>;
  dismissAway(): void;
  toast(text: string, tone?: Toast['tone']): void;
  dropToast(id: number): void;
}

/** Game hours per real millisecond for the loaded game. */
export const hoursPerMs = (game: GameState, watch: Watch): number => (game.speed.world * (game.observer ? watch : 1)) / 3_600_000;

/** Real milliseconds until a game hour, at the current pace. */
export const msUntil = (at: number, now: number, game: GameState, watch: Watch): number => Math.max(0, at - now) / hoursPerMs(game, watch);

/** "0:24", "3:05", "1:02:00", "2d 4:00:00". */
export function formatEta(ms: number): string {
  if (!Number.isFinite(ms)) return '–';
  const s = Math.ceil(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  if (d > 0) return `${d}d ${h}:${String(m).padStart(2, '0')}:${sec}`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Why the player should look now: an attack spotted, a village lost, an attack suffered, the game decided. */
export function alertReason(before: GameState, after: GameState): string | null {
  if (after.outcome && !before.outcome) return 'The game is decided.';
  const seen = new Set(before.movements.filter((m) => m.spotted).map((m) => m.id));
  const threat = after.movements.find((m) => m.spotted && !seen.has(m.id) && m.kind !== 'return' && m.kind !== 'trade' && after.villages[m.toId]?.owner === 'player' && after.villages[m.homeId]?.owner !== 'player');
  if (threat) return `Enemy army spotted marching on ${after.villages[threat.toId].name}!`;
  const lost = before.villageOrder.find((id) => before.villages[id].owner === 'player' && after.villages[id]?.owner !== 'player');
  if (lost) {
    // Whoever loses the last village starts again in a new one.
    const fresh = after.villageOrder.find((id) => !before.villages[id] && after.villages[id].owner === 'player');
    return `${before.villages[lost].name} has fallen!${fresh ? ` Your people start again at ${after.villages[fresh].name}.` : ''}`;
  }
  const known = new Set(before.reports.map((r) => r.id));
  const attacked = after.reports.find((r) => !known.has(r.id) && r.kind === 'battle' && r.defenderOwner === 'player' && r.attackerOwner !== 'player');
  if (attacked?.kind === 'battle') return `${after.villages[attacked.defenderVillageId]?.name ?? 'Your village'} was attacked.`;
  return null;
}

/** Good to know, but no reason to stop: a new achievement or a new season. */
export function worldNews(before: GameState, after: GameState): string | null {
  const won = ACHIEVEMENT_IDS.filter((id) => after.stats.achievements[id] !== undefined && before.stats.achievements[id] === undefined);
  if (won.length) return `Achievement: ${won.map((id) => ACHIEVEMENTS[id].name).join(', ')}!`;
  const s = seasonOf(after.time);
  if (s.id !== seasonOf(before.time).id) return `${s.name} has come. ${s.description}`;
  return null;
}

/** The player's own news since the last sync: builds, training, research. */
export function jobNews(before: GameState, after: GameState): GameEvent[] {
  const known = new Set(before.log);
  return after.log.filter((e) => !known.has(e) && (e.kind === 'construction' || e.kind === 'training' || e.kind === 'research'));
}

const storedPauseOnAttack = (): boolean => typeof localStorage === 'undefined' || localStorage.getItem(PAUSE_ON_ATTACK_KEY) !== '0';

let lastSync = 0;
let toastId = 0;
const MAX_TOASTS = 4;

export const useClock = create<Clock>((set, get) => {
  /** Asks the engine to catch up to `to`, then tells the player what matters. */
  const sync = (to: number, quiet = false) => {
    const before = useGame.getState().game;
    lastSync = performance.now();
    if (!before || to <= before.time) return;
    useGame.getState().dispatch({ type: 'advance', to });
    const after = useGame.getState().game;
    if (!after || after === before || quiet || after.observer) return;
    for (const e of jobNews(before, after)) get().toast(e.text, 'good');
    const alert = alertReason(before, after);
    if (alert) {
      get().toast(alert, 'alert');
      flashTitle(alert);
      if (get().pauseOnAttack && !after.ironman && !after.outcome) useGame.getState().dispatch({ type: 'setPaused', paused: true });
    } else {
      const news = worldNews(before, after);
      if (news) get().toast(news, 'info');
    }
  };

  return {
    now: 0,
    watch: 2,
    catchUp: null,
    away: null,
    toasts: [],
    pauseOnAttack: storedPauseOnAttack(),

    setWatch: (watch) => set({ watch }),

    togglePause() {
      const game = useGame.getState().game;
      if (!game || game.ironman) return;
      if (!game.paused) sync(get().now, true);
      useGame.getState().dispatch({ type: 'setPaused', paused: !game.paused });
      lastSync = performance.now();
    },

    setPauseOnAttack(on) {
      localStorage.setItem(PAUSE_ON_ATTACK_KEY, on ? '1' : '0');
      set({ pauseOnAttack: on });
    },

    tick(ms) {
      const game = useGame.getState().game;
      const c = get();
      if (!game || c.catchUp) return;
      if (game.paused || timeStands(game)) {
        if (c.now !== game.time) set({ now: game.time });
        return;
      }
      // A hidden tab gets no frames: the time it was away is played out like time away from the game.
      if (ms > HIDDEN_GAP_MS && !game.observer) {
        sync(c.now, true);
        void c.catchUpFrom(Date.now() - ms);
        return;
      }
      const now = Math.max(c.now, game.time) + Math.min(ms, HIDDEN_GAP_MS) * hoursPerMs(game, c.watch);
      const due = game.observer ? Infinity : nextPlayerEventAt(game);
      if (now >= due || performance.now() - lastSync >= SYNC_MS) sync(now);
      set({ now: Math.max(now, useGame.getState().game?.time ?? now) });
    },

    async catchUpFrom(realAt) {
      const game = useGame.getState().game;
      if (!game || game.observer || game.paused || timeStands(game) || realAt === undefined || get().catchUp) return;
      const wanted = ((Date.now() - realAt) * game.speed.world) / 3_600_000;
      if (wanted < 1 / 60) return;
      const hours = Math.min(MAX_AWAY_HOURS, wanted);
      const from = game.time;
      const to = from + hours;
      set({ catchUp: { from, to, at: from } });
      let step = 1;
      while (true) {
        const g = useGame.getState().game;
        if (!g || g.gameId !== game.gameId || timeStands(g) || g.time >= to - 1e-9) break;
        const began = performance.now();
        sync(Math.min(to, g.time + step), true);
        // Never more than twice the last step: the first ones are short, and hours get busier.
        step = Math.max(1, Math.min(CATCH_UP_MAX_HOURS, step * 2, (step * CATCH_UP_STEP_MS) / Math.max(1, performance.now() - began)));
        set({ catchUp: { from, to, at: useGame.getState().game?.time ?? to } });
        await new Promise((r) => setTimeout(r, 0));
      }
      const end = useGame.getState().game?.time ?? to;
      // A short absence (a hidden tab for a minute) needs no summary.
      const summary = end - from >= 1 ? { from, to: end, skipped: Math.max(0, wanted - hours) } : null;
      set({ catchUp: null, now: end, away: summary });
      lastSync = performance.now();
    },

    dismissAway: () => set({ away: null }),

    toast(text, tone = 'info') {
      const id = ++toastId;
      set((c) => ({ toasts: [...c.toasts, { id, text, tone }].slice(-MAX_TOASTS) }));
      setTimeout(() => get().dropToast(id), tone === 'alert' ? 9000 : 5000);
    },
    dropToast: (id) => set((c) => ({ toasts: c.toasts.filter((t) => t.id !== id) })),
  };
});

/** Flashes the tab title while the tab is in the background and something needs the player. */
function flashTitle(text: string) {
  if (typeof document === 'undefined' || !document.hidden) return;
  const was = document.title;
  let on = true;
  const timer = setInterval(() => {
    document.title = on ? `⚠ ${text}` : was;
    on = !on;
  }, 1000);
  const stop = () => {
    clearInterval(timer);
    document.title = was;
    document.removeEventListener('visibilitychange', stop);
  };
  document.addEventListener('visibilitychange', stop);
}

// Dev only: expose the clock for browser tests.
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __emberwild_clock: typeof useClock }).__emberwild_clock = useClock;

// A new, loaded or imported game: the clock jumps to its time, and time spent away is played out.
useGame.subscribe((s, prev) => {
  const a = s.game;
  const b = prev.game;
  if (!a || (b && a.gameId === b.gameId && a.time >= b.time)) return;
  useClock.setState({ now: a.time, away: null, catchUp: null, toasts: [], watch: a.observer ? 2 : useClock.getState().watch });
  lastSync = performance.now();
  if (!a.observer) void useClock.getState().catchUpFrom(a.realAt);
});
