import { BUILDINGS, expansionSlots } from '../data/buildings';
import { hasResources, mapResources, type Resources } from '../data/resources';
import {
  emptyUnits,
  TRAINING_BUILDINGS,
  trainingPointsPerTurn,
  UNIT_IDS,
  UNITS,
  unitLabel,
  type TrainingBuilding,
  type UnitCounts,
  type UnitId,
} from '../data/units';
import type { GameEvent, GameState, Owner, Village } from './types';
import { unitCost } from './realm';

export const MAX_TRAIN_QUEUE = 5;

// ---------- unit count helpers ----------

export const addUnits = (a: UnitCounts, b: UnitCounts): UnitCounts => {
  const out = emptyUnits();
  for (const id of UNIT_IDS) out[id] = a[id] + b[id];
  return out;
};

export const subUnits = (a: UnitCounts, b: UnitCounts): UnitCounts => {
  const out = emptyUnits();
  for (const id of UNIT_IDS) out[id] = Math.max(0, a[id] - b[id]);
  return out;
};

export const totalUnits = (u: UnitCounts): number => UNIT_IDS.reduce((s, id) => s + u[id], 0);

export const hasUnits = (have: UnitCounts, need: UnitCounts): boolean => UNIT_IDS.every((id) => have[id] >= need[id]);

export const unitsUpkeep = (u: UnitCounts): number => UNIT_IDS.reduce((s, id) => s + u[id] * UNITS[id].upkeep, 0);

export const carryCapacity = (u: UnitCounts): number => UNIT_IDS.reduce((s, id) => s + u[id] * UNITS[id].carry, 0);

export const attackStrength = (u: UnitCounts): number => UNIT_IDS.reduce((s, id) => s + u[id] * UNITS[id].attack, 0);

/** Tiles per turn of the slowest unit in the group (mounted units get the culture's bonus). Infinity for an empty group. */
export const armySpeed = (u: UnitCounts, mountedBonus = 0): number =>
  UNIT_IDS.filter((id) => u[id] > 0).reduce((s, id) => Math.min(s, UNITS[id].speed + (UNITS[id].mounted ? mountedBonus : 0)), Infinity);

/** All troops a village owns: at home and on the march. */
export function ownedTroops(state: GameState, v: Village): UnitCounts {
  return state.movements.filter((m) => m.homeId === v.id).reduce((acc, m) => addUnits(acc, m.troops), v.troops);
}

// ---------- training ----------

export type TrainCheck = { cost: Resources; maxAffordable: number } & ({ ok: true } | { ok: false; reason: string });

// ---------- expansion slots ----------

const ownVillages = (state: GameState, owner: Owner) => state.villageOrder.map((id) => state.villages[id]).filter((v) => v.owner === owner);

/** Villages a tribe may hold beyond its first, from all its Academies. */
export const totalExpansionSlots = (state: GameState, owner: Owner = 'player'): number =>
  ownVillages(state, owner).reduce((s, v) => s + expansionSlots(v.buildings.lodge), 0);

/** Slots taken: extra villages already held, plus every Noble alive or in training. */
export function usedExpansionSlots(state: GameState, owner: Owner = 'player'): number {
  const mine = ownVillages(state, owner);
  let envoys = 0;
  for (const v of mine) {
    envoys += v.troops.noble + v.training.lodge.reduce((s, t) => s + (t.unitId === 'noble' ? t.remaining : 0), 0);
  }
  for (const m of state.movements) if (state.villages[m.homeId]?.owner === owner) envoys += m.troops.noble;
  return Math.max(0, mine.length - 1) + envoys;
}

export const freeExpansionSlots = (state: GameState, owner: Owner = 'player'): number =>
  Math.max(0, totalExpansionSlots(state, owner) - usedExpansionSlots(state, owner));

export function checkTrain(state: GameState, v: Village, unitId: UnitId, count: number): TrainCheck {
  const def = UNITS[unitId];
  const each = unitCost(state, v.owner, unitId);
  const cost = mapResources(each, (c) => c * count);
  const maxAffordable = Math.min(...(['timber', 'clay', 'ore', 'grain'] as const).map((k) => Math.floor(v.resources[k] / each[k])));
  const fail = (reason: string): TrainCheck => ({ ok: false, reason, cost, maxAffordable });
  if (def.wild) return fail('Beasts cannot be trained');
  const lvl = v.buildings[def.building];
  if (lvl < def.buildingLevel) return fail(`Requires ${BUILDINGS[def.building].name} level ${def.buildingLevel}`);
  if (!Number.isInteger(count) || count < 1) return fail('Choose how many to train');
  if (v.training[def.building].length >= MAX_TRAIN_QUEUE) return fail('Training queue is full');
  if (unitId === 'noble' && count > freeExpansionSlots(state, v.owner)) {
    return fail('No free expansion slot. Upgrade an Academy (levels 1, 5, 10, 15, 20)');
  }
  if (!hasResources(v.resources, cost)) return fail('Not enough resources');
  return { ok: true, cost, maxAffordable };
}

export function enqueueTraining(state: GameState, v: Village, unitId: UnitId, count: number): void {
  const check = checkTrain(state, v, unitId, count);
  if (!check.ok) throw new Error(check.reason);
  v.resources = mapResources(v.resources, (have, k) => have - check.cost[k]);
  const queue = v.training[UNITS[unitId].building];
  const last = queue.at(-1);
  if (last && last.unitId === unitId) last.remaining += count;
  else queue.push({ unitId, remaining: count });
}

/** Cancels a training batch, refunding the units not yet trained (capped by storage). */
export function cancelTraining(state: GameState, v: Village, building: TrainingBuilding, index: number, caps: Resources): void {
  const item = v.training[building][index];
  if (!item) throw new Error('No such training batch');
  const refund = mapResources(unitCost(state, v.owner, item.unitId), (c) => c * item.remaining);
  v.resources = mapResources(v.resources, (have, k) => Math.min(caps[k], have + refund[k]));
  v.training[building].splice(index, 1);
  if (index === 0) v.trainProgress[building] = 0;
}

/** Turns until the whole queue of a building is trained (for display). */
export function trainingTurnsLeft(v: Village, building: TrainingBuilding, speed = 1): number {
  const pts = trainingPointsPerTurn(v.buildings[building]) * speed;
  if (pts <= 0) return Infinity;
  const needed = v.training[building].reduce((s, t) => s + t.remaining * UNITS[t.unitId].trainPoints, 0);
  return Math.ceil(Math.max(0, needed - v.trainProgress[building]) / pts);
}

/** Spends this turn's training points. `speed` multiplies them (culture, relics). Mutates the village. */
export function advanceTraining(v: Village, turn: number, events: GameEvent[], speed: (b: TrainingBuilding) => number = () => 1): void {
  for (const building of TRAINING_BUILDINGS) {
    const queue = v.training[building];
    if (queue.length === 0) {
      v.trainProgress[building] = 0;
      continue;
    }
    let points = v.trainProgress[building] + Math.round(trainingPointsPerTurn(v.buildings[building]) * speed(building));
    const done = emptyUnits();
    while (queue.length > 0 && points >= UNITS[queue[0].unitId].trainPoints) {
      const head = queue[0];
      points -= UNITS[head.unitId].trainPoints;
      head.remaining -= 1;
      done[head.unitId] += 1;
      v.troops[head.unitId] += 1;
      if (head.remaining === 0) queue.shift();
    }
    v.trainProgress[building] = queue.length > 0 ? points : 0;
    if (totalUnits(done) > 0) {
      events.push({ turn, kind: 'training', villageId: v.id, text: `Trained ${describeUnits(done)}.` });
    }
  }
}

export function describeUnits(u: UnitCounts): string {
  const parts = UNIT_IDS.filter((id) => u[id] > 0).map((id) => unitLabel(id, u[id]));
  return parts.length ? parts.join(', ') : 'no troops';
}
