import { buildingCostFactor, buildTimeFactor } from './realm';
import { factorOf } from '../data/speed';
import { BUILDINGS, hallSpeedFactor } from '../data/buildings';
import {
  FIELD_BASE_COST,
  FIELD_BASE_HOURS,
  FIELD_COST_GROWTH,
  FIELD_NAMES,
  FIELD_HOUR_GROWTH,
  MAX_FIELD_LEVEL,
} from '../data/fields';
import { hasResources, mapResources, RESOURCE_KEYS, type Resources } from '../data/resources';
import { popPerLevel, spareGrain, storageCaps, store } from './village';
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
  let level = currentLevel(v, target);
  for (const q of v.queue) if (sameTarget(q.target, target)) level++;
  return level;
}

export function maxLevel(target: ConstructionTarget): number {
  return target.type === 'field' ? MAX_FIELD_LEVEL : BUILDINGS[target.id].maxLevel;
}

/** growth^(level − 1), worked out once per level: the clans weigh thousands of upgrades an hour. */
const curves = new Map<number, number[]>();
function curve(growth: number, level: number): number {
  let list = curves.get(growth);
  if (!list) curves.set(growth, (list = []));
  return (list[level] ??= Math.pow(growth, level - 1));
}

/** Cost of a level, before culture discounts. Used by the game and by the wiki's level tables. */
export function levelCost(target: ConstructionTarget, toLevel: number, factor = 1): Resources {
  const field = target.type === 'field';
  const base = field ? FIELD_BASE_COST[target.kind] : BUILDINGS[target.id].baseCost;
  const mult = curve(field ? FIELD_COST_GROWTH : BUILDINGS[target.id].costGrowth, toLevel) * factor;
  return { timber: roundTo5(base.timber * mult), clay: roundTo5(base.clay * mult), ore: roundTo5(base.ore * mult), grain: roundTo5(base.grain * mult) };
}

/** Levels up to this one go faster than the long-run curve; from here on they follow it. */
export const EARLY_LEVELS = 10;
/** The first level takes this share of the long-run curve: minutes, not hours. */
export const FIRST_LEVEL_SHARE = 1 / 12;
/** Early levels are quick: level 1 takes a twelfth of the curve, rising evenly to the full curve at EARLY_LEVELS. */
export const earlyRamp = (level: number): number => (level >= EARLY_LEVELS ? 1 : Math.min(1, FIRST_LEVEL_SHARE * Math.pow(1 / FIRST_LEVEL_SHARE, (level - 1) / (EARLY_LEVELS - 1))));

/** Game hours a level takes at 1× building, with a given Main Building level, before culture bonuses. */
export function levelHours(target: ConstructionTarget, toLevel: number, hallLevel: number, factor = 1): number {
  const [base, growth] =
    target.type === 'field'
      ? [FIELD_BASE_HOURS, FIELD_HOUR_GROWTH]
      : [BUILDINGS[target.id].baseHours, BUILDINGS[target.id].hourGrowth];
  return base * curve(growth, toLevel) * earlyRamp(toLevel) * hallSpeedFactor(hallLevel) * factor;
}

export const upgradeCost = (_v: Village, target: ConstructionTarget, toLevel: number, factor = 1): Resources => levelCost(target, toLevel, factor);

export const upgradeHours = (v: Village, target: ConstructionTarget, toLevel: number, factor = 1): number =>
  levelHours(target, toLevel, v.buildings.hall, factor);

export type UpgradeCheck = {
  toLevel: number;
  cost: Resources;
  /** Game hours of work at this world's building speed. */
  hours: number;
} & ({ ok: true } | { ok: false; reason: string });

/**
 * Everything the UI needs to show an upgrade button, and the rules for allowing it. `spare` is the
 * village's spare grain, if the caller has just worked it out.
 */
export function checkUpgrade(state: GameState, v: Village, target: ConstructionTarget, spare?: number): UpgradeCheck {
  const toLevel = pendingLevel(v, target) + 1;
  const cost = upgradeCost(v, target, toLevel, target.type === 'building' ? buildingCostFactor(state, v.owner, target.id) : 1);
  const hours = upgradeHours(v, target, toLevel, buildTimeFactor(state, v.owner) / factorOf(state.speed, 'build'));
  const fail = (reason: string): UpgradeCheck => ({ ok: false, reason, toLevel, cost, hours });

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
  if (!isGrainField && (spare ?? spareGrain(state, v)) - popPerLevel(target) < 0) {
    return fail('Not enough grain to feed more people. Upgrade the Farm first');
  }
  return { ok: true, toLevel, cost, hours };
}

/** Mutates the village: pays and queues. Call checkUpgrade first. */
export function enqueueUpgrade(state: GameState, v: Village, target: ConstructionTarget): void {
  const check = checkUpgrade(state, v, target);
  if (!check.ok) throw new Error(check.reason);
  v.resources = mapResources(v.resources, (have, k) => have - check.cost[k]);
  v.queue.push({ target, toLevel: check.toLevel, totalHours: check.hours, paid: check.cost });
  startBuilding(v, state.time);
}

/** Builders take up waiting items as they come free: those now being built get their finishing hour. */
export function startBuilding(v: Village, time: number): void {
  v.queue.forEach((q, i) => {
    if (q.finishAt === undefined && isBuilding(v, i)) q.finishAt = time + q.totalHours;
  });
}

/** The game hour of the next finished build in a village, or Infinity. */
export const nextBuildAt = (v: Village): number => {
  let t = Infinity;
  for (const q of v.queue) if (q.finishAt !== undefined && q.finishAt < t) t = q.finishAt;
  return t;
};

/**
 * Cancels a queued item. Any later items for the same target are cancelled too,
 * because their level depends on it. Not-started items refund 100%, items in progress 75%.
 * Refunds are capped by storage.
 */
export function cancelQueueItem(v: Village, index: number, time: number): void {
  const item = v.queue[index];
  if (!item) throw new Error('No such queue item');
  const toCancel = v.queue
    .map((q, i) => ({ q, i }))
    .filter(({ q, i }) => i === index || (i > index && sameTarget(q.target, item.target)));
  for (const { q } of toCancel) {
    const rate = q.finishAt !== undefined ? 0.75 : 1;
    store(v, mapResources(q.paid, (x) => Math.floor(x * rate)));
  }
  const removed = new Set(toCancel.map(({ i }) => i));
  v.queue = v.queue.filter((_, i) => !removed.has(i));
  // Items that now come first start with their full duration (they never counted down).
  startBuilding(v, time);
}

/** Completes every build finished by `time`, and sets builders on what waits. Mutates the village. */
export function completeConstruction(v: Village, time: number, events: GameEvent[]): void {
  const done = v.queue.filter((q) => q.finishAt !== undefined && q.finishAt <= time + 1e-9);
  if (!done.length) return;
  for (const item of done) {
    if (item.target.type === 'field') v.fields[item.target.kind] = item.toLevel;
    else v.buildings[item.target.id] = item.toLevel;
    events.push({ at: item.finishAt!, kind: 'construction', villageId: v.id, text: `${targetName(v, item.target)} reached level ${item.toLevel}.` });
  }
  v.queue = v.queue.filter((q) => !done.includes(q));
  startBuilding(v, time);
}
