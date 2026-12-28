import { UNIT_IDS, type UnitCounts } from '../data/units';
import { tagFor, writeCharter } from './allianceCharter';
import { SAVE_VERSION, type Alliance, type GameState, type Owner } from './types';

/** The oldest save this version can still open. */
export const OLDEST_SAVE = 10;

type OldSave = Omit<GameState, 'version'> & { version: number };

/** Brings an older save up to today's rules, or returns null when it is too old (or too new). */
export function migrate(game: GameState): GameState | null {
  if (game.version === SAVE_VERSION) return game;
  if (game.version < OLDEST_SAVE || game.version > SAVE_VERSION) return null;
  let next: OldSave = game;
  if (next.version === 10) next = withAlliances(next);
  if (next.version === 11) next = withCharters(next);
  return withGreatArmies(next);
}

/** Version 11 brought alliances, and victories won by a side instead of an owner. */
function withAlliances(game: OldSave): OldSave {
  const race = game.relicRace as unknown as { owner?: Owner; since: number } | undefined;
  return { ...game, version: 12, alliances: {}, relicRace: race?.owner ? { side: race.owner, since: game.time } : undefined };
}

/** Version 12 gave alliances a tag, a page, posts and a chronicle. */
function withCharters(game: OldSave): OldSave {
  const next: OldSave = { ...game, version: 12, alliances: {} };
  for (const old of Object.values(game.alliances)) {
    const a: Alliance = { ...old, tag: tagFor(next as GameState, old.name), motto: '', about: '', posts: {}, joined: Object.fromEntries(old.members.map((o) => [o, old.foundedAt])), history: [] };
    a.history = [{ at: a.foundedAt, kind: 'founded', who: a.members[0] }];
    next.alliances[a.id] = a;
    writeCharter(next as GameState, a);
  }
  return next;
}

/** Soldiers became five times as many (and as cheap), so the armies of an older game grow with them. */
const SCALE = 5;
const isCounts = (x: object): x is UnitCounts => typeof (x as UnitCounts).spear === 'number' && typeof (x as UnitCounts).catapult === 'number';

/** Copies a save, naming the units it did not know yet in every list of troops. */
function withNewUnits<T>(x: T): T {
  if (Array.isArray(x)) return x.map(withNewUnits) as T;
  if (!x || typeof x !== 'object') return x;
  const out = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, withNewUnits(v)])) as T & object;
  if (isCounts(out)) for (const u of UNIT_IDS) out[u] ??= 0;
  return out;
}

const times = (troops: UnitCounts): void => {
  // A Noble was always worth a village: there are no more of them than before.
  for (const u of UNIT_IDS) if (u !== 'noble') troops[u] *= SCALE;
};

/**
 * Version 13 brought armies of thousands, the guarded middle of the land, support and new starts. An older land
 * keeps its scattered shrines, and their guardians keep the peace.
 */
function withGreatArmies(game: OldSave): GameState {
  const next: GameState = { ...withNewUnits(game), version: SAVE_VERSION };
  for (const v of Object.values(next.villages)) {
    times(v.troops);
    if (v.barbarian) times(v.barbarian.garrison);
    if (v.oasis) times(v.oasis.beasts);
    for (const [building, queue] of Object.entries(v.training)) {
      for (const job of queue) {
        if (job.unitId === 'noble') continue;
        job.remaining *= SCALE;
        if (job.count) job.count *= SCALE;
      }
      if (building === 'lodge') v.trainProgress.lodge *= SCALE;
    }
  }
  for (const m of next.movements) times(m.troops);
  // Old counts would mislead: what was seen is seen in today's numbers.
  for (const seen of Object.values(next.intel)) {
    if (seen?.troops) {
      times(seen.troops.min);
      times(seen.troops.max);
    }
  }
  for (const t of Object.values(next.tribes)) {
    if (!t.ai) continue;
    t.ai = { ...t.ai, sightings: {}, farms: {}, loans: [], operation: undefined, turnedDown: undefined };
  }
  return next;
}
