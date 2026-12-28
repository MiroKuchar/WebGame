import { emptyUnits, UNIT_IDS } from '../data/units';
import { forgetVillage } from './aiIntel';
import { villagesChanged, villagesOf } from './lookup';
import type { Rng } from './rng';
import { releaseOasesOf } from './oasis';
import { warlordFlees } from './warlord';
import { distance, isExplored } from './world';
import { partGuests } from './guests';
import { loyaltyCap, shrineGarrison } from './guardians';
import { BARBARIAN_TIERS, rollTraits } from './worldgen';
import type { GameEvent, GameState, Owner, Village } from './types';
import { population } from './village';

/** Loyalty recovered each turn. */
export const LOYALTY_REGEN = 3;
/** Loyalty of a village right after it changes hands. */
export const LOYALTY_AFTER_CAPTURE = 25;
/** After a Noble's visit, loyalty does not recover for this many game hours. */
export const UNREST_HOURS = 10;
/** Loyalty lost per surviving Noble in a won assault. */
export const ENVOY_HIT_MIN = 20;
export const ENVOY_HIT_MAX = 35;

export const envoyLoyaltyHit = (rng: Rng, envoys: number, power = 1): number => {
  let hit = 0;
  for (let i = 0; i < envoys; i++) hit += rng.int(ENVOY_HIT_MIN, ENVOY_HIT_MAX);
  return Math.round(hit * power);
};

/** Loyalty recovers a little every turn, except during unrest. Mutates state. */
export function regenLoyalty(state: GameState): void {
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    if (v.unrestUntil !== undefined && state.time < v.unrestUntil) continue;
    v.unrestUntil = undefined;
    v.loyalty = Math.min(loyaltyCap(state, v), v.loyalty + LOYALTY_REGEN);
  }
}

/** Total population of an owner's realm: the player's whole tribe, or a single barbarian camp. */
export function realmPopulation(state: GameState, owner: Owner, village: Village): number {
  if (owner === 'barbarian') return population(village);
  return villagesOf(state, owner).reduce((s, v) => s + population(v), 0);
}

/**
 * Morale: an attacker much bigger than its victim fights at reduced strength
 * (0.3 + 0.7 × defender/attacker, at most 1). Barbarian camps have no morale protection.
 */
export function morale(attackerPop: number, defenderPop: number, defenderOwner: Owner): number {
  if (defenderOwner === 'barbarian' || attackerPop <= 0) return 1;
  return Math.min(1, Math.max(0.3, 0.3 + (0.7 * defenderPop) / attackerPop));
}

/**
 * A village changes hands. It stops being a camp, the surviving attackers become its garrison
 * and its queues are cleared. Armies it had out move their home to the old owner's nearest
 * village (a camp's war parties simply disband). Mutates state.
 */
export function captureVillage(state: GameState, v: Village, newOwner: Owner, garrison: Village['troops'], rng: Rng, events: GameEvent[]): void {
  const oldOwner = v.owner;
  if (oldOwner !== 'barbarian') {
    const others = villagesOf(state, oldOwner).filter((o) => o !== v);
    partGuests(state, v, others.length ? others.reduce((best, o) => (distance(o, v) < distance(best, v) ? o : best)) : undefined);
  }
  const wasCamp = !!v.barbarian;
  v.owner = newOwner;
  v.barbarian = undefined;
  villagesChanged(state);
  v.loyalty = LOYALTY_AFTER_CAPTURE;
  v.unrestUntil = undefined;
  v.wrathAt = undefined;
  v.doctrine = 'hold';
  v.queue = [];
  v.training = { barracks: [], stable: [], workshop: [], lodge: [] };
  v.trainProgress = { barracks: 0, stable: 0, workshop: 0, lodge: 0 };
  v.troops = { ...emptyUnits(), ...garrison, noble: 0 };
  // The player's own villages have no hidden traits; a village in rival hands gets new ones to find.
  v.traits = newOwner === 'player' ? [] : rollTraits(rng, 2, v.troops);

  const refuges = oldOwner === 'barbarian' ? [] : villagesOf(state, oldOwner);
  state.movements = state.movements.flatMap((m) => {
    if (m.homeId !== v.id) return [m];
    if (refuges.length === 0) return [];
    const refuge = refuges.reduce((best, o) => (distance(o, v) < distance(best, v) ? o : best));
    return [{ ...m, homeId: refuge.id, toId: m.toId === v.id ? refuge.id : m.toId }];
  });

  delete state.intel[v.id];
  forgetVillage(state, v.id);
  releaseOasesOf(state, v.id);
  if (oldOwner === 'player') warlordFlees(state, v, events);
  if (newOwner === 'player') {
    events.push({
      at: state.time,
      kind: 'conquest',
      villageId: v.id,
      text: `${v.name} has sworn loyalty to your tribe!${wasCamp ? ' Its fields and buildings are yours.' : ''}`,
    });
  } else if (oldOwner === 'player') {
    events.push({ at: state.time, kind: 'warning', villageId: v.id, text: `${v.name} has fallen to ${tribeName(state, newOwner)}!` });
  } else if (isExplored(state.world, v.x, v.y)) {
    events.push({ at: state.time, kind: 'conquest', text: `Word reaches you: ${tribeName(state, newOwner)} took ${v.name}.` });
  }
}

/** The guardians drove a village's people out: it goes back to the wild, or a shrine back to its guardians. Mutates state. */
export function backToTheWild(state: GameState, v: Village, rng: Rng, events: GameEvent[]): void {
  captureVillage(state, v, 'barbarian', emptyUnits(), rng, events);
  v.loyalty = loyaltyCap(state, v);
  const tier = 3;
  const garrison = v.relic ? shrineGarrison(state.time) : { ...BARBARIAN_TIERS[tier].garrison };
  v.barbarian = { tier: v.relic ? 4 : tier, garrison, grudge: 0 };
  for (const u of UNIT_IDS) v.troops[u] = Math.ceil(garrison[u] / 2);
  v.traits = rollTraits(rng, v.barbarian.tier, garrison);
}

const tribeName = (state: GameState, owner: Owner) => (owner === 'barbarian' ? 'the wilds' : owner === 'player' ? owner : (state.tribes[owner]?.name ?? 'a tribe'));
