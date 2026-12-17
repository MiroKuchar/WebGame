import { seasonTravel } from '../data/seasons';
import { EXCHANGE_PER_LEVEL, EXCHANGE_RATE, MERCHANT_CAPACITY, MERCHANT_SPEED, merchantsFor } from '../data/buildings';
import { hasResources, mapResources, RESOURCE_KEYS, type ResourceKey, type Resources } from '../data/resources';
import { emptyUnits } from '../data/units';
import type { GameState, Movement, Village, VillageId } from './types';
import { storageCaps } from './village';
import { distance, travelTurns } from './world';

export type Check = { ok: true } | { ok: false; reason: string };

export const merchantsBusy = (state: GameState, v: Village): number =>
  state.movements.filter((m) => m.homeId === v.id).reduce((s, m) => s + (m.merchants ?? 0), 0);

export const merchantsAvailable = (state: GameState, v: Village): number =>
  Math.max(0, merchantsFor(v.buildings.market) - merchantsBusy(state, v));

export const merchantsNeeded = (r: Resources): number =>
  Math.ceil(RESOURCE_KEYS.reduce((s, k) => s + r[k], 0) / MERCHANT_CAPACITY);

export function checkSendResources(state: GameState, fromId: VillageId, toId: VillageId, r: Resources): Check & { travel: number; merchants: number } {
  const from = state.villages[fromId];
  const to = state.villages[toId];
  const merchants = merchantsNeeded(r);
  const travel = from && to ? travelTurns(distance(from, to), MERCHANT_SPEED) + seasonTravel(state.turn) : 0;
  const fail = (reason: string) => ({ ok: false as const, reason, travel, merchants });
  if (!from || from.owner !== 'player') return fail('Unknown village');
  if (!to || to.owner !== 'player' || to.id === from.id) return fail('Merchants only travel between your own villages');
  if (from.buildings.market < 1) return fail('Build a Marketplace first');
  if (!RESOURCE_KEYS.every((k) => Number.isInteger(r[k]) && r[k] >= 0)) return fail('Invalid amounts');
  if (merchants === 0) return fail('Choose what to send');
  if (!hasResources(from.resources, r)) return fail('Not enough resources');
  if (merchants > merchantsAvailable(state, from)) return fail(`Needs ${merchants} merchants, ${merchantsAvailable(state, from)} free`);
  return { ok: true, travel, merchants };
}

export function sendResources(state: GameState, fromId: VillageId, toId: VillageId, r: Resources): Movement {
  const check = checkSendResources(state, fromId, toId, r);
  if (!check.ok) throw new Error(check.reason);
  const from = state.villages[fromId];
  from.resources = mapResources(from.resources, (have, k) => have - r[k]);
  const m: Movement = {
    id: `m${state.nextId++}`,
    kind: 'trade',
    merchants: check.merchants,
    homeId: fromId,
    fromId,
    toId,
    troops: emptyUnits(),
    loot: { ...r },
    departTurn: state.turn,
    arriveTurn: state.turn + check.travel,
  };
  state.movements.push(m);
  return m;
}

/**
 * Delivers what fits in the target's storage and starts the merchants' trip home,
 * carrying back whatever did not fit. Returns [delivered, carried back]. Mutates state.
 */
export function deliverGoods(state: GameState, m: Movement): [number, number] {
  const to = state.villages[m.toId];
  const home = state.villages[m.homeId];
  let delivered = 0;
  let leftover = { ...m.loot };
  if (to && to.owner === home?.owner) {
    const caps = storageCaps(to);
    const before = to.resources;
    to.resources = mapResources(before, (have, k) => Math.min(caps[k], have + m.loot[k]));
    leftover = mapResources(m.loot, (sent, k) => sent - (to.resources[k] - before[k]));
    delivered = RESOURCE_KEYS.reduce((s, k) => s + to.resources[k] - before[k], 0);
  }
  if (home && to) {
    state.movements.push({
      id: `m${state.nextId++}`,
      kind: 'return',
      merchants: m.merchants,
      homeId: home.id,
      fromId: to.id,
      toId: home.id,
      troops: emptyUnits(),
      loot: leftover,
      departTurn: state.turn + 1,
      arriveTurn: state.turn + 1 + travelTurns(distance(to, home), MERCHANT_SPEED) + seasonTravel(state.turn + 1),
    });
  }
  return [delivered, RESOURCE_KEYS.reduce((s, k) => s + leftover[k], 0)];
}

// ---------- exchange with traders ----------

export const exchangeLimit = (v: Village): number => v.buildings.market * EXCHANGE_PER_LEVEL;
export const exchangeLeft = (v: Village): number => Math.max(0, exchangeLimit(v) - v.exchangeUsed);
export const exchangeReturn = (amount: number): number => Math.floor(amount * EXCHANGE_RATE);

export function checkExchange(v: Village, give: ResourceKey, get: ResourceKey, amount: number): Check {
  if (v.buildings.market < 1) return { ok: false, reason: 'Build a Marketplace first' };
  if (give === get) return { ok: false, reason: 'Choose two different resources' };
  if (!Number.isInteger(amount) || amount <= 0) return { ok: false, reason: 'Choose an amount' };
  if (amount > v.resources[give]) return { ok: false, reason: 'Not enough to trade' };
  if (amount > exchangeLeft(v)) return { ok: false, reason: `Traders take at most ${exchangeLeft(v)} more today` };
  return { ok: true };
}

/** Swaps resources at EXCHANGE_RATE. What does not fit in storage is lost. Mutates the village. */
export function exchange(v: Village, give: ResourceKey, get: ResourceKey, amount: number): void {
  const check = checkExchange(v, give, get, amount);
  if (!check.ok) throw new Error(check.reason);
  v.resources[give] -= amount;
  v.resources[get] = Math.min(storageCaps(v)[get], v.resources[get] + exchangeReturn(amount));
  v.exchangeUsed += amount;
}
