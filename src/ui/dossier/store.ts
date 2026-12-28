import { create } from 'zustand';
import type { AllianceId, Owner, VillageId } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { useObserver } from '../observer/store';

/** What the details window shows. */
export type DossierTarget = { kind: 'village'; id: VillageId } | { kind: 'clan'; id: Owner } | { kind: 'alliance'; id: AllianceId };

interface DossierStore {
  current: DossierTarget | null;
  back: DossierTarget[];
  /** Opens a target; from inside the window, the one shown now goes on the back stack. */
  open(t: DossierTarget): void;
  goBack(): void;
  close(): void;
}

export const useDossier = create<DossierStore>((set, get) => ({
  current: null,
  back: [],
  open(t) {
    const { current, back } = get();
    if (current && current.kind === t.kind && current.id === t.id) return;
    set({ current: t, back: current ? [...back, current].slice(-20) : [] });
  },
  goBack() {
    const { back } = get();
    if (!back.length) return set({ current: null });
    set({ current: back[back.length - 1], back: back.slice(0, -1) });
  },
  close: () => set({ current: null, back: [] }),
}));

export const openVillage = (id: VillageId) => useDossier.getState().open({ kind: 'village', id });
export const openClan = (id: Owner) => useDossier.getState().open({ kind: 'clan', id });
export const openAlliance = (id: AllianceId) => useDossier.getState().open({ kind: 'alliance', id });

/** Shows a tile on the map of whichever screen is up (the player's map, or the observer's). */
export function showOnMap(x: number, y: number): void {
  useDossier.getState().close();
  if (useGame.getState().game?.observer) {
    useObserver.getState().show(x, y);
    useObserver.getState().setTab('map');
  } else {
    useGame.getState().selectTile({ x, y });
    useGame.getState().setView('map');
  }
}

/** Walks an observer into a village's own screen. Only observed worlds allow it: a player's rivals keep their secrets. */
export function enterVillage(id: VillageId): void {
  const game = useGame.getState().game;
  if (!game?.observer || !game.villages[id] || game.villages[id].oasis) return;
  useDossier.getState().close();
  useObserver.getState().enter(id);
}

/** Opens a report on the reports screen of whichever mode is on. */
export function openReportAnywhere(id: string): void {
  useDossier.getState().close();
  if (useGame.getState().game?.observer) {
    useGame.setState({ openReportId: id });
    useObserver.getState().setTab('reports');
  } else useGame.getState().openReport(id);
}

// A new or closed game closes the window.
useGame.subscribe((s, prev) => {
  if (s.game?.gameId !== prev.game?.gameId) useDossier.getState().close();
});
