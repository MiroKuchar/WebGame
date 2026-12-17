import { mapResources, type Resources } from './resources';
import { UNITS, type UnitId } from './units';

/** Smithy research: each level makes one kind of soldier stronger, for the whole tribe. */
export const RESEARCH_MAX = 3;
/** Attack and defense added per research level. */
export const RESEARCH_STEP = 0.03;
/** Smithy levels needed for research levels 1, 2 and 3. */
export const RESEARCH_SMITHY = [1, 5, 10] as const;

/** The highest research level a Smithy of this level allows. */
export const researchCap = (smithy: number): number => RESEARCH_SMITHY.filter((need) => smithy >= need).length;

/** What researching a unit to a level costs: a multiple of the unit's own price. */
export const researchCost = (unit: UnitId, toLevel: number): Resources =>
  mapResources(UNITS[unit].cost, (x) => Math.round((x * [12, 30, 60][toLevel - 1]) / 10) * 10);

/** Game hours a research level takes at 1× building. A bigger Smithy works faster. */
export const researchHours = (toLevel: number, smithy: number): number => Math.max(2, [3, 6, 10][toLevel - 1] * Math.pow(0.96, Math.max(0, smithy - 1)));

/** Attack and defense multiplier for a research level. */
export const researchFactor = (level: number): number => 1 + RESEARCH_STEP * level;
