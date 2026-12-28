import type { UnitCounts } from './units';
import { emptyUnits } from './units';

/** Five relics rest in guarded shrines. Hold four of them long enough and the land is yours. */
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
export const RELICS_TO_WIN = 4;
/** Game hours the relics must be held without a break. */
export const RELIC_HOLD_HOURS = 24;

/** The guardians of a shrine. */
export const SHRINE_GARRISON: UnitCounts = { ...emptyUnits(), warden: 320, knight: 90 };
/** What rides out at each village settled too near. */
export const SHRINE_HOST: UnitCounts = { ...emptyUnits(), warden: 100, knight: 80 };
/** Every GUARD_GROWTH_EVERY game hours shrines and their hosts grow by this much, up to GUARD_GROWTH_MAX times. */
export const GUARD_GROWTH = 1.015;
export const GUARD_GROWTH_EVERY = 10;
export const GUARD_GROWTH_MAX = 3;
/** Guardians attack villages this near to a shrine they hold; and only from that near can Nobles win it. */
export const GUARD_RANGE = 10;
/** Every village in their sight is attacked this often (game hours), the first time that long after it was settled. */
export const GUARD_EVERY = 24;
/** Loyalty a village loses when the guardians win there; it does not recover before they come again. At 0 its people go back to the wild. */
export const GUARD_LOYALTY = 50;
/** Shrines and the barbarian camps around them are held by few: their loyalty never rises above this, so two or three Nobles win one. */
export const GUARDED_LOYALTY = 40;
export const SHRINE_WALL = 5;
/** Guardians come back slower than camp garrisons. */
export const SHRINE_REGEN = 0.02;
