import { seasonOf } from '../data/seasons';
import { factorOf } from '../data/speed';
import { BUILDINGS, BUILDING_IDS, storageCapacity } from '../data/buildings';
import { fieldOutput, FIELD_POP_PER_LEVEL } from '../data/fields';
import { mapResources, RESOURCE_KEYS, zeroResources, type Resources } from '../data/resources';
import { DIFFICULTIES } from '../data/tribes';
import { ownedTroops, unitsUpkeep } from './army';
import { oasisBonus } from './oasis';
import { relicProduction } from './realm';
import type { ConstructionTarget, GameState, Village } from './types';

/** Gross output per game hour from the resource fields, at 1× resources. */
export function grossProduction(v: Village): Resources {
  // Oases are wild land: nothing is farmed there.
  if (v.oasis) return zeroResources();
  return mapResources(v.fields, (level, k) => fieldOutput(k, level));
}

/** Population added by one more level of a target. */
export function popPerLevel(target: ConstructionTarget): number {
  return target.type === 'field' ? FIELD_POP_PER_LEVEL : BUILDINGS[target.id].popPerLevel;
}

/** Population from built levels, plus levels already paid for in the queue. */
export function population(v: Village): number {
  let pop = 0;
  for (const k of RESOURCE_KEYS) pop += v.fields[k] * FIELD_POP_PER_LEVEL;
  for (const id of BUILDING_IDS) pop += v.buildings[id] * BUILDINGS[id].popPerLevel;
  for (const q of v.queue) pop += popPerLevel(q.target);
  return pop;
}

/** Grain eaten per game hour: people plus every troop the village owns, home or away. Barbarians eat nothing. */
export function grainUpkeep(state: GameState, v: Village): number {
  if (v.owner === 'barbarian') return 0;
  return population(v) + unitsUpkeep(ownedTroops(state, v));
}

/** Rival tribes' lands yield more or less, by difficulty. */
export const productionBonus = (state: GameState, v: Village): number =>
  v.owner === 'player' || v.owner === 'barbarian' ? 1 : DIFFICULTIES[state.difficulty].production;

/**
 * What a village makes per game hour after grain upkeep, at this world's resource speed. With
 * `season` false the season is left out: the year's average, used for long-term checks such as
 * whether upkeep can grow.
 */
export function netProduction(state: GameState, v: Village, season = true): Resources {
  const bonus = productionBonus(state, v) * relicProduction(state, v.owner);
  const oases = oasisBonus(state, v);
  const s = season ? seasonOf(state.time).production : null;
  const gross = mapResources(grossProduction(v), (x, k) => Math.round(x * bonus * (1 + oases[k]) * (s ? s[k] : 1)));
  const f = factorOf(state.speed, 'produce');
  return mapResources({ ...gross, grain: gross.grain - grainUpkeep(state, v) }, (x) => x * f);
}

export function storageCaps(v: Village): Resources {
  const wh = storageCapacity(v.buildings.warehouse);
  return { timber: wh, clay: wh, ore: wh, grain: storageCapacity(v.buildings.granary) };
}

export const playerVillages = (state: GameState): Village[] =>
  state.villageOrder.map((id) => state.villages[id]).filter((v) => v.owner === 'player');
