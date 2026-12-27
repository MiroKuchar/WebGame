import { RESOURCE_KEYS, type ResourceKey, type Resources } from './resources';

/** Every village has one field per resource. */
export const MAX_FIELD_LEVEL = 20;

/**
 * Output per game hour of a field, by level. One level here is about half a level of the old
 * 16-field layout on all four fields of a resource: level 20 = four old fields at level 10.
 */
export const FIELD_PRODUCTION = [24, 36, 48, 62, 76, 92, 108, 128, 148, 172, 196, 224, 252, 286, 320, 360, 400, 448, 496, 552, 608] as const;
/** The farm feeds everyone: it yields a quarter more. */
export const GRAIN_FIELD_BONUS = 1.25;

const GRAIN_PRODUCTION = FIELD_PRODUCTION.map((x) => Math.round(x * GRAIN_FIELD_BONUS));

export const fieldOutput = (kind: ResourceKey, level: number): number =>
  (kind === 'grain' ? GRAIN_PRODUCTION : FIELD_PRODUCTION)[Math.max(0, Math.min(MAX_FIELD_LEVEL, level))];

export const FIELD_NAMES: Record<ResourceKey, string> = {
  timber: 'Woodcutter',
  clay: 'Clay Pit',
  ore: 'Iron Mine',
  grain: 'Farm',
};

/** Cost of upgrading a field to level 1. Grows by FIELD_COST_GROWTH per level. */
export const FIELD_BASE_COST: Record<ResourceKey, Resources> = {
  timber: { timber: 45, clay: 75, ore: 35, grain: 25 },
  clay: { timber: 75, clay: 45, ore: 45, grain: 25 },
  ore: { timber: 65, clay: 65, ore: 25, grain: 35 },
  grain: { timber: 65, clay: 65, ore: 45, grain: 10 },
};
/** √1.45: two levels here grow as much as one level did with four fields per resource. */
export const FIELD_COST_GROWTH = 1.204;
export const FIELD_BASE_HOURS = 1;
export const FIELD_HOUR_GROWTH = 1.095;
/** Each field level adds this much population (grain upkeep). */
export const FIELD_POP_PER_LEVEL = 2;

export const uniformFields = (level: number): Record<ResourceKey, number> =>
  Object.fromEntries(RESOURCE_KEYS.map((k) => [k, level])) as Record<ResourceKey, number>;
