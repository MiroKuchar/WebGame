import type { Resources } from '../data/resources';
import type { UnitId } from '../data/units';
import { ask } from './core';
import type { GameState, Owner, VillageId } from './types';

export type ResearchCheck = { cost: Resources; toLevel: number; /** Game hours at this world's building speed. */ hours: number } & ({ ok: true } | { ok: false; reason: string });
export const checkResearch = (state: GameState, village: VillageId, unit: UnitId): ResearchCheck => ask(state, 'checkResearch', village, unit);
/** The tribe's biggest Smithy. */
export const smithyLevel = (state: GameState, owner: Owner): number => ask(state, 'smithyLevel', owner);
/** Attack and defense multiplier per researched unit. */
export const researchMods = (state: GameState, owner: Owner): Partial<Record<UnitId, number>> => ask(state, 'researchMods', owner);
