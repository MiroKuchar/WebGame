import type { CultureId } from '../data/cultures';
import type { RegionId } from '../data/regions';
import type { WorldSpeed } from '../data/speed';
import type { Difficulty } from '../data/tribes';
import type { WorldSizeId } from '../data/worldSize';
import { create, reopen } from './core';
import type { GameState } from './types';

export interface NewGameOptions {
  ironman?: boolean;
  /** A world of AI clans only: the player's place goes to one more clan, and nobody plays. */
  observer?: boolean;
  /** Defaults to one derived from the seed. */
  gameId?: string;
  /** World speed; 25× when left out. */
  speed?: WorldSpeed;
  /** How big the land is; small when left out (quick to make, for tests and scripts). */
  size?: WorldSizeId;
  /** The part of the land to start in; anywhere when left out. */
  region?: RegionId;
}

export const newGame = (seed: number = Date.now() >>> 0, difficulty: Difficulty = 'normal', culture: CultureId = 'norse', options: NewGameOptions = {}): GameState =>
  create({ seed, difficulty, culture, ...options });

/** Brings a save up to today's rules, or returns null when it is too old (or too new). */
export const migrate = (save: GameState): GameState | null => reopen(save);
