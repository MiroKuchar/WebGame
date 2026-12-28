import type { RegionId } from '../data/regions';
import { create } from 'zustand';
import { applyAction } from '../engine/actions';
import { newGame } from '../engine/newGame';
import { dayOf } from '../engine/calendar';
import type { GameAction, GameState, VillageId } from '../engine/types';
import { playerVillages } from '../engine/world';
import type { Difficulty } from '../data/tribes';
import type { WorldSizeId } from '../data/worldSize';
import type { WorldSpeed } from '../data/speed';
import { CULTURE_IDS, type CultureId } from '../data/cultures';
import { createSaveService, exportGame, importGame, slotOf, type SaveMeta, type SlotId } from './persistence';

export type View = 'village' | 'map' | 'reports' | 'tribes' | 'warlord' | 'chronicle';

export interface NewGameSettings {
  seed?: number;
  difficulty: Difficulty;
  culture: CultureId;
  ironman: boolean;
  speed?: WorldSpeed;
  size?: WorldSizeId;
  /** Which part of the land the player starts in. */
  region?: RegionId;
}

export interface ObserverSettings {
  seed?: number;
  difficulty: Difficulty;
  speed?: WorldSpeed;
  size?: WorldSizeId;
}

/** Time passing is saved at most this often (real ms); the player's own moves are saved at once. */
const AUTOSAVE_EVERY_MS = 10_000;

interface Store {
  game: GameState | null;
  view: View;
  /** Report open in the reports view. */
  openReportId: string | null;
  /** Map tile selected in the map view. */
  mapSelection: { x: number; y: number } | null;
  activeVillageId: VillageId | null;
  /** Every save on this device, newest first. */
  saves: SaveMeta[];
  /** The in-game menu (save, load, export, quit). */
  menuOpen: boolean;
  ready: boolean;
  error: string | null;
  notice: string | null;

  init(): Promise<void>;
  setView(view: View): void;
  openReport(id: string): void;
  selectTile(tile: { x: number; y: number } | null): void;
  setActiveVillage(id: VillageId): void;
  setMenuOpen(open: boolean): void;
  startNewGame(settings: NewGameSettings): void;
  /** A world of AI clans only, to watch. Never saved. */
  startObserver(settings: ObserverSettings): void;
  /** Opens an observed world that has been played on already. */
  openObserved(game: GameState): void;
  continueLatest(): Promise<void>;
  loadSlot(slot: SlotId): Promise<void>;
  saveToSlot(slot: SlotId, name?: string): Promise<void>;
  deleteSlot(slot: SlotId): Promise<void>;
  /** Downloads the running game as a .json file. */
  exportCurrent(): void;
  importFile(text: string): void;
  dispatch(action: GameAction): void;
  quitToMenu(): void;
  clearError(): void;
}

const saves = createSaveService();

const firstPlayerVillage = (game: GameState) => playerVillages(game)[0]?.id ?? null;
const freshGameId = () => `g${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

/** A new world of AI clans only. */
export function observedWorld({ seed, difficulty, speed, size }: ObserverSettings): GameState {
  const s = seed ?? Date.now() >>> 0;
  return newGame(s, difficulty, CULTURE_IDS[s % CULTURE_IDS.length], { observer: true, gameId: freshGameId(), speed, size });
}

/** Screen state for a game that has just been opened. */
const opened = (game: GameState) => ({
  game,
  activeVillageId: firstPlayerVillage(game),
  error: null,
  view: 'village' as View,
  openReportId: null,
  mapSelection: null,
  menuOpen: false,
});

export const useGame = create<Store>((setState, getState) => {
  const refreshSaves = async () => setState({ saves: await saves.list() });
  let pending: ReturnType<typeof setTimeout> | null = null;
  /** Saves now, stamped with the real time so the time away can be played out on return. */
  const persist = (game: GameState) => {
    if (pending) clearTimeout(pending);
    pending = null;
    // An observed world is never saved: it must not take the place of the player's own autosave.
    if (game.observer) return;
    saves
      .autosave({ ...game, realAt: Date.now() })
      .then(refreshSaves)
      .catch((e) => console.error('Autosave failed', e));
  };
  /** Saves soon: time passing is saved every few seconds, not on every tick. */
  const persistSoon = () => {
    if (pending) return;
    pending = setTimeout(() => {
      pending = null;
      const g = getState().game;
      if (g) persist(g);
    }, AUTOSAVE_EVERY_MS);
  };
  // Leaving the page saves what there is, so the time away starts from the right moment.
  if (typeof window !== 'undefined') {
    const flush = () => {
      const g = getState().game;
      if (g && pending) persist(g);
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());
  }
  const fail = (reason: string) => setState({ error: reason });

  return {
    game: null,
    view: 'village',
    openReportId: null,
    mapSelection: null,
    activeVillageId: null,
    saves: [],
    menuOpen: false,
    ready: false,
    error: null,
    notice: null,

    async init() {
      const list = await saves.list().catch(() => []);
      setState({ saves: list, ready: true });
    },

    startNewGame({ seed, difficulty, culture, ironman, speed, size, region }) {
      const game = newGame(seed, difficulty, culture, { ironman, gameId: freshGameId(), speed, size, region });
      persist(game);
      setState(opened(game));
    },

    startObserver: (settings) => getState().openObserved(observedWorld(settings)),

    openObserved: (game) => setState({ ...opened(game), view: 'map' }),

    async continueLatest() {
      const latest = await saves.latest();
      if (latest) await getState().loadSlot(latest.slot);
    },

    async loadSlot(slot) {
      if (getState().game?.ironman) return fail('Ironman games cannot load other saves.');
      const r = await saves.load(slot);
      if (!r.ok) return fail(r.reason);
      // Play goes on in the autosave, so a manual slot stays as it was saved. The live world (the autosave,
      // an Ironman game) has gone on while closed, and the clock plays that time out as it opens; a manual
      // slot is a moment kept on purpose, so it picks up exactly where it was saved.
      setState(opened(slot === slotOf(r.value) ? r.value : { ...r.value, realAt: undefined }));
    },

    async saveToSlot(slot, name) {
      const { game } = getState();
      if (!game) return;
      const r = await saves.saveTo({ ...game, realAt: Date.now() }, slot, name);
      if (!r.ok) return fail(r.reason);
      await refreshSaves();
      setState({ notice: `Saved as “${r.value.name}”.` });
    },

    async deleteSlot(slot) {
      await saves.remove(slot);
      await refreshSaves();
    },

    exportCurrent() {
      const { game } = getState();
      if (!game) return;
      const r = exportGame({ ...game, realAt: Date.now() });
      if (!r.ok) return fail(r.reason);
      const blob = new Blob([r.value], { type: 'application/json' });
      const a = document.createElement('a');
      const capital = playerVillages(game)[0]?.name ?? 'tribe';
      a.href = URL.createObjectURL(blob);
      a.download = `emberwild-${capital.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-day${dayOf(game.time)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },

    importFile(text) {
      if (getState().game?.ironman) return fail('Ironman games cannot load other saves.');
      const r = importGame(text);
      if (!r.ok) return fail(r.reason);
      setState({ ...opened({ ...r.value, realAt: undefined }), notice: 'Game imported.' });
    },

    dispatch(action) {
      const { game } = getState();
      if (!game) return;
      const result = applyAction(game, action);
      if (!result.ok) {
        setState({ error: result.error });
        return;
      }
      if (action.type === 'advance') persistSoon();
      else persist(result.state);
      // The active village may have fallen: switch to another one.
      const active = getState().activeVillageId;
      const stillMine = active && result.state.villages[active]?.owner === 'player';
      setState({ game: result.state, error: null, activeVillageId: stillMine ? active : firstPlayerVillage(result.state) });
    },

    quitToMenu() {
      const { game } = getState();
      if (game) persist(game);
      setState({ game: null, activeVillageId: null, menuOpen: false });
    },

    clearError: () => setState({ error: null, notice: null }),

    setView: (view) => setState({ view }),

    setMenuOpen: (menuOpen) => setState({ menuOpen }),

    openReport(id) {
      const { game } = getState();
      const report = game?.reports.find((r) => r.id === id);
      if (!report) return;
      setState({ view: 'reports', openReportId: id });
      if (!report.read) getState().dispatch({ type: 'markReportRead', reportId: id });
    },

    selectTile: (tile) => setState({ mapSelection: tile }),

    setActiveVillage(id) {
      const v = getState().game?.villages[id];
      if (v?.owner === 'player') setState({ activeVillageId: id });
    },
  };
});

/** Active village of the current game. Only use under a component that renders when a game is loaded. */
export const useActiveVillage = () =>
  useGame((s) => (s.game && s.activeVillageId ? s.game.villages[s.activeVillageId] : null));

/** The loaded game. Only use under a component that renders when a game is loaded. */
export const useGameState = (): GameState => {
  const game = useGame((s) => s.game);
  if (!game) throw new Error('No game loaded');
  return game;
};

// Dev only: expose the store for debugging and browser tests (window.__emberwild.getState()).
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __emberwild: typeof useGame }).__emberwild = useGame;
