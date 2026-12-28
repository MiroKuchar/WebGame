import { BUILDINGS, expansionSlots } from '../data/buildings';
import { hasResources, mapResources, type Resources } from '../data/resources';
import {
  emptyUnits,
  TRAINING_BUILDINGS,
  trainingPointsPerHour,
  UNIT_IDS,
  UNITS,
  unitLabel,
  type TrainingBuilding,
  type UnitCounts,
  type UnitId,
} from '../data/units';
import { marchesFrom, villagesOf } from './lookup';
import type { GameEvent, GameState, Owner, Village } from './types';
import { trainingSpeed, unitCost } from './realm';
import { factorOf } from '../data/speed';
import { store } from './village';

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

// These run many thousands of times an hour, so they are plain loops that make no garbage.
const totalOf = (weight: (id: UnitId) => number) => {
  const weights = UNIT_IDS.map(weight);
  return (u: UnitCounts): number => {
    let s = 0;
    for (let i = 0; i < UNIT_IDS.length; i++) {
      const n = u[UNIT_IDS[i]];
      if (n) s += n * weights[i];
    }
    return s;
  };
};

export const totalUnits = totalOf(() => 1);

export const hasUnits = (have: UnitCounts, need: UnitCounts): boolean => UNIT_IDS.every((id) => have[id] >= need[id]);

export const unitsUpkeep = totalOf((id) => UNITS[id].upkeep);

export const carryCapacity = totalOf((id) => UNITS[id].carry);

export const attackStrength = totalOf((id) => UNITS[id].attack);

/** Tiles per game hour of the slowest unit in the group (mounted units get the culture's bonus). Infinity for an empty group. */
export const armySpeed = (u: UnitCounts, mountedBonus = 0): number => {
  let slowest = Infinity;
  for (const id of UNIT_IDS) if (u[id] > 0) slowest = Math.min(slowest, UNITS[id].speed + (UNITS[id].mounted ? mountedBonus : 0));
  return slowest;
};

/** All troops a village owns: at home and on the march. */
export function ownedTroops(state: GameState, v: Village): UnitCounts {
  const out = { ...v.troops };
  for (const m of marchesFrom(state, v.id)) for (const id of UNIT_IDS) out[id] += m.troops[id];
  for (const host of v.abroad ?? none) for (const id of UNIT_IDS) out[id] += state.villages[host].guests?.[v.id]?.[id] ?? 0;
  return out;
}
const none: readonly string[] = [];

/** Grain all of a village's troops eat per game hour: at home, on the march and stationed elsewhere. */
export function troopUpkeep(state: GameState, v: Village): number {
  let s = unitsUpkeep(v.troops);
  for (const m of marchesFrom(state, v.id)) s += unitsUpkeep(m.troops);
  for (const host of v.abroad ?? none) {
    const troops = state.villages[host].guests?.[v.id];
    if (troops) s += unitsUpkeep(troops);
  }
  return s;
}

// ---------- training ----------

export type TrainCheck = { cost: Resources; maxAffordable: number } & ({ ok: true } | { ok: false; reason: string });

// ---------- expansion slots ----------

/** Villages a tribe may hold beyond its first, from all its Academies. */
export const totalExpansionSlots = (state: GameState, owner: Owner = 'player'): number =>
  villagesOf(state, owner).reduce((s, v) => s + expansionSlots(v.buildings.lodge), 0);

/** Slots taken: extra villages already held, plus every Noble alive or in training. */
export function usedExpansionSlots(state: GameState, owner: Owner = 'player'): number {
  const mine = villagesOf(state, owner);
  let envoys = 0;
  for (const v of mine) {
    envoys += v.troops.noble + v.training.lodge.reduce((s, t) => s + (t.unitId === 'noble' ? t.remaining : 0), 0);
  }
  for (const v of mine) for (const m of marchesFrom(state, v.id)) envoys += m.troops.noble;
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
  if (last && last.unitId === unitId) {
    last.remaining += count;
    last.count = (last.count ?? last.remaining - count) + count;
  } else queue.push({ unitId, remaining: count, count });
}

/** Cancels a training batch, refunding the units not yet trained (capped by storage). */
export function cancelTraining(state: GameState, v: Village, building: TrainingBuilding, index: number): void {
  const item = v.training[building][index];
  if (!item) throw new Error('No such training batch');
  store(v, mapResources(unitCost(state, v.owner, item.unitId), (c) => c * item.remaining));
  v.training[building].splice(index, 1);
  if (index === 0) v.trainProgress[building] = 0;
}

/** Training points a building makes per game hour, all bonuses and the world's training speed included. */
export const trainingRate = (state: GameState, v: Village, building: TrainingBuilding): number =>
  trainingPointsPerHour(v.buildings[building]) * trainingSpeed(state, v.owner, building) * factorOf(state.speed, 'train');

/** Game hours until the whole queue of a building is trained, counted from the village's last settling. */
export function trainingHoursLeft(state: GameState, v: Village, building: TrainingBuilding): number {
  const pts = trainingRate(state, v, building);
  if (pts <= 0) return Infinity;
  const needed = v.training[building].reduce((s, t) => s + t.remaining * UNITS[t.unitId].trainPoints, 0);
  return Math.max(0, needed - v.trainProgress[building]) / pts;
}

/** Game hours until the next unit of a building's queue is done, counted from the village's last settling. */
export function nextUnitHours(state: GameState, v: Village, building: TrainingBuilding): number {
  const head = v.training[building][0];
  const pts = trainingRate(state, v, building);
  if (!head || pts <= 0) return Infinity;
  return Math.max(0, UNITS[head.unitId].trainPoints - v.trainProgress[building]) / pts;
}

/**
 * Trains for `hours` of game time: points build up continuously and units step out as they are
 * paid for. A finished batch is logged once. Mutates the village. Returns the grain (at 1× resources)
 * the new soldiers ate, each from the moment it stepped out.
 */
export function trainFor(state: GameState, v: Village, hours: number, events: GameEvent[]): number {
  let eaten = 0;
  for (const building of TRAINING_BUILDINGS) {
    const queue = v.training[building];
    if (queue.length === 0) {
      v.trainProgress[building] = 0;
      continue;
    }
    const rate = trainingRate(state, v, building);
    let points = v.trainProgress[building] + rate * hours;
    while (queue.length > 0 && points >= UNITS[queue[0].unitId].trainPoints - 1e-9) {
      const head = queue[0];
      const { trainPoints, upkeep } = UNITS[head.unitId];
      const n = Math.min(head.remaining, Math.floor((points + 1e-9) / trainPoints));
      // The i-th of them stepped out (points − i·trainPoints) / rate hours before the end.
      if (rate > 0) eaten += (upkeep * (n * points - (trainPoints * n * (n + 1)) / 2)) / rate;
      points -= n * trainPoints;
      head.remaining -= n;
      v.troops[head.unitId] += n;
      if (head.remaining === 0) {
        queue.shift();
        // Stamped with the hour the last unit stepped out.
        const at = v.settledAt + hours - (rate > 0 ? points / rate : 0);
        events.push({ at, kind: 'training', villageId: v.id, text: `${unitLabel(head.unitId, head.count ?? 1)} trained in ${v.name}.` });
      }
    }
    v.trainProgress[building] = queue.length > 0 ? Math.max(0, points) : 0;
  }
  return eaten;
}

export function describeUnits(u: UnitCounts): string {
  const parts = UNIT_IDS.filter((id) => u[id] > 0).map((id) => unitLabel(id, u[id]));
  return parts.length ? parts.join(', ') : 'no troops';
}
