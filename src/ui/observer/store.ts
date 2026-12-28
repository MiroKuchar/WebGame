import { create } from 'zustand';
import { type NewsItem, type NewsKind, type NewsTopic, raceNews, storyPlaces, worldNews } from '../../engine/news';
import type { GameState, TribeId, VillageId } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import type { Mark } from '../map/mapDraw';

/** The observer's screens: keys 1–6. */
export const OBSERVER_TABS = ['map', 'villages', 'ledger', 'charts', 'reports', 'world'] as const;
export type ObserverTab = (typeof OBSERVER_TABS)[number];

/** What the map's halos measure. */
export const OVERLAYS = ['none', 'people', 'army', 'production', 'wealth', 'fighting'] as const;
export type Overlay = (typeof OVERLAYS)[number];

/** Most news lines kept. */
const MAX_NEWS = 400;

/** What the live view goes to first when several things happen at once. */
const LIVE_ORDER: NewsKind[] = ['victory', 'race', 'fallen', 'capture', 'battle', 'march'];
/** The live view stays at one place at least this long (ms). */
const LIVE_PAUSE = 5000;

/** A place the map should show; `span` is how many tiles must fit. */
export interface MapFocus {
  x: number;
  y: number;
  key: number;
  span?: number;
}

type Marked = Omit<Mark, 't'>;

interface ObserverUi {
  /** The observed world this screen state belongs to. */
  gameId: string | null;
  tab: ObserverTab;
  /** The village whose own screen is open on the Villages tab; null shows the list. */
  villageId: VillageId | null;
  followed: TribeId | null;
  selection: { x: number; y: number } | null;
  /** A tile the map should pan to; `key` changes for every new request. */
  focus: MapFocus | null;
  overlay: Overlay;
  news: NewsItem[];
  onlyFollowed: boolean;
  topic: NewsTopic;
  /** The map goes to each new battle, capture and march by itself. */
  live: boolean;
  /** The opened news story, by one of its items, and what it marks on the map. */
  storyId: string | null;
  storyMark: Marked | null;
  /** What the pointed-at news line marks on the map. */
  pointed: Marked | null;
  /** Goes to a screen; the Villages tab always starts at its list. */
  setTab(tab: ObserverTab): void;
  /** Opens a village's own screen. */
  enter(id: VillageId): void;
  follow(id: TribeId | null): void;
  select(tile: { x: number; y: number } | null): void;
  /** Selects a tile and pans the map to it. */
  show(x: number, y: number): void;
  setOverlay(o: Overlay): void;
  setOnlyFollowed(b: boolean): void;
  setTopic(t: NewsTopic): void;
  setLive(b: boolean): void;
  /** Opens the story of these items (or keeps the story `id` open) and brings its places into view. */
  openStory(items: NewsItem[], id?: string): void;
  closeStory(): void;
  /** Marks the places of these items while the pointer rests on them. */
  point(items: NewsItem[] | null): void;
}

/** Every request to move the map gets its own number, across worlds too. */
let focusKey = 0;

/** The middle of some villages and the span that holds them all. */
function frame(game: GameState, ids: VillageId[]): Omit<MapFocus, 'key'> | null {
  const vs = ids.map((id) => game.villages[id]).filter(Boolean);
  if (!vs.length) return null;
  const xs = vs.map((v) => v.x);
  const ys = vs.map((v) => v.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, span: vs.length > 1 ? Math.max(x1 - x0, y1 - y0) + 8 : undefined };
}

/** A world's first news: the clans wake, and some already stand together. In one that has been going on: how near each side is to winning. */
function firstNews(clans: number, game?: GameState): NewsItem[] {
  if (game && game.time >= 1) return raceNews(game);
  const wake: NewsItem = { id: 'dawn', at: 0, kind: 'phase', parts: [`${clans} clans wake in a wide land.`], owners: [] };
  return game ? [wake, ...worldNews({ ...game, alliances: {} }, game).filter((n) => n.kind === 'alliance')] : [wake];
}

const fresh = (gameId: string | null, clans: number, game?: GameState): Pick<ObserverUi, 'gameId' | 'tab' | 'villageId' | 'followed' | 'selection' | 'focus' | 'overlay' | 'news' | 'onlyFollowed' | 'topic' | 'live' | 'storyId' | 'storyMark' | 'pointed'> => ({
  gameId,
  tab: 'map',
  villageId: null,
  followed: null,
  selection: null,
  focus: null,
  overlay: 'none',
  news: firstNews(clans, game),
  onlyFollowed: false,
  topic: 'all',
  live: false,
  storyId: null,
  storyMark: null,
  pointed: null,
});

export const useObserver = create<ObserverUi>((set) => ({
  ...fresh(null, 0),
  setTab: (tab) => set({ tab, villageId: null }),
  enter: (villageId) => set({ tab: 'villages', villageId }),
  follow(id) {
    set({ followed: id });
    const game = useGame.getState().game;
    const capital = id && game ? game.villageOrder.map((v) => game.villages[v]).find((v) => v.owner === id) : undefined;
    if (capital) useObserver.getState().show(capital.x, capital.y);
  },
  select: (selection) => set({ selection, storyId: null, storyMark: null }),
  show: (x, y) => set({ selection: { x, y }, storyId: null, storyMark: null, focus: { x, y, key: ++focusKey } }),
  setOverlay: (overlay) => set({ overlay }),
  setOnlyFollowed: (onlyFollowed) => set({ onlyFollowed }),
  setTopic: (topic) => set({ topic }),
  setLive: (live) => set({ live }),
  openStory(items, id) {
    const game = useGame.getState().game;
    if (!game || !items.length) return;
    const mark = storyPlaces(game, items);
    const at = frame(game, mark.villages);
    set((s) => ({
      storyId: id ?? items[0].id,
      storyMark: mark.villages.length ? mark : null,
      pointed: null,
      selection: null,
      focus: at ? { ...at, key: ++focusKey } : s.focus,
    }));
  },
  closeStory: () => set({ storyId: null, storyMark: null, pointed: null }),
  point(items) {
    const game = useGame.getState().game;
    const mark = game && items ? storyPlaces(game, items) : null;
    set({ pointed: mark?.villages.length ? mark : null });
  },
}));

let lastLive = -LIVE_PAUSE;

// A new observed world starts a fresh screen; every step in time adds its news (from comparing the world before and after).
useGame.subscribe((s, prev) => {
  const a = s.game;
  const b = prev.game;
  if (!a?.observer || a === b) return;
  if (useObserver.getState().gameId !== a.gameId || !b || b.gameId !== a.gameId) {
    useObserver.setState(fresh(a.gameId, a.tribeOrder.length, a));
    return;
  }
  const items = worldNews(b, a);
  if (!items.length) return;
  useObserver.setState((o) => ({ news: [...o.news, ...items].slice(-MAX_NEWS) }));
  const o = useObserver.getState();
  if (!o.live || o.tab !== 'map' || performance.now() - lastLive < LIVE_PAUSE) return;
  const next = LIVE_ORDER.map((k) => items.find((n) => n.kind === k)).find(Boolean);
  if (!next) return;
  lastLive = performance.now();
  o.openStory([next]);
});

/** Starts a fresh screen state when this module first meets an observed world (it may load after the world began). */
export function syncObserver(game: GameState): void {
  if (useObserver.getState().gameId !== game.gameId) useObserver.setState(fresh(game.gameId, game.tribeOrder.length, game));
}
