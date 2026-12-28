import type { Resources } from '../data/resources';
import type { BattlePlan } from '../data/tactics';
import { emptyUnits, UNIT_IDS, unitLabel, UNITS, type TrainingBuilding, type UnitCounts, type UnitId } from '../data/units';
import { ask } from './core';
import type { ArmyMission, GameState, Owner, Village, VillageId } from './types';

// ---------- sums ----------

const sum = (u: UnitCounts, of: (id: UnitId) => number): number => {
  let s = 0;
  for (const id of UNIT_IDS) if (u[id]) s += u[id] * of(id);
  return s;
};
export const totalUnits = (u: UnitCounts): number => sum(u, () => 1);
export const unitsUpkeep = (u: UnitCounts): number => sum(u, (id) => UNITS[id].upkeep);
export const carryCapacity = (u: UnitCounts): number => sum(u, (id) => UNITS[id].carry);
export const attackStrength = (u: UnitCounts): number => sum(u, (id) => UNITS[id].attack);

export function subUnits(a: UnitCounts, b: UnitCounts): UnitCounts {
  const out = emptyUnits();
  for (const id of UNIT_IDS) out[id] = Math.max(0, a[id] - b[id]);
  return out;
}

/** "30 Spearmen, 12 Axemen". */
export function describeUnits(u: UnitCounts): string {
  const parts = UNIT_IDS.filter((id) => u[id] > 0).map((id) => unitLabel(id, u[id]));
  return parts.length ? parts.join(', ') : 'no troops';
}

/** All troops a village owns: at home, on the march and stationed elsewhere. */
export const ownedTroops = (state: GameState, v: Village): UnitCounts => ask(state, 'ownedTroops', v.id);

// ---------- training ----------

export type TrainCheck = { cost: Resources; maxAffordable: number } & ({ ok: true } | { ok: false; reason: string });
export const checkTrain = (state: GameState, v: Village, unit: UnitId, count: number): TrainCheck => ask(state, 'checkTrain', v.id, unit, count);
/** Game hours until a training building has worked off its queue. */
export const trainingHoursLeft = (state: GameState, v: Village, building: TrainingBuilding): number => ask(state, 'trainingHoursLeft', v.id, building);

/** Villages a tribe may hold beyond its first (from its Academies), how many of those places are taken, and how many are free. */
export function expansionSlots(state: GameState, owner: Owner = 'player'): { total: number; used: number; free: number } {
  const [total, used, free] = ask<[number, number, number]>(state, 'expansionSlots', owner);
  return { total, used, free };
}

// ---------- sending ----------

export type SendCheck = { /** Game hours on the road. */ travel: number; arriveAt: number } & ({ ok: true } | { ok: false; reason: string });
/** May this army leave, and when would it arrive? */
export const checkSend = (state: GameState, from: VillageId, to: VillageId, troops: UnitCounts, mission: ArmyMission = 'raid', plan?: BattlePlan, warlord = false): SendCheck =>
  ask(state, 'checkSend', from, to, troops, mission, plan ?? null, warlord);
