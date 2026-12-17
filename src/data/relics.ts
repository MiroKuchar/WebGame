import type { UnitCounts } from './units';
import { emptyUnits } from './units';

/** Five relics rest in guarded shrines. Hold three of them long enough and the land is yours. */
export const RELIC_IDS = ['crown', 'horn', 'seal', 'loom', 'antlers'] as const;
export type RelicId = (typeof RELIC_IDS)[number];

export interface RelicDef {
  id: RelicId;
  name: string;
  icon: string;
  /** Name of the shrine that keeps it. */
  shrine: string;
  /** What it does for the tribe that holds it. */
  effect: string;
}

export const RELICS: Record<RelicId, RelicDef> = {
  crown: { id: 'crown', name: 'Iron Crown', icon: 'crown', shrine: 'Crown Abbey', effect: '+10% production in all your villages' },
  horn: { id: 'horn', name: 'War Horn', icon: 'horn', shrine: 'Hunters’ Chapel', effect: '+10% attack for all your armies' },
  seal: { id: 'seal', name: 'Royal Seal', icon: 'seal', shrine: 'Stone Chapel', effect: '+15% defense in all your villages' },
  loom: { id: 'loom', name: 'Golden Loom', icon: 'loom', shrine: 'Weavers’ Abbey', effect: 'All your troops train 20% faster' },
  antlers: { id: 'antlers', name: 'Oak Throne', icon: 'throne', shrine: 'Old Oak Grove', effect: 'Your Nobles sway loyalty 30% more' },
};

/** Relics needed for a relic victory. */
export const RELICS_TO_WIN = 3;
/** Game hours the relics must be held without a break. */
export const RELIC_HOLD_HOURS = 20;
/** A tribe whose villages hold this share of all people in the land wins by dominion. */
export const DOMINION_SHARE = 0.25;
/** No dominion victory before this many people live in your villages (it would be too early to mean much). */
export const DOMINION_MIN_POP = 600;

/** The guardians of a shrine. */
export const SHRINE_GARRISON: UnitCounts = { ...emptyUnits(), spear: 28, sword: 16, axe: 10, archer: 22, lightCav: 5, scout: 5 };
/** Every SHRINE_GROWTH_EVERY game hours, unclaimed shrines gather more guardians. */
export const SHRINE_GROWTH = 1.03;
export const SHRINE_GROWTH_EVERY = 10;
export const SHRINE_WALL = 5;
/** Shrines are this far from home (and at least SHRINE_RIVAL_GAP from every rival capital). */
export const SHRINE_DISTANCE: [min: number, max: number] = [12, 22];
export const SHRINE_RIVAL_GAP = 7;
/** Guardians come back slower than camp garrisons. */
export const SHRINE_REGEN = 0.04;
