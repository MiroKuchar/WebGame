import { del, get, set } from 'idb-keyval';
import type { CultureId } from '../data/cultures';
import type { Difficulty } from '../data/tribes';
import { OLDEST_SAVE, SAVE_VERSION } from '../data/rules';
import type { GameState } from '../engine/types';
import { dayOf } from '../engine/calendar';
import { migrate } from '../engine/newGame';
import { speedLabel } from '../data/speed';

/**
 * Save games.
 * - `auto`: the autosave of a normal game, written after every action and every few seconds as time passes.
 * - `slot1`…`slot5`: named saves the player makes from the in-game menu.
 * - `iron:<gameId>`: the one and only save of an ironman game.
 * An index of every save is kept under `emberwild:index`, so the menu can list saves without loading them.
 */
export type SlotId = string;
export const MANUAL_SLOTS = ['slot1', 'slot2', 'slot3', 'slot4', 'slot5'] as const;
export const AUTO_SLOT = 'auto';
export const ironSlot = (gameId: string): SlotId => `iron:${gameId}`;
export const slotOf = (game: GameState): SlotId => (game.ironman ? ironSlot(game.gameId) : AUTO_SLOT);

export interface SaveMeta {
  slot: SlotId;
  gameId: string;
  /** Player's label for a manual save; the capital's name otherwise. */
  name: string;
  culture: CultureId;
  difficulty: Difficulty;
  day: number;
  /** The world's speed, e.g. "25×". */
  speed?: string;
  villages: number;
  ironman: boolean;
  savedAt: number;
  version: number;
}

/** Minimal key-value storage: IndexedDB in the browser, a Map in tests. */
export interface KeyValue {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

export const idbStorage: KeyValue = { get, set, del };

export function memoryStorage(): KeyValue & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async <T,>(k: string) => (data.has(k) ? (structuredClone(data.get(k)) as T) : undefined),
    set: async (k, v) => void data.set(k, structuredClone(v)),
    del: async (k) => void data.delete(k),
  };
}

const INDEX_KEY = 'emberwild:index';
const saveKey = (slot: SlotId) => `emberwild:save:${slot}`;

export const isCompatible = (m: SaveMeta): boolean => m.version >= OLDEST_SAVE && m.version <= SAVE_VERSION;
const lost = (g: GameState) => g.outcome?.kind === 'defeat' || g.outcome?.kind === 'relicLoss' || g.outcome?.kind === 'dominionLoss';

export function metaFor(game: GameState, slot: SlotId, name?: string): SaveMeta {
  const mine = game.villageOrder.map((id) => game.villages[id]).filter((v) => v.owner === 'player');
  return {
    slot,
    gameId: game.gameId,
    name: name?.trim() || mine[0]?.name || 'Fallen tribe',
    culture: game.culture,
    difficulty: game.difficulty,
    day: dayOf(game.time),
    speed: speedLabel(game.speed),
    villages: mine.length,
    ironman: game.ironman,
    savedAt: Date.now(),
    version: game.version,
  };
}

export type Result<T = void> = { ok: true; value: T } | { ok: false; reason: string };

/** Everything the game needs to store and find saves. Operations run one at a time, in order. */
export function createSaveService(kv: KeyValue = idbStorage) {
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn, fn);
    chain = next.catch(() => undefined);
    return next;
  };

  const readIndex = async () => (await kv.get<SaveMeta[]>(INDEX_KEY)) ?? [];
  const writeMeta = async (meta: SaveMeta) => {
    const index = (await readIndex()).filter((m) => m.slot !== meta.slot);
    await kv.set(INDEX_KEY, [...index, meta]);
  };
  const removeSlot = async (slot: SlotId) => {
    await kv.del(saveKey(slot));
    await kv.set(INDEX_KEY, (await readIndex()).filter((m) => m.slot !== slot));
  };

  return {
    /** All saves, newest first. */
    list: () => serial(async () => (await readIndex()).sort((a, b) => b.savedAt - a.savedAt)),

    /** The newest save that this version can load. */
    latest: () =>
      serial(async () => (await readIndex()).filter(isCompatible).sort((a, b) => b.savedAt - a.savedAt)[0] ?? null),

    /**
     * Written after every action. Normal games go to `auto`, ironman games to their own slot.
     * A lost ironman game is erased: there is no going back.
     */
    autosave: (game: GameState) =>
      serial(async () => {
        const slot = slotOf(game);
        if (game.ironman && lost(game)) {
          await removeSlot(slot);
          return;
        }
        await kv.set(saveKey(slot), game);
        await writeMeta(metaFor(game, slot));
      }),

    /** A named save. Not allowed in ironman games. */
    saveTo: (game: GameState, slot: SlotId, name?: string): Promise<Result<SaveMeta>> =>
      serial(async () => {
        if (game.ironman) return { ok: false, reason: 'Ironman games save themselves, and only themselves.' };
        if (!(MANUAL_SLOTS as readonly string[]).includes(slot)) return { ok: false, reason: 'Unknown save slot.' };
        const meta = metaFor(game, slot, name);
        await kv.set(saveKey(slot), game);
        await writeMeta(meta);
        return { ok: true, value: meta };
      }),

    load: (slot: SlotId): Promise<Result<GameState>> =>
      serial(async () => {
        const g = await kv.get<GameState>(saveKey(slot));
        if (!g) return { ok: false, reason: 'That save is gone.' };
        const now = migrate(g);
        if (!now) return { ok: false, reason: 'That save was made by an older version of the game.' };
        return { ok: true, value: now };
      }),

    remove: (slot: SlotId) => serial(() => removeSlot(slot)),
  };
}

export type SaveService = ReturnType<typeof createSaveService>;

/** The game as a file. Ironman games cannot be exported. */
export function exportGame(game: GameState): Result<string> {
  if (game.ironman) return { ok: false, reason: 'Ironman games cannot be exported.' };
  return { ok: true, value: JSON.stringify({ emberwild: true, version: game.version, game }) };
}

/** Reads an exported file and checks that it is a game this version can play. */
export function importGame(text: string): Result<GameState> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'This is not a saved game file.' };
  }
  const d = data as { emberwild?: boolean; version?: number; game?: GameState };
  if (!d || d.emberwild !== true || !d.game) return { ok: false, reason: 'This is not a saved game file.' };
  const g = d.version === d.game.version ? migrate(d.game) : null;
  if (!g) {
    return { ok: false, reason: 'This file was saved by a different version of the game.' };
  }
  const valid =
    typeof g.time === 'number' &&
    typeof g.gameId === 'string' &&
    g.villages && typeof g.villages === 'object' &&
    Array.isArray(g.villageOrder) &&
    g.villageOrder.every((id) => !!g.villages[id]) &&
    g.world && typeof g.world.terrain === 'string' &&
    g.tribes && Array.isArray(g.tribeOrder) &&
    Array.isArray(g.movements) &&
    Array.isArray(g.reports) &&
    g.warlord && typeof g.warlord.level === 'number';
  if (!valid) return { ok: false, reason: 'The file is damaged.' };
  // A file can never carry on an ironman run.
  return { ok: true, value: { ...g, ironman: false } };
}
