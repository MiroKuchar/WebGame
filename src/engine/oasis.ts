import { ask, rule } from './core';
import type { Check, GameState, VillageId } from './types';

/** Oases a village may hold with this Main Building. */
export const oasisSlots = (hallLevel: number): number => rule('oasisSlots', hallLevel);
export const checkClaim = (state: GameState, village: VillageId, oasis: VillageId): Check => ask(state, 'checkClaim', village, oasis);
export const checkRelease = (state: GameState, oasis: VillageId): Check => ask(state, 'checkRelease', oasis);
