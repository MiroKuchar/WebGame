import type { UnitCounts } from '../data/units';
import { ask, rule } from './core';
import type { GameState, Village, VillageId } from './types';

/** How many times stronger the guardians of the shrines are at a game hour than on the first day. */
export const guardStrength = (time: number): number => rule('guardStrength', time);
/** The host that rides out, and the garrison that keeps a shrine, at this point of the game. */
export const guardHost = (time: number): UnitCounts => rule('guardHost', time);
export const shrineGarrison = (time: number): UnitCounts => rule('shrineGarrison', time);
/** The nearest shrine still held by its guardians that watches over this place, if any. */
export function guardedBy(state: GameState, at: { x: number; y: number }): Village | undefined {
  const id = ask<VillageId | null>(state, 'guardedBy', [at.x, at.y]);
  return id ? state.villages[id] : undefined;
}
