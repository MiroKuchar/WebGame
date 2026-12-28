import { SAFE_HOURS, START_MARGIN } from '../data/worldSize';
import { cultureOf } from './realm';
import { hasRelicLand, middleOf } from './guardians';
import { landChanged } from './lookup';
import { rivalCapital } from './newGame';
import type { Rng } from './rng';
import type { GameState, Owner, Village } from './types';
import { distance, reveal, VILLAGE_SIGHT } from './world';
import { passable, placeName } from './worldgen';

/** How far a new village keeps from settled ones, and from anything else. It settles for less when the land is full. */
const ROOM = [12, 9, 7, 5, 4];
const TRIES = 400;

/** A free place for a clan that starts again: open land, far from the relic land and from neighbours. */
export function freePlace(state: GameState, rng: Rng): { x: number; y: number } | null {
  const { world } = state;
  const all = state.villageOrder.map((id) => state.villages[id]);
  const middle = middleOf(state);
  const keepOut = hasRelicLand(state) ? world.heart! + START_MARGIN : 0;
  for (const room of ROOM) {
    for (let i = 0; i < TRIES; i++) {
      const at = { x: rng.int(3, world.width - 4), y: rng.int(3, world.height - 4) };
      if (!passable(world, at.x, at.y) || distance(at, middle) < keepOut) continue;
      if (all.every((v) => distance(v, at) >= (v.owner === 'barbarian' ? 2.5 : room))) return at;
    }
  }
  return null;
}

/** Later starts are a little further along, so they are not hopelessly behind. */
const headStart = (time: number): number => Math.min(8, Math.floor(time / 60));

/**
 * An owner that lost everything starts again: a new village somewhere else, under protection for a while.
 * Returns it, or null when the land has no room. Mutates state.
 */
export function startAgain(state: GameState, owner: Exclude<Owner, 'barbarian'>, rng: Rng): Village | null {
  const at = freePlace(state, rng);
  if (!at) return null;
  const culture = cultureOf(state, owner)!.id;
  const name = placeName(rng, culture, new Set(state.villageOrder.map((id) => state.villages[id].name)));
  const v = rivalCapital(rng, `n${state.nextId++}`, name, owner, at, state.difficulty);
  const more = headStart(state.time);
  for (const k of Object.keys(v.fields) as (keyof Village['fields'])[]) v.fields[k] += more;
  v.buildings.hall += Math.floor(more / 2);
  v.buildings.warehouse += more;
  v.buildings.granary += more;
  v.settledAt = state.time;
  if (owner === 'player') {
    v.traits = [];
    reveal(state.world, at.x, at.y, VILLAGE_SIGHT);
  }
  state.villages[v.id] = v;
  state.villageOrder.push(v.id);
  (state.safeUntil ??= {})[owner] = state.time + SAFE_HOURS;
  landChanged(state);
  return v;
}

/** Nobody may attack this owner now: they have only just started again. */
export const isSafe = (state: GameState, owner: Owner): boolean => (state.safeUntil?.[owner] ?? -Infinity) > state.time;
