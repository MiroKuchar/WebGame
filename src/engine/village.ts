import { BUILDING_IDS, BUILDINGS, storageCapacity } from '../data/buildings';
import { FIELD_NAMES, FIELD_POP_PER_LEVEL, MAX_FIELD_LEVEL } from '../data/fields';
import { RESOURCE_KEYS, type Resources } from '../data/resources';
import { ask, rule } from './core';
import type { ConstructionTarget, GameState, Village } from './types';

// ---------- land and stores ----------

export const popPerLevel = (target: ConstructionTarget): number => (target.type === 'field' ? FIELD_POP_PER_LEVEL : BUILDINGS[target.id].popPerLevel);

/** People from built levels, plus levels already paid for in the queue. */
export function population(v: Village): number {
  let people = 0;
  for (const k of RESOURCE_KEYS) people += v.fields[k] * FIELD_POP_PER_LEVEL;
  for (const id of BUILDING_IDS) people += v.buildings[id] * BUILDINGS[id].popPerLevel;
  for (const q of v.queue) people += popPerLevel(q.target);
  return people;
}

/** How much of each resource a village can hold. */
export function storageCaps(v: Village): Resources {
  const warehouse = storageCapacity(v.buildings.warehouse);
  return { timber: warehouse, clay: warehouse, ore: warehouse, grain: storageCapacity(v.buildings.granary) };
}

/** What a village's fields bring in each game hour, before anything adds to it. */
export const grossProduction = (v: Village): Resources => rule('grossProduction', v);

/** What a village gains each game hour at this moment, after upkeep; with `season` false, in an average season. */
export const netProduction = (state: GameState, v: Village, season = true, at = state.time): Resources => ask(state, 'netProduction', v.id, season ? at : null);

// ---------- building ----------

export type UpgradeCheck = {
  toLevel: number;
  cost: Resources;
  /** Game hours of work at this world's building speed. */
  hours: number;
} & ({ ok: true } | { ok: false; reason: string });

/** Builders working at the same time. */
export const builders = (v: Village): number => rule('builders', v.buildings.hall);
/** Is this queue item being built now? */
export const isBuilding = (v: Village, index: number): boolean => rule('isBuilding', v, index);
/** Everything an upgrade button shows, and whether it may be pressed. */
export const checkUpgrade = (state: GameState, v: Village, target: ConstructionTarget): UpgradeCheck => ask(state, 'checkUpgrade', v.id, target);
/** Cost of a level, before culture discounts. */
export const levelCost = (target: ConstructionTarget, toLevel: number, factor = 1): Resources => rule('levelCost', target, toLevel, factor);
/** Game hours a level takes at 1× building, with a given Main Building level, before culture bonuses. */
export const levelHours = (target: ConstructionTarget, toLevel: number, hallLevel: number, factor = 1): number => rule('levelHours', target, toLevel, hallLevel, factor);

export const targetName = (target: ConstructionTarget): string => (target.type === 'field' ? FIELD_NAMES[target.kind] : BUILDINGS[target.id].name);
export const maxLevel = (target: ConstructionTarget): number => (target.type === 'field' ? MAX_FIELD_LEVEL : BUILDINGS[target.id].maxLevel);
export const sameTarget = (a: ConstructionTarget, b: ConstructionTarget): boolean =>
  a.type === 'field' ? b.type === 'field' && a.kind === b.kind : b.type === 'building' && a.id === b.id;
export const currentLevel = (v: Village, target: ConstructionTarget): number => (target.type === 'field' ? v.fields[target.kind] : v.buildings[target.id]);
/** Level the target will have once everything already queued for it completes. */
export const pendingLevel = (v: Village, target: ConstructionTarget): number =>
  currentLevel(v, target) + v.queue.filter((q) => sameTarget(q.target, target)).length;
