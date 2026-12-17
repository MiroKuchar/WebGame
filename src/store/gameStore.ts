import { create } from 'zustand';
import { applyAction } from '../engine/actions';
import { newGame } from '../engine/newGame';
import type { Difficulty } from '../data/tribes';
import { CULTURE_IDS, type CultureId } from '../data/cultures';
import type { GameAction, GameState, VillageId } from '../engine/types';
import { playerVillages } from '../engine/village';
import { createSaveService, exportGame, importGame, type SaveMeta, type SlotId } from './persistence';

export type View = 'village' | 'map' | 'reports' | 'tribes' | 'warlord' | 'chronicle';

export interface NewGameSettings {
  seed?: number;
  difficulty: Difficulty;
  culture: CultureId;
  ironman: boolean;
}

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
  startObserver(settings: { seed?: number; difficulty: Difficulty }): void;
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
  const persist = (game: GameState) => {
    // An observed world is never saved: it must not take the place of the player's own autosave.
    if (game.observer) return;
    saves
      .autosave(game)
      .then(refreshSaves)
      .catch((e) => console.error('Autosave failed', e));
  };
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

    startNewGame({ seed, difficulty, culture, ironman }) {
      const game = newGame(seed, difficulty, culture, { ironman, gameId: freshGameId() });
      persist(game);
      setState(opened(game));
    },

    startObserver({ seed, difficulty }) {
      const s = seed ?? Date.now() >>> 0;
      const culture = CULTURE_IDS[s % CULTURE_IDS.length];
      const game = newGame(s, difficulty, culture, { observer: true, gameId: freshGameId() });
      setState({ ...opened(game), view: 'map' });
    },

    async continueLatest() {
      const latest = await saves.latest();
      if (latest) await getState().loadSlot(latest.slot);
    },

    async loadSlot(slot) {
      if (getState().game?.ironman) return fail('Ironman games cannot load other saves.');
      const r = await saves.load(slot);
      if (!r.ok) return fail(r.reason);
      // Play goes on in the autosave, so a manual slot stays as it was saved.
      setState(opened(r.value));
      persist(r.value);
    },

    async saveToSlot(slot, name) {
      const { game } = getState();
      if (!game) return;
      const r = await saves.saveTo(game, slot, name);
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
      const r = exportGame(game);
      if (!r.ok) return fail(r.reason);
      const blob = new Blob([r.value], { type: 'application/json' });
      const a = document.createElement('a');
      const capital = playerVillages(game)[0]?.name ?? 'tribe';
      a.href = URL.createObjectURL(blob);
      a.download = `emberwild-${capital.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-day${game.turn}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },

    importFile(text) {
      if (getState().game?.ironman) return fail('Ironman games cannot load other saves.');
      const r = importGame(text);
      if (!r.ok) return fail(r.reason);
      persist(r.value);
      setState({ ...opened(r.value), notice: 'Game imported.' });
    },

    dispatch(action) {
      const { game } = getState();
      if (!game) return;
      const result = applyAction(game, action);
      if (!result.ok) {
        setState({ error: result.error });
        return;
      }
      persist(result.state);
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
