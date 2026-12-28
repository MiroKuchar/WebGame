import { emptyUnits, UNIT_IDS, type UnitCounts, type UnitId } from '../data/units';
import type { RelicId } from '../data/relics';
import { ask } from './core';
import type { ClanTotals, GameState, Intel, Movement, Owner, ResearchState, Terrain, Village, VillageId, World } from './types';

/* What can simply be read off the state. Anything that takes a rule to work out is asked of the engine. */

const TERRAIN_CODES: Record<string, Terrain> = { p: 'plains', f: 'forest', h: 'hills', l: 'lake', m: 'mountain' };

const tileIndex = (w: World, x: number, y: number): number => y * w.width + x;
export const terrainAt = (w: World, x: number, y: number): Terrain => TERRAIN_CODES[w.terrain[tileIndex(w, x, y)]];
export const isExplored = (w: World, x: number, y: number): boolean => w.explored[tileIndex(w, x, y)] === '1';

export const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);

export const villageAt = (state: GameState, x: number, y: number): Village | undefined => {
  for (const id of state.villageOrder) if (state.villages[id].x === x && state.villages[id].y === y) return state.villages[id];
  return undefined;
};

const pick = (state: GameState, wanted: (v: Village) => boolean): Village[] => {
  const out: Village[] = [];
  for (const id of state.villageOrder) if (wanted(state.villages[id])) out.push(state.villages[id]);
  return out;
};

// ---------- villages ----------

/** An owner's villages, in the order of the land. */
export const villagesOf = (state: GameState, owner: Owner): readonly Village[] => pick(state, (v) => v.owner === owner);
export const playerVillages = (state: GameState): readonly Village[] => villagesOf(state, 'player');
/** The oases a village holds. */
export const oasesHeldBy = (state: GameState, id: VillageId): readonly Village[] => pick(state, (v) => v.oasis?.holder === id);
/** Every village, camp, shrine and oasis within `range` tiles of any of these villages (themselves included), in the order of the land. */
export const villagesNear = (state: GameState, from: readonly Village[], range: number): Village[] =>
  ask<VillageId[]>(state, 'villagesNear', from.map((v) => v.id), range).map((id) => state.villages[id]);

// ---------- relics ----------

/** The relic shrines, whoever holds them. */
export const shrinesOf = (state: GameState): readonly Village[] => pick(state, (v) => !!v.relic);
/** The village a relic is in, once somebody has taken it. */
export const relicHolder = (state: GameState, relic: RelicId): Village | undefined => shrinesOf(state).find((v) => v.relic === relic && v.owner !== 'barbarian');
/** Relics an owner holds: the shrines it owns. */
export const relicsOf = (state: GameState, owner: Owner): RelicId[] => shrinesOf(state).filter((v) => v.owner === owner).map((v) => v.relic!);
/** Lands made before the relic land existed keep their old peace. */
export const hasRelicLand = (state: GameState): boolean => state.world.heart !== undefined;
export const middleOf = ({ world }: Pick<GameState, 'world'>): { x: number; y: number } => ({ x: Math.floor(world.width / 2), y: Math.floor(world.height / 2) });

// ---------- troops ----------

/** Everything on the road that belongs to a village: armies, scouts, merchants, on the way out or back. */
export const marchesFrom = (state: GameState, home: VillageId): readonly Movement[] => state.movements.filter((m) => m.homeId === home);
/** Everyone who defends a village: its own troops and those stationed with it. */
export function garrisonOf(v: Village): UnitCounts {
  if (!v.guests) return v.troops;
  const out = { ...emptyUnits(), ...v.troops };
  for (const guests of Object.values(v.guests)) for (const u of UNIT_IDS) out[u] += guests[u];
  return out;
}
/** Troops of a village stationed elsewhere, by where they stand. */
export const stationedAbroad = (state: GameState, home: Village): { host: Village; troops: UnitCounts }[] =>
  (home.abroad ?? []).flatMap((id) => {
    const host = state.villages[id];
    const troops = host?.guests?.[home.id];
    return troops ? [{ host, troops }] : [];
  });
/** The Hero is at home in this village (not marching). */
export const warlordAt = (state: GameState, id: VillageId): boolean => !state.warlord.away && state.warlord.homeId === id;

// ---------- what is on record ----------

const NO_RESEARCH: ResearchState = { levels: {} };
export const researchOf = (state: GameState, owner: Owner): ResearchState => state.research[owner] ?? NO_RESEARCH;
export const researchLevel = (state: GameState, owner: Owner, unit: UnitId): number => researchOf(state, owner).levels[unit] ?? 0;

/** What the player knows of a village. */
export const intelFor = (state: GameState, id: VillageId): Intel => state.intel[id] ?? { traits: [], traitsComplete: false };

export const zeroTotals = (): ClanTotals => ({ attacksWon: 0, attacksLost: 0, defensesHeld: 0, defensesLost: 0, lootTaken: 0, lootLost: 0, slain: 0, lost: 0, captured: 0, villagesLost: 0 });
export const totalsOf = (state: GameState, owner: Owner): ClanTotals => state.clanTotals?.[owner] ?? zeroTotals();

/** Is this owner still under the protection of a fresh start? */
export const isSafe = (state: GameState, owner: Owner): boolean => (state.safeUntil?.[owner] ?? -Infinity) > state.time;
/** A decided game stands still; an observed world, and a game played on after victory, go on. */
export const timeStands = (state: GameState): boolean => !!state.outcome && !state.observer && !state.playOn;
