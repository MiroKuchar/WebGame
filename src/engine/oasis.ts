import { RESOURCE_KEYS, zeroResources, type ResourceKey, type Resources } from '../data/resources';
import { emptyUnits, UNIT_IDS, UNITS, type UnitCounts } from '../data/units';
import { totalUnits } from './army';
import { oasesHeldBy, villagesChanged } from './lookup';
import type { Rng } from './rng';
import type { GameState, Village, VillageId } from './types';
import { distance, isExplored } from './world';
import { makeVillage, nearest } from './worldgen';

/** Oases placed near the player's home, so there is one to try early. */
const NEAR_OASES = 2;
/** A village can hold oases this far away. */
export const OASIS_RANGE = 7;
/** Beasts stay away from a cleared oasis this long before they start coming back. */
export const OASIS_QUIET_HOURS = 5;
/** Share of an oasis's normal beasts that come back each game hour. */
export const BEAST_REGEN = 0.1;

/** Beasts per tier (each oasis varies ±30%). */
export const OASIS_TIERS: Record<number, Partial<UnitCounts>> = {
  1: { wolf: 30 },
  2: { wolf: 60, boar: 25 },
  3: { wolf: 50, boar: 80, bear: 20 },
  4: { boar: 125, bear: 70 },
};

/** Oases a village may hold: one at Longhall 5, two at 10, three at 15. */
export const oasisSlots = (hallLevel: number): number => [5, 10, 15].filter((l) => hallLevel >= l).length;

const PLACES: Record<ResourceKey, string[]> = {
  timber: ['Thicket', 'Copse', 'Grove'],
  clay: ['Wallow', 'Mire', 'Clayholes'],
  ore: ['Crags', 'Scree', 'Gorge'],
  grain: ['Meadow', 'Glade', 'Leas'],
};

/** Scatters oases on open land, tiers rising with distance from home. A couple go near home. */
export function generateOases(rng: Rng, state: Pick<GameState, 'world' | 'villages'>, home: { x: number; y: number }, count: number): Village[] {
  const { world } = state;
  const taken = Object.values(state.villages).map((v) => ({ x: v.x, y: v.y }));
  const capitals = Object.values(state.villages).filter((v) => v.owner !== 'barbarian');
  const names = new Set<string>();
  const out: Village[] = [];
  for (let attempt = 0; out.length < count && attempt < 6000 + 60 * count; attempt++) {
    const near = out.length < NEAR_OASES;
    const x = near ? home.x + rng.int(-7, 7) : rng.int(1, world.width - 2);
    const y = near ? home.y + rng.int(-7, 7) : rng.int(1, world.height - 2);
    if (x < 1 || y < 1 || x > world.width - 2 || y > world.height - 2) continue;
    const t = world.terrain[y * world.width + x];
    if (t === 'l' || t === 'm') continue;
    const d = distance(home, { x, y });
    if (d < 3 || (near && d > OASIS_RANGE)) continue;
    if (taken.some((p) => distance(p, { x, y }) < 2)) continue;

    const wild = nearest(capitals, { x, y });
    const tier = near ? 1 : wild < 7 ? 1 : wild < 11 ? 2 : wild < 15 ? 3 : 4;
    const kind: ResourceKey = t === 'f' ? 'timber' : t === 'h' ? 'ore' : rng.next() < 0.5 ? 'grain' : 'clay';
    const beasts = emptyUnits();
    for (const [id, n] of Object.entries(OASIS_TIERS[tier]) as [keyof UnitCounts, number][]) {
      beasts[id] = tier === 1 ? n : Math.round(n * (0.7 + 0.6 * rng.next()));
    }
    const lead = UNIT_IDS.filter((u) => beasts[u] > 0).sort((a, b) => UNITS[b].defInf - UNITS[a].defInf)[0];
    // "Bear Gorge"; if every place word is taken, "Upper Bear Gorge" and so on.
    const options = ['', 'Upper ', 'Lower ', 'Old ', 'Far ', 'Great ', 'Little ', 'North ', 'South ', 'East ', 'West ', 'Dark ', 'Green ', 'Deep ', 'High ', 'Lone ', 'Misty ', 'Silent ', 'Stony ', 'Windy '].flatMap((pre) => PLACES[kind].map((place) => `${pre}${UNITS[lead].name} ${place}`));
    const name = options.find((n) => !names.has(n)) ?? `${UNITS[lead].name} ${PLACES[kind][0]} ${out.length + 1}`;
    names.add(name);

    const v = makeVillage({ id: `o${out.length + 1}`, name, owner: 'barbarian', x, y, fieldLevel: 0, buildings: {}, resources: 0 });
    v.troops = { ...beasts };
    v.oasis = { kind, bonus: tier >= 3 && rng.next() < 0.5 ? 0.5 : 0.25, tier, beasts, holder: null };
    out.push(v);
    taken.push({ x, y });
  }
  return out;
}

/** Production bonus share per resource from the oases a village holds. */
export function oasisBonus(state: GameState, v: Village): Resources {
  const out = zeroResources();
  for (const o of oasesHeldBy(state, v.id)) out[o.oasis!.kind] += o.oasis!.bonus;
  return out;
}

export type Check = { ok: true } | { ok: false; reason: string };

export function checkClaim(state: GameState, villageId: VillageId, oasisId: VillageId): Check {
  const v = state.villages[villageId];
  const o = state.villages[oasisId];
  if (!v || v.owner !== 'player') return { ok: false, reason: 'Unknown village' };
  if (!o?.oasis) return { ok: false, reason: 'That is not an oasis' };
  if (!isExplored(state.world, o.x, o.y)) return { ok: false, reason: 'Not explored' };
  if (o.oasis.holder) return { ok: false, reason: `${state.villages[o.oasis.holder]?.name ?? 'Someone'} already holds it` };
  if (totalUnits(o.troops) > 0) return { ok: false, reason: 'Beasts still live there. Clear them out first' };
  if (distance(v, o) > OASIS_RANGE) return { ok: false, reason: `Too far from ${v.name} (at most ${OASIS_RANGE} tiles)` };
  const slots = oasisSlots(v.buildings.hall);
  if (oasesHeldBy(state, v.id).length >= slots) {
    return { ok: false, reason: slots === 0 ? 'Needs Main Building level 5' : `${v.name} holds all the oases its Main Building allows (${slots})` };
  }
  return { ok: true };
}

export function claimOasis(state: GameState, villageId: VillageId, oasisId: VillageId): void {
  const check = checkClaim(state, villageId, oasisId);
  if (!check.ok) throw new Error(check.reason);
  state.villages[oasisId].oasis!.holder = villageId;
}

export function checkRelease(state: GameState, oasisId: VillageId): Check {
  const o = state.villages[oasisId];
  if (!o?.oasis?.holder || state.villages[o.oasis.holder]?.owner !== 'player') return { ok: false, reason: 'You do not hold that oasis' };
  return { ok: true };
}

/** When a village changes hands, the oases it held go wild again. Mutates state. */
export function releaseOasesOf(state: GameState, villageId: VillageId): void {
  for (const o of oasesHeldBy(state, villageId)) o.oasis!.holder = null;
  villagesChanged(state);
}

/** Beasts slowly return to oases nobody holds, once things have been quiet for a while. Mutates state. */
export function regrowBeasts(state: GameState): void {
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    const o = v.oasis;
    if (!o || o.holder) continue;
    if (o.clearedAt !== undefined && state.time - o.clearedAt < OASIS_QUIET_HOURS) continue;
    for (const u of UNIT_IDS) {
      if (v.troops[u] < o.beasts[u]) v.troops[u] = Math.min(o.beasts[u], v.troops[u] + Math.max(1, Math.ceil(o.beasts[u] * BEAST_REGEN)));
    }
  }
}

/** Hides, tusks and meat from slain beasts, spread over the four resources. */
export function spoilsFor(killed: UnitCounts): Resources {
  const total = UNIT_IDS.reduce((s, u) => s + killed[u] * (UNITS[u].bounty ?? 0), 0);
  const out = zeroResources();
  for (const k of RESOURCE_KEYS) out[k] = Math.floor(total / RESOURCE_KEYS.length);
  return out;
}
