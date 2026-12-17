import { buildingCostFactor, buildTimeFactor } from './realm';
import { BUILDINGS, hallSpeedFactor } from '../data/buildings';
import {
  FIELD_BASE_COST,
  FIELD_BASE_TURNS,
  FIELD_COST_GROWTH,
  FIELD_NAMES,
  FIELD_TURN_GROWTH,
  MAX_FIELD_LEVEL,
} from '../data/fields';
import { hasResources, mapResources, RESOURCE_KEYS, type Resources } from '../data/resources';
import { netProduction, popPerLevel, storageCaps } from './village';
import type { ConstructionTarget, GameEvent, GameState, Village } from './types';

export const MAX_QUEUE = 4;

/** Builders working at the same time: two, a third from Main Building level 10. */
export const builders = (v: Village): number => (v.buildings.hall >= 10 ? 3 : 2);

/**
 * Is this queue item being built now? Builders take items in order, skipping one whose
 * earlier level (for the same field or building) is still in the queue.
 */
export function isBuilding(v: Village, index: number): boolean {
  let busy = 0;
  for (let i = 0; i < v.queue.length && busy < builders(v); i++) {
    if (v.queue.slice(0, i).some((q) => sameTarget(q.target, v.queue[i].target))) continue;
    if (i === index) return true;
    busy++;
  }
  return false;
}

const roundTo5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

export function targetName(_v: Village, target: ConstructionTarget): string {
  return target.type === 'field' ? FIELD_NAMES[target.kind] : BUILDINGS[target.id].name;
}

export function sameTarget(a: ConstructionTarget, b: ConstructionTarget): boolean {
  return a.type === 'field' ? b.type === 'field' && a.kind === b.kind : b.type === 'building' && a.id === b.id;
}

export function currentLevel(v: Village, target: ConstructionTarget): number {
  return target.type === 'field' ? v.fields[target.kind] : v.buildings[target.id];
}

/** Level the target will have once everything already queued for it completes. */
export function pendingLevel(v: Village, target: ConstructionTarget): number {
  const queued = v.queue.filter((q) => sameTarget(q.target, target)).length;
  return currentLevel(v, target) + queued;
}

export function maxLevel(target: ConstructionTarget): number {
  return target.type === 'field' ? MAX_FIELD_LEVEL : BUILDINGS[target.id].maxLevel;
}

/** Cost of a level, before culture discounts. Used by the game and by the wiki's level tables. */
export function levelCost(target: ConstructionTarget, toLevel: number, factor = 1): Resources {
  const [base, growth] =
    target.type === 'field'
      ? [FIELD_BASE_COST[target.kind], FIELD_COST_GROWTH]
      : [BUILDINGS[target.id].baseCost, BUILDINGS[target.id].costGrowth];
  const mult = Math.pow(growth, toLevel - 1) * factor;
  return mapResources(base, (x) => roundTo5(x * mult));
}

/** Turns a level takes with a given Main Building level, before culture bonuses. */
export function levelTurns(target: ConstructionTarget, toLevel: number, hallLevel: number, factor = 1): number {
  const [base, growth] =
    target.type === 'field'
      ? [FIELD_BASE_TURNS, FIELD_TURN_GROWTH]
      : [BUILDINGS[target.id].baseTurns, BUILDINGS[target.id].turnGrowth];
  return Math.max(1, Math.round(base * Math.pow(growth, toLevel - 1) * hallSpeedFactor(hallLevel) * factor));
}

export const upgradeCost = (_v: Village, target: ConstructionTarget, toLevel: number, factor = 1): Resources => levelCost(target, toLevel, factor);

export const upgradeTurns = (v: Village, target: ConstructionTarget, toLevel: number, factor = 1): number =>
  levelTurns(target, toLevel, v.buildings.hall, factor);

export type UpgradeCheck = {
  toLevel: number;
  cost: Resources;
  turns: number;
} & ({ ok: true } | { ok: false; reason: string });

/** Everything the UI needs to show an upgrade button, and the rules for allowing it. */
export function checkUpgrade(state: GameState, v: Village, target: ConstructionTarget): UpgradeCheck {
  const toLevel = pendingLevel(v, target) + 1;
  const cost = upgradeCost(v, target, toLevel, target.type === 'building' ? buildingCostFactor(state, v.owner, target.id) : 1);
  const turns = upgradeTurns(v, target, toLevel, buildTimeFactor(state, v.owner));
  const fail = (reason: string): UpgradeCheck => ({ ok: false, reason, toLevel, cost, turns });

  if (toLevel > maxLevel(target)) return fail('Maximum level reached');
  if (target.type === 'building') {
    const req = BUILDINGS[target.id].requires ?? {};
    for (const [id, lvl] of Object.entries(req)) {
      const def = BUILDINGS[id as keyof typeof BUILDINGS];
      if (v.buildings[def.id] < (lvl ?? 0)) return fail(`Requires ${def.name} level ${lvl}`);
    }
  }
  if (v.queue.length >= MAX_QUEUE) return fail('Build queue is full');

  const caps = storageCaps(v);
  for (const k of RESOURCE_KEYS) {
    if (cost[k] > caps[k]) return fail(`Needs a bigger ${k === 'grain' ? 'Granary' : 'Warehouse'}`);
  }
  if (!hasResources(v.resources, cost)) return fail('Not enough resources');

  const isGrainField = target.type === 'field' && target.kind === 'grain';
  if (!isGrainField && netProduction(state, v, false).grain - popPerLevel(target) < 0) {
    return fail('Not enough grain to feed more people. Upgrade the Farm first');
  }
  return { ok: true, toLevel, cost, turns };
}

/** Mutates the village: pays and queues. Call checkUpgrade first. */
export function enqueueUpgrade(state: GameState, v: Village, target: ConstructionTarget): void {
  const check = checkUpgrade(state, v, target);
  if (!check.ok) throw new Error(check.reason);
  v.resources = mapResources(v.resources, (have, k) => have - check.cost[k]);
  v.queue.push({ target, toLevel: check.toLevel, turnsLeft: check.turns, totalTurns: check.turns, paid: check.cost });
}

/**
 * Cancels a queued item. Any later items for the same target are cancelled too,
 * because their level depends on it. Not-started items refund 100%, items in progress 75%.
 * Refunds are capped by storage.
 */
export function cancelQueueItem(v: Village, index: number): void {
  const item = v.queue[index];
  if (!item) throw new Error('No such queue item');
  const caps = storageCaps(v);
  const toCancel = v.queue
    .map((q, i) => ({ q, i }))
    .filter(({ q, i }) => i === index || (i > index && sameTarget(q.target, item.target)));
  for (const { q, i } of toCancel) {
    const rate = isBuilding(v, i) ? 0.75 : 1;
    v.resources = mapResources(v.resources, (have, k) => Math.min(caps[k], have + Math.floor(q.paid[k] * rate)));
  }
  const removed = new Set(toCancel.map(({ i }) => i));
  v.queue = v.queue.filter((_, i) => !removed.has(i));
  // A new head starts with its full duration (it never counted down).
}

/** Counts down every item being built and completes finished ones. Mutates the village. */
export function advanceConstruction(v: Village, turn: number, events: GameEvent[]): void {
  const active = v.queue.filter((_, i) => isBuilding(v, i));
  for (const item of active) {
    item.turnsLeft -= 1;
    if (item.turnsLeft > 0) continue;
    if (item.target.type === 'field') v.fields[item.target.kind] = item.toLevel;
    else v.buildings[item.target.id] = item.toLevel;
    events.push({
      turn,
      kind: 'construction',
      villageId: v.id,
      text: `${targetName(v, item.target)} reached level ${item.toLevel}.`,
    });
  }
  v.queue = v.queue.filter((q) => q.turnsLeft > 0);
}
