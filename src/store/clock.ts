import { create } from 'zustand';
import type { GameState } from '../engine/types';
import { useGame } from './gameStore';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../data/achievements';
import { seasonOf } from '../data/seasons';

/**
 * Live days: the calendar runs on its own. The engine still resolves whole days (one `endTurn` each),
 * the clock only decides when. Speed 0 is paused. Overlays (menu, wiki, war room, dialogs) hold the
 * clock while they are open without changing the chosen speed.
 */
export type Speed = 0 | 1 | 2 | 4 | 8 | 16;
export const SPEEDS: Speed[] = [1, 2, 4];
/** Watching a world can go faster than playing one. */
export const OBSERVER_SPEEDS: Speed[] = [1, 2, 4, 8, 16];
/** Length of one day at normal speed. */
export const DAY_MS = 10_000;
/** Longest real-time step taken in one frame, so a background tab or a stall does not skip days. */
const MAX_STEP_MS = 250;
const SPEED_KEY = 'emberwild.speed';

const storedSpeed = (): Exclude<Speed, 0> => {
  const n = Number(typeof localStorage !== 'undefined' ? localStorage.getItem(SPEED_KEY) : 1);
  return n === 2 || n === 4 ? n : 1;
};

interface Clock {
  speed: Speed;
  /** The speed Space resumes at. */
  lastSpeed: Exclude<Speed, 0>;
  /** Share of the current day that has passed, 0–1. */
  progress: number;
  /** Open overlays that hold time still. */
  holds: number;
  setSpeed(speed: Speed): void;
  toggle(): void;
  /** Pauses, with an optional reason shown to the player. */
  pause(reason?: string): void;
  /** Ends the current day now. */
  nextDay(): void;
  /** Advances the clock by real milliseconds. Called every animation frame. */
  tick(ms: number): void;
  hold(): void;
  release(): void;
  /** Back to the start of a day, paused: for a new or loaded game. */
  reset(): void;
}

/** Whether time is passing right now. */
export const running = (c: Pick<Clock, 'speed' | 'holds'>) => c.speed > 0 && c.holds === 0;

/** Real milliseconds until something `days` day-ends away happens (e.g. a build with 2 days left). */
export function etaMs(days: number, progress: number, speed: Speed): number {
  if (!Number.isFinite(days)) return Infinity;
  return (Math.max(0, days - progress) * DAY_MS) / (speed || 1);
}

/** "0:24", "3:05", "1:02:00". */
export function formatEta(ms: number): string {
  if (!Number.isFinite(ms)) return '–';
  const s = Math.ceil(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Why the game should stop for the player after a day, if anything happened that needs them. */
export function pauseReason(before: GameState, after: GameState): string | null {
  if (after.outcome && !before.outcome) return 'The game is decided.';
  const seen = new Set(before.movements.filter((m) => m.spotted).map((m) => m.id));
  const threat = after.movements.find((m) => m.spotted && !seen.has(m.id) && m.kind !== 'return' && m.kind !== 'trade' && after.villages[m.toId]?.owner === 'player' && after.villages[m.homeId]?.owner !== 'player');
  if (threat) return `Enemy army spotted marching on ${after.villages[threat.toId].name}!`;
  const lost = before.villageOrder.find((id) => before.villages[id].owner === 'player' && after.villages[id]?.owner !== 'player');
  if (lost) return `${before.villages[lost].name} has fallen!`;
  const known = new Set(before.reports.map((r) => r.id));
  const attacked = after.reports.find((r) => !known.has(r.id) && r.kind === 'battle' && r.defenderOwner === 'player' && r.attackerOwner !== 'player');
  if (attacked?.kind === 'battle') return `${after.villages[attacked.defenderVillageId]?.name ?? 'Your village'} was attacked.`;
  return null;
}

/** Good to know, but no reason to stop: a new achievement or a new season. */
export function dayNews(before: GameState, after: GameState): string | null {
  const won = ACHIEVEMENT_IDS.filter((id) => after.stats.achievements[id] !== undefined && before.stats.achievements[id] === undefined);
  if (won.length) return `Achievement: ${won.map((id) => ACHIEVEMENTS[id].name).join(', ')}!`;
  const s = seasonOf(after.turn);
  if (s.id !== seasonOf(before.turn).id) return `${s.name} has come. ${s.description}`;
  return null;
}

export const useClock = create<Clock>((set, get) => ({
  speed: 0,
  lastSpeed: storedSpeed(),
  progress: 0,
  holds: 0,

  setSpeed(speed) {
    if (speed > 0) {
      // Only playing speeds are remembered: an observer's 16× must not carry over into a game.
      if (speed <= 4) localStorage.setItem(SPEED_KEY, String(speed));
      set({ speed, lastSpeed: speed as Exclude<Speed, 0> });
    } else set({ speed: 0 });
  },
  toggle() {
    const { speed, lastSpeed } = get();
    get().setSpeed(speed > 0 ? 0 : lastSpeed);
  },
  pause(reason) {
    set({ speed: 0 });
    if (reason) useGame.setState({ notice: `Paused: ${reason}` });
  },
  nextDay() {
    const before = useGame.getState().game;
    // A decided game stops; an observed world goes on after a clan has won.
    if (!before || (before.outcome && !before.observer)) return;
    set({ progress: 0 });
    useGame.getState().dispatch({ type: 'endTurn' });
    const after = useGame.getState().game;
    if (after && after !== before) {
      const reason = pauseReason(before, after);
      if (reason && get().speed > 0) get().pause(reason);
      else {
        const news = dayNews(before, after);
        if (news) useGame.setState({ notice: news });
      }
    }
  },
  tick(ms) {
    const c = get();
    if (!running(c)) return;
    const game = useGame.getState().game;
    if (!game || (game.outcome && !game.observer)) return;
    const progress = c.progress + (Math.min(ms, MAX_STEP_MS) * c.speed) / DAY_MS;
    if (progress >= 1) c.nextDay();
    else set({ progress });
  },
  hold: () => set((c) => ({ holds: c.holds + 1 })),
  release: () => set((c) => ({ holds: Math.max(0, c.holds - 1) })),
  reset: () => set({ speed: 0, progress: 0, lastSpeed: storedSpeed() }),
}));

// Dev only: expose the clock for browser tests.
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __emberwild_clock: typeof useClock }).__emberwild_clock = useClock;

// A new, loaded or imported game starts paused at the start of its day.
useGame.subscribe((s, prev) => {
  const a = s.game;
  const b = prev.game;
  if (a && (!b || a.gameId !== b.gameId || a.turn < b.turn)) useClock.getState().reset();
});
