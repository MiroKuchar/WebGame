import type { Resources } from '../data/resources';
import type { TraitId } from '../data/traits';
import type { UnitCounts } from '../data/units';
import { ask, rule } from './core';
import type { GameState, VillageId } from './types';

export type IntelQuality = 'rumor' | 'ranges' | 'exact';

/** The defenders of a village as they might be. */
export interface Defenders {
  troops: UnitCounts;
  wall: number;
  resources: Resources;
}
/** Where the defenders of a forecast come from: just these, or the engine's guess from what the player knows (its own business). */
export type Belief = { fixed: Defenders } | { guess: object };

export interface DefenderEstimate {
  quality: IntelQuality;
  /** Game hours since the troops were last seen. */
  age: number;
  knownTraits: TraitId[];
  /** True when there may be traits the player has not found yet. */
  traitsHidden: boolean;
  belief: Belief;
}

/** What the defenders of a village might be, from what the player knows. Old news gets less certain. */
export const estimateDefenders = (state: GameState, id: VillageId): DefenderEstimate => ask(state, 'estimateDefenders', id);
/** Best guess of a village's loyalty; with `travel` (game hours), of when an army sent now arrives. */
export const estimateLoyalty = (state: GameState, id: VillageId, travel = 0): number => ask(state, 'estimateLoyalty', id, travel);
export const describeQuality = (e: DefenderEstimate): string => rule('describeQuality', e.quality, e.age);
/** What the Watchtower can tell of an army on its way. */
export const describeStrength = (count: number, watchtowerLevel: number): string => rule('describeStrength', count, watchtowerLevel);
