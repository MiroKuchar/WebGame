import { seasonTravel } from '../data/seasons';
import { factorOf } from '../data/speed';
import type { GameState, Terrain, Village, World } from './types';

const TERRAIN_CODES: Record<string, Terrain> = { p: 'plains', f: 'forest', h: 'hills', l: 'lake', m: 'mountain' };
export const TERRAIN_CHAR: Record<Terrain, string> = { plains: 'p', forest: 'f', hills: 'h', lake: 'l', mountain: 'm' };

export const tileIndex = (w: World, x: number, y: number): number => y * w.width + x;
export const inBounds = (w: World, x: number, y: number): boolean => x >= 0 && y >= 0 && x < w.width && y < w.height;
export const terrainAt = (w: World, x: number, y: number): Terrain => TERRAIN_CODES[w.terrain[tileIndex(w, x, y)]];
export const isExplored = (w: World, x: number, y: number): boolean => w.explored[tileIndex(w, x, y)] === '1';

export const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number =>
  Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y));

/** Game hours to cover a distance at a speed (tiles per game hour), at 1× marching. */
export const travelHours = (dist: number, speed: number): number => dist / speed;

/** No march is shorter than this (game hours at 1× marching): three minutes to muster and set out. */
export const MIN_MARCH_HOURS = 0.05;

/**
 * How long a march that sets out now takes, in game hours: the road, any extra hours (battle plans,
 * talents), winter, all at this world's marching speed.
 */
export const marchHours = (state: GameState, dist: number, speed: number, extra = 0, at = state.time): number =>
  Math.max(MIN_MARCH_HOURS, travelHours(dist, speed) + extra + seasonTravel(at)) / factorOf(state.speed, 'march');

/** Base sight radius around each player village. */
export const VILLAGE_SIGHT = 7;
/** Sight radius around a village an army has reached. */
export const ARMY_SIGHT = 3;

/** Marks tiles within a radius as explored. Mutates the world. */
export function reveal(w: World, cx: number, cy: number, radius: number): void {
  const chars = w.explored.split('');
  for (let y = Math.max(0, Math.floor(cy - radius)); y <= Math.min(w.height - 1, Math.ceil(cy + radius)); y++) {
    for (let x = Math.max(0, Math.floor(cx - radius)); x <= Math.min(w.width - 1, Math.ceil(cx + radius)); x++) {
      if (Math.hypot(x - cx, y - cy) <= radius) chars[tileIndex(w, x, y)] = '1';
    }
  }
  w.explored = chars.join('');
}

export function villageAt(state: GameState, x: number, y: number): Village | undefined {
  return state.villageOrder.map((id) => state.villages[id]).find((v) => v.x === x && v.y === y);
}
