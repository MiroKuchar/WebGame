import type { Resources } from './resources';

export const BUILDING_IDS = ['hall', 'warehouse', 'granary', 'cellar', 'market', 'barracks', 'stable', 'workshop', 'smithy', 'lodge', 'wall', 'watchtower'] as const;
export type BuildingId = (typeof BUILDING_IDS)[number];

export interface BuildingDef {
  id: BuildingId;
  name: string;
  description: string;
  maxLevel: number;
  baseCost: Resources;
  costGrowth: number;
  baseHours: number;
  hourGrowth: number;
  popPerLevel: number;
  /** Other buildings needed (minimum levels) before the first level can be built. */
  requires?: Partial<Record<BuildingId, number>>;
  /** The building can be built now, but its gameplay effect arrives in a later milestone. */
  effectPending?: string;
}

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  hall: {
    id: 'hall',
    name: 'Main Building',
    description: 'Seat of the chieftain. Each level speeds up all construction.',
    maxLevel: 20,
    baseCost: { timber: 70, clay: 40, ore: 60, grain: 20 },
    costGrowth: 1.28,
    baseHours: 2,
    hourGrowth: 1.18,
    popPerLevel: 2,
  },
  warehouse: {
    id: 'warehouse',
    name: 'Warehouse',
    description: 'Raises the storage limit for wood, clay and iron.',
    maxLevel: 20,
    baseCost: { timber: 130, clay: 160, ore: 90, grain: 40 },
    costGrowth: 1.28,
    baseHours: 1,
    hourGrowth: 1.18,
    popPerLevel: 1,
  },
  granary: {
    id: 'granary',
    name: 'Granary',
    description: 'Raises the storage limit for grain.',
    maxLevel: 20,
    baseCost: { timber: 80, clay: 100, ore: 70, grain: 20 },
    costGrowth: 1.28,
    baseHours: 1,
    hourGrowth: 1.18,
    popPerLevel: 1,
  },
  cellar: {
    id: 'cellar',
    name: 'Hiding Place',
    description: 'A hidden store under the village. Raiders cannot find what is kept here.',
    maxLevel: 10,
    baseCost: { timber: 50, clay: 60, ore: 40, grain: 20 },
    costGrowth: 1.3,
    baseHours: 1,
    hourGrowth: 1.15,
    popPerLevel: 0,
  },
  market: {
    id: 'market',
    name: 'Marketplace',
    description: 'Merchants carry resources between your villages, and traders swap one resource for another.',
    maxLevel: 20,
    baseCost: { timber: 80, clay: 70, ore: 120, grain: 70 },
    costGrowth: 1.28,
    baseHours: 2,
    hourGrowth: 1.18,
    popPerLevel: 1,
    requires: { hall: 3, warehouse: 1, granary: 1 },
  },
  lodge: {
    id: 'lodge',
    name: 'Academy',
    description: 'Trains Nobles. Higher levels give more expansion slots: how many villages your tribe can hold.',
    maxLevel: 20,
    baseCost: { timber: 800, clay: 900, ore: 800, grain: 600 },
    costGrowth: 1.3,
    baseHours: 4,
    hourGrowth: 1.2,
    popPerLevel: 3,
    requires: { hall: 5, barracks: 3 },
  },
  barracks: {
    id: 'barracks',
    name: 'Barracks',
    description: 'Trains infantry. Higher levels train faster.',
    maxLevel: 20,
    baseCost: { timber: 210, clay: 140, ore: 260, grain: 120 },
    costGrowth: 1.28,
    baseHours: 2,
    hourGrowth: 1.2,
    popPerLevel: 2,
    requires: { hall: 3 },
  },
  stable: {
    id: 'stable',
    name: 'Stable',
    description: 'Trains cavalry. Higher levels train faster.',
    maxLevel: 20,
    baseCost: { timber: 260, clay: 140, ore: 220, grain: 100 },
    costGrowth: 1.28,
    baseHours: 3,
    hourGrowth: 1.2,
    popPerLevel: 2,
    requires: { hall: 5, barracks: 3 },
  },
  workshop: {
    id: 'workshop',
    name: 'Workshop',
    description: 'Builds rams and catapults. Higher levels build faster.',
    maxLevel: 20,
    baseCost: { timber: 300, clay: 240, ore: 240, grain: 100 },
    costGrowth: 1.28,
    baseHours: 3,
    hourGrowth: 1.2,
    popPerLevel: 2,
    requires: { hall: 5, barracks: 3 },
  },
  smithy: {
    id: 'smithy',
    name: 'Smithy',
    description: 'Researches better weapons and armour: each level of research makes one kind of soldier stronger in every village of your tribe.',
    maxLevel: 10,
    baseCost: { timber: 220, clay: 180, ore: 260, grain: 90 },
    costGrowth: 1.3,
    baseHours: 3,
    hourGrowth: 1.2,
    popPerLevel: 2,
    requires: { hall: 5, barracks: 3 },
  },
  wall: {
    id: 'wall',
    name: 'Wall',
    description: 'Adds a defense bonus to every troop defending the village.',
    maxLevel: 20,
    baseCost: { timber: 120, clay: 200, ore: 80, grain: 50 },
    costGrowth: 1.28,
    baseHours: 2,
    hourGrowth: 1.18,
    popPerLevel: 1,
    requires: { hall: 1 },
  },
  watchtower: {
    id: 'watchtower',
    name: 'Watchtower',
    description: 'Spots incoming armies earlier. Each level adds warning time.',
    maxLevel: 10,
    baseCost: { timber: 150, clay: 90, ore: 110, grain: 40 },
    costGrowth: 1.35,
    baseHours: 2,
    hourGrowth: 1.2,
    popPerLevel: 1,
    requires: { hall: 2, wall: 1 },
  },
};

/** Storage cap of a warehouse / granary at a given level. */
export const storageCapacity = (level: number): number => (storageSizes[level] ??= Math.round((600 * Math.pow(1.3, level)) / 10) * 10);
const storageSizes: number[] = [];

/** Construction time multiplier given the Main Building level. */
export const hallSpeedFactor = (hallLevel: number): number => Math.pow(0.95, hallLevel);

/** Defense multiplier given the Wall level. */
export const wallBonus = (wallLevel: number): number => Math.pow(1.035, wallLevel);

/** Game hours of warning before an incoming army arrives, given the Watchtower level. */
export const watchtowerWarning = (level: number): number => (level <= 0 ? 0 : 1 + Math.floor(level / 3));

/** Expansion slots an Academy gives: at levels 1, 5, 10, 15 and 20. */
export const expansionSlots = (lodgeLevel: number): number => [1, 5, 10, 15, 20].filter((l) => lodgeLevel >= l).length;

/** Each Marketplace level hires one merchant. */
export const merchantsFor = (marketLevel: number): number => marketLevel;
export const MERCHANT_CAPACITY = 500;
/** Merchants travel this many tiles per game hour. */
export const MERCHANT_SPEED = 8;
/** Traders give this much of the target resource for each unit you hand over. */
export const EXCHANGE_RATE = 0.75;
/** Traders swap at most this much per Marketplace level each game hour. */
export const EXCHANGE_PER_LEVEL = 500;

/** Of each resource, how much the Hiding Place keeps from raiders. */
export const cellarCapacity = (level: number): number => (level <= 0 ? 0 : Math.round((150 * Math.pow(1.35, level - 1)) / 10) * 10);
