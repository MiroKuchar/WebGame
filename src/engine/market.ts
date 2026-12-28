import { EXCHANGE_RATE } from '../data/buildings';
import type { ResourceKey, Resources } from '../data/resources';
import { ask, rule } from './core';
import type { Check, GameState, Village, VillageId } from './types';

export const merchantsAvailable = (state: GameState, v: Village): number => ask(state, 'merchantsAvailable', v.id);
export const merchantsNeeded = (goods: Resources): number => rule('merchantsNeeded', goods);
export const checkSendResources = (state: GameState, from: VillageId, to: VillageId, goods: Resources): Check & { travel: number; merchants: number } =>
  ask(state, 'checkSendResources', from, to, goods);

/** What a Marketplace can still swap this hour. */
export const exchangeLeft = (v: Village): number => rule('exchangeLeft', v);
export const exchangeReturn = (amount: number): number => Math.floor(amount * EXCHANGE_RATE);
export const checkExchange = (v: Village, give: ResourceKey, get: ResourceKey, amount: number): Check => rule('checkExchange', v, give, get, amount);
