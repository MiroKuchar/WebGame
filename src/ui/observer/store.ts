import { create } from 'zustand';
import { worldNews, type NewsItem } from '../../engine/news';
import type { TribeId } from '../../engine/types';
import { useGame } from '../../store/gameStore';

/** The observer's screens: keys 1–5. */
export const OBSERVER_TABS = ['map', 'ledger', 'charts', 'reports', 'world'] as const;
export type ObserverTab = (typeof OBSERVER_TABS)[number];

/** What the map's halos measure. */
export const OVERLAYS = ['none', 'people', 'army', 'production', 'wealth', 'fighting'] as const;
export type Overlay = (typeof OVERLAYS)[number];

/** Most news lines kept. */
const MAX_NEWS = 400;

interface ObserverUi {
  /** The observed world this screen state belongs to. */
  gameId: string | null;
  tab: ObserverTab;
  followed: TribeId | null;
  selection: { x: number; y: number } | null;
  /** A tile the map should pan to; `key` changes for every new request. */
  focus: { x: number; y: number; key: number } | null;
  overlay: Overlay;
  news: NewsItem[];
  onlyFollowed: boolean;
  setTab(tab: ObserverTab): void;
  follow(id: TribeId | null): void;
  select(tile: { x: number; y: number } | null): void;
  /** Selects a tile and pans the map to it. */
  show(x: number, y: number): void;
  setOverlay(o: Overlay): void;
  setOnlyFollowed(b: boolean): void;
}

const fresh = (gameId: string | null, clans: number): Pick<ObserverUi, 'gameId' | 'tab' | 'followed' | 'selection' | 'focus' | 'overlay' | 'news' | 'onlyFollowed'> => ({
  gameId,
  tab: 'map',
  followed: null,
  selection: null,
  focus: null,
  overlay: 'none',
  news: [{ turn: 1, kind: 'pact', text: `${clans} clans wake in a wide land.`, owners: [] }],
  onlyFollowed: false,
});

export const useObserver = create<ObserverUi>((set) => ({
  ...fresh(null, 0),
  setTab: (tab) => set({ tab }),
  follow(id) {
    set({ followed: id });
    const game = useGame.getState().game;
    const capital = id && game ? game.villageOrder.map((v) => game.villages[v]).find((v) => v.owner === id) : undefined;
    if (capital) useObserver.getState().show(capital.x, capital.y);
  },
  select: (selection) => set({ selection }),
  show: (x, y) => set((s) => ({ selection: { x, y }, focus: { x, y, key: (s.focus?.key ?? 0) + 1 } })),
  setOverlay: (overlay) => set({ overlay }),
  setOnlyFollowed: (onlyFollowed) => set({ onlyFollowed }),
}));

// A new observed world starts a fresh screen; each day adds its news (from comparing the world before and after).
useGame.subscribe((s, prev) => {
  const a = s.game;
  const b = prev.game;
  if (!a?.observer || a === b) return;
  if (useObserver.getState().gameId !== a.gameId || !b || b.gameId !== a.gameId) {
    useObserver.setState(fresh(a.gameId, a.tribeOrder.length));
    return;
  }
  if (Math.floor(a.time) === Math.floor(b.time)) return;
  const items = worldNews(b, a);
  if (items.length) useObserver.setState((o) => ({ news: [...o.news, ...items].slice(-MAX_NEWS) }));
});

/** Starts a fresh screen state when this module first meets an observed world (it may load after the world began). */
export function syncObserver(gameId: string, clans: number): void {
  if (useObserver.getState().gameId !== gameId) useObserver.setState(fresh(gameId, clans));
}
