import { seasonOf } from '../data/seasons';
import { factorOf } from '../data/speed';
import { BUILDINGS, BUILDING_IDS, storageCapacity } from '../data/buildings';
import { fieldOutput, FIELD_POP_PER_LEVEL } from '../data/fields';
import { RESOURCE_KEYS, zeroResources, type Resources } from '../data/resources';
import { DIFFICULTIES } from '../data/tribes';
import { troopUpkeep } from './army';
import { villagesOf } from './lookup';
import { oasisBonus } from './oasis';
import { relicProduction } from './realm';
import type { ConstructionTarget, GameState, Village } from './types';

/** Gross output per game hour from the resource fields, at 1× resources. */
export function grossProduction(v: Village): Resources {
  // Oases are wild land: nothing is farmed there.
  if (v.oasis) return zeroResources();
  const f = v.fields;
  return { timber: fieldOutput('timber', f.timber), clay: fieldOutput('clay', f.clay), ore: fieldOutput('ore', f.ore), grain: fieldOutput('grain', f.grain) };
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
  return population(v) + troopUpkeep(state, v);
}

/** Rival tribes' lands yield more or less, by difficulty. */
export const productionBonus = (state: GameState, v: Village): number =>
  v.owner === 'player' || v.owner === 'barbarian' ? 1 : DIFFICULTIES[state.difficulty].production;

/**
 * What a village makes per game hour after grain upkeep, at this world's resource speed. With
 * `season` false the season is left out: the year's average, used for long-term checks such as
 * whether upkeep can grow. `at` is the moment whose season counts.
 */
export function netProduction(state: GameState, v: Village, season = true, at = state.time): Resources {
  const bonus = productionBonus(state, v) * relicProduction(state, v.owner);
  const oases = oasisBonus(state, v);
  const s = season ? seasonOf(at).production : null;
  const out = grossProduction(v);
  const f = factorOf(state.speed, 'produce');
  for (const k of RESOURCE_KEYS) out[k] = Math.round(out[k] * bonus * (1 + oases[k]) * (s ? s[k] : 1)) * f;
  out.grain -= grainUpkeep(state, v) * f;
  return out;
}

/**
 * Grain left over each game hour in an average season, at 1× resources: the scale people and troops
 * eat on, so it says how many more can be fed whatever the world's resource speed.
 */
export const spareGrain = (state: GameState, v: Village): number => netProduction(state, v, false).grain / factorOf(state.speed, 'produce');

export function storageCaps(v: Village): Resources {
  const wh = storageCapacity(v.buildings.warehouse);
  return { timber: wh, clay: wh, ore: wh, grain: storageCapacity(v.buildings.granary) };
}

/**
 * Puts goods into a village's stores, up to what they hold. Stock already above that (Catapults may have
 * wrecked the Warehouse) is left alone. Returns what went in. Mutates the village.
 */
export function store(v: Village, goods: Resources): Resources {
  const caps = storageCaps(v);
  const added = zeroResources();
  for (const k of RESOURCE_KEYS) {
    if (v.resources[k] >= caps[k]) continue;
    // Whole goods only: the last one may be cut to fit.
    added[k] = Math.min(Math.ceil(caps[k] - v.resources[k]), goods[k]);
    v.resources[k] = Math.min(caps[k], v.resources[k] + added[k]);
  }
  return added;
}

export const playerVillages = (state: GameState): readonly Village[] => villagesOf(state, 'player');
