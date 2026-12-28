import { hoursText } from './calendar';
import { storageCapacity } from '../data/buildings';
import { mapResources, zeroResources, type Resources } from '../data/resources';
import { TRAITS, type TraitId } from '../data/traits';
import { emptyUnits, UNIT_IDS, type UnitCounts } from '../data/units';
import { garrisonOf } from './guests';
import { loyaltyCap } from './guardians';
import type { Rng } from './rng';
import type { GameState, Intel, IntelSnapshot, Village, VillageId } from './types';
import { grossProduction, population } from './village';
import { BARBARIAN_TIERS } from './worldgen';
import { LOYALTY_REGEN } from './conquest';

/** Scouts that must survive for each intel tier. */
export const SCOUT_TIER_SURVIVORS = { 1: 5, 2: 15, 3: 30 } as const;
/** Home advantage of defending scouts. */
export const DEFENDING_SCOUT_STRENGTH = 1.5;

export const emptyIntel = (): Intel => ({ traits: [], traitsComplete: false });

export const intelFor = (state: GameState, id: VillageId): Intel => state.intel[id] ?? emptyIntel();

export function tierForSurvivors(survivors: number): 0 | 1 | 2 | 3 {
  if (survivors >= SCOUT_TIER_SURVIVORS[3]) return 3;
  if (survivors >= SCOUT_TIER_SURVIVORS[2]) return 2;
  if (survivors >= SCOUT_TIER_SURVIVORS[1]) return 1;
  return 0;
}

/** What scouts of a given tier see at a village right now. Tier-1 ranges are noisy but always contain the truth. */
export function observe(v: Village, tier: 1 | 2 | 3, at: number, rng: Rng): IntelSnapshot {
  const min = emptyUnits();
  const max = emptyUnits();
  const present = garrisonOf(v);
  for (const id of UNIT_IDS) {
    const c = present[id];
    if (tier >= 2) {
      min[id] = c;
      max[id] = c;
    } else {
      min[id] = Math.floor(c * (0.55 + 0.3 * rng.next()));
      max[id] = Math.ceil(c * (1.15 + 0.3 * rng.next()));
    }
  }
  return {
    at,
    tier,
    loyalty: v.loyalty,
    unrestUntil: v.unrestUntil,
    troopsMin: min,
    troopsMax: max,
    wall: v.buildings.wall,
    resources: tier >= 2 ? { ...v.resources } : undefined,
    buildings: tier >= 2 ? { ...v.buildings } : undefined,
    traits: tier >= 3 ? [...v.traits] : undefined,
  };
}

/** Merges a snapshot into what the player knows. Mutates state. */
export function recordSnapshot(state: GameState, id: VillageId, s: IntelSnapshot): void {
  const intel = { ...intelFor(state, id) };
  intel.troops = { at: s.at, min: s.troopsMin, max: s.troopsMax };
  intel.wall = { at: s.at, level: s.wall };
  intel.loyalty = { at: s.at, value: s.loyalty, unrestUntil: s.unrestUntil };
  if (s.resources) intel.resources = { at: s.at, amount: s.resources };
  if (s.buildings) intel.buildings = { at: s.at, levels: s.buildings };
  if (s.traits) {
    intel.traits = [...s.traits];
    intel.traitsComplete = true;
  }
  state.intel[id] = intel;
}

/** After a battle the player knows the exact defenders, the wall and any trait that showed itself. Returns newly learned traits. */
export function recordBattleIntel(
  state: GameState,
  id: VillageId,
  defenders: UnitCounts,
  wall: number,
  shown: TraitId[],
  loyalty: number,
  unrestUntil?: number,
): TraitId[] {
  const intel = { ...intelFor(state, id) };
  intel.troops = { at: state.time, min: { ...defenders }, max: { ...defenders } };
  intel.wall = { at: state.time, level: wall };
  intel.loyalty = { at: state.time, value: loyalty, unrestUntil };
  const learned = shown.filter((t) => !intel.traits.includes(t));
  intel.traits = [...intel.traits, ...learned];
  state.intel[id] = intel;
  return learned;
}

// ---------- estimates for predictions ----------

export type IntelQuality = 'rumor' | 'ranges' | 'exact';

export interface DefenderEstimate {
  quality: IntelQuality;
  /** Game hours since the troops were last seen. */
  age: number;
  knownTraits: TraitId[];
  /** True when there may be traits the player has not found yet. */
  traitsHidden: boolean;
  /** Draws one plausible version of the defenders. */
  sample(rng: Rng): { troops: UnitCounts; wall: number; resources: Resources };
}

const uniform = (rng: Rng, lo: number, hi: number) => lo + (hi - lo) * rng.next();

/**
 * Builds a sampler of what the defenders of a village might be, from the player's intel.
 * Without intel, it guesses from the camp's visible size (its tier).
 * Old intel gets wider: barbarian garrisons grow back over time.
 */
export function estimateDefenders(state: GameState, id: VillageId): DefenderEstimate {
  const v = state.villages[id];
  if (v.oasis) {
    // Beasts roam in the open: anyone nearby can count them.
    const troops = { ...v.troops };
    return { quality: 'exact', age: 0, knownTraits: [], traitsHidden: false, sample: () => ({ troops: { ...troops }, wall: 0, resources: zeroResources() }) };
  }
  const intel = intelFor(state, id);
  // Without a camp tier, judge a tribe's village by its size.
  const pop = population(v);
  const tier = v.barbarian?.tier ?? (pop < 40 ? 1 : pop < 120 ? 2 : pop < 300 ? 3 : 4);
  const spec = BARBARIAN_TIERS[tier];
  const troopIntel = intel.troops;
  const age = troopIntel ? state.time - troopIntel.at : Infinity;
  const exact = troopIntel ? UNIT_IDS.every((u) => troopIntel.min[u] === troopIntel.max[u]) : false;
  const quality: IntelQuality = !troopIntel ? 'rumor' : exact ? 'exact' : 'ranges';
  const traitsHidden = !intel.traitsComplete;

  return {
    quality,
    age: Number.isFinite(age) ? age : 0,
    knownTraits: [...intel.traits],
    traitsHidden,
    sample(rng) {
      const troops = emptyUnits();
      for (const u of UNIT_IDS) {
        if (troopIntel) {
          const base = uniform(rng, troopIntel.min[u], troopIntel.max[u] + (exact ? 0 : 0.999));
          // Staleness: losses are made good over time (towards the camp's normal size) and numbers drift.
          const regrow = Math.max(0, spec.garrison[u] - base) * Math.min(1, age * 0.15) * rng.next();
          const drift = age > 0 ? uniform(rng, 1 - 0.03 * age, 1 + 0.05 * age) : 1;
          troops[u] = Math.max(0, Math.round((base + regrow) * Math.max(0.5, drift)));
        } else {
          troops[u] = Math.round(spec.garrison[u] * uniform(rng, 0.3, 1.6));
        }
      }
      const wall = intel.wall ? intel.wall.level : Math.max(0, spec.wall + rng.int(-1, 1));
      let resources: Resources;
      if (intel.resources) {
        const ageR = state.time - intel.resources.at;
        const prod = grossProduction(v);
        resources = mapResources(intel.resources.amount, (x, k) => x + prod[k] * ageR);
      } else {
        const guess = storageCapacity(spec.storage) * uniform(rng, 0.2, 0.8);
        resources = { timber: guess, clay: guess, ore: guess, grain: guess };
      }
      return { troops, wall, resources };
    },
  };
}

/**
 * Best guess of a village's loyalty: last seen value plus recovery since.
 * With `travel` (game hours), the guess is for when an army sent now arrives.
 */
export function estimateLoyalty(state: GameState, id: VillageId, travel = 0): number {
  const seen = intelFor(state, id).loyalty;
  const cap = loyaltyCap(state, state.villages[id]);
  if (!seen) return cap;
  // Loyalty recovers on every whole game hour, except during unrest after a Noble's visit.
  // Hours already gone by since it was seen: (from, now]. Hours still to come before the army: (now, arrival),
  // as an army arriving on the hour fights before that hour's recovery.
  const now = state.time;
  // The first hour it recovers: after it was seen, and no sooner than the unrest ends.
  const first = Math.max(Math.floor(seen.at + 1e-9) + 1, Math.ceil((seen.unrestUntil ?? 0) - 1e-9));
  const past = Math.max(0, Math.floor(now + 1e-9) - first + 1);
  const future = travel > 0 ? Math.max(0, Math.ceil(now + travel - 1e-9) - Math.max(Math.floor(now + 1e-9) + 1, first)) : 0;
  const ticks = past + future;
  return Math.min(cap, seen.value + LOYALTY_REGEN * ticks);
}

export const describeQuality = (e: DefenderEstimate): string => {
  if (e.quality === 'rumor') return 'Rumors only: no scout has seen this place.';
  const when = e.age < 1 / 60 ? 'just now' : `${hoursText(e.age)} ago`;
  return e.quality === 'exact' ? `Exact count, seen ${when}.` : `Rough count, seen ${when}.`;
};

export const traitLabel = (t: TraitId) => TRAITS[t].name;
