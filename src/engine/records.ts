import { RESOURCE_KEYS, zeroResources, type Resources } from '../data/resources';
import { ask } from './core';
import type { ClanTotals, GameState, StatPoint, TribeId } from './types';

/** The player's tribe right now, for the chronicle. */
export const statPoint = (state: GameState): StatPoint => ask(state, 'statPoint');

/** One clan's line in the observer's ledger. */
export interface LedgerRow {
  id: TribeId;
  villages: number;
  people: number;
  might: number;
  score: number;
  /** Net per hour (grain after upkeep). */
  production: Resources;
  stores: Resources;
  caps: Resources;
  /** Grain eaten an hour by people and troops. */
  upkeep: number;
  troopsHome: number;
  troopsAway: number;
  research: number;
  totals: ClanTotals;
}

export const ledgerRow = (state: GameState, id: TribeId): LedgerRow => ask(state, 'ledgerRow', id);

/**
 * How many hours of output the land holds in store, per resource: low means it is spent as fast as it is
 * made (scarce), high means it piles up. A resource made at a loss (grain eaten faster than grown) is 0.
 */
export function stockDays(production: Resources, stores: Resources): Resources {
  const out = zeroResources();
  for (const k of RESOURCE_KEYS) out[k] = production[k] > 0 ? stores[k] / production[k] : 0;
  return out;
}
