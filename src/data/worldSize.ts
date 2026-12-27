import { DIFFICULTIES, type Difficulty } from './tribes';

/** How big a land a new game gets. Clans, camps, oases and shrines grow with it. */
export const WORLD_SIZE_IDS = ['small', 'medium', 'large', 'huge'] as const;
export type WorldSizeId = (typeof WORLD_SIZE_IDS)[number];

export interface WorldSizeDef {
  id: WorldSizeId;
  name: string;
  /** Tiles along each side. */
  tiles: number;
  description: string;
  /** Multiplies the difficulty's number of clans. */
  clans: number;
  camps: number;
  oases: number;
}

export const WORLD_SIZES: Record<WorldSizeId, WorldSizeDef> = {
  small: { id: 'small', name: 'Small', tiles: 100, description: 'One crowded valley.', clans: 1, camps: 120, oases: 70 },
  medium: { id: 'medium', name: 'Medium', tiles: 200, description: 'Four times the small land.', clans: 2.5, camps: 440, oases: 240 },
  large: { id: 'large', name: 'Large', tiles: 300, description: 'Nine times the small land.', clans: 4.5, camps: 900, oases: 500 },
  huge: { id: 'huge', name: 'Huge', tiles: 400, description: 'Sixteen times the small land. The longest wars.', clans: 7, camps: 1500, oases: 800 },
};

/** What a new game starts with. */
export const DEFAULT_WORLD_SIZE: WorldSizeId = 'large';

export const clansIn = (size: WorldSizeId, difficulty: Difficulty): number => Math.round(DIFFICULTIES[difficulty].rivals * WORLD_SIZES[size].clans);
