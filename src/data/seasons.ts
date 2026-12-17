import type { ResourceKey } from './resources';

/** A season lasts one game day. */
export const SEASON_HOURS = 24;
export const SEASON_IDS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonId = (typeof SEASON_IDS)[number];

export interface SeasonDef {
  id: SeasonId;
  name: string;
  icon: string;
  /** Production multiplier per resource. */
  production: Record<ResourceKey, number>;
  /** Extra game hours on the road for anything that sets out in this season (at 1× marching). */
  travel: number;
  description: string;
}

export const SEASONS: Record<SeasonId, SeasonDef> = {
  spring: {
    id: 'spring',
    name: 'Spring',
    icon: 'spring',
    production: { timber: 1.1, clay: 1.1, ore: 1, grain: 1 },
    travel: 0,
    description: 'The thaw: wood and clay +10%.',
  },
  summer: {
    id: 'summer',
    name: 'Summer',
    icon: 'summer',
    production: { timber: 1, clay: 1, ore: 1, grain: 1 },
    travel: 0,
    description: 'Long days and dry roads. Nothing changes: the season for war.',
  },
  autumn: {
    id: 'autumn',
    name: 'Autumn',
    icon: 'autumn',
    production: { timber: 1, clay: 1, ore: 1, grain: 1.25 },
    travel: 0,
    description: 'Harvest: grain +25%. Fill the granary before winter.',
  },
  winter: {
    id: 'winter',
    name: 'Winter',
    icon: 'winter',
    production: { timber: 1, clay: 1, ore: 1, grain: 0.75 },
    travel: 1,
    description: 'Snow: grain −25%, and every army or merchant that sets out takes 1 hour longer.',
  },
};

/** The season at a game hour (the world begins on the first morning of spring). */
export const seasonOf = (time: number): SeasonDef => SEASONS[SEASON_IDS[Math.floor(Math.max(0, time) / SEASON_HOURS) % SEASON_IDS.length]];

/** Game hours until the next season begins. */
export const hoursToNextSeason = (time: number): number => SEASON_HOURS - (Math.max(0, time) % SEASON_HOURS);

/** The season after this one. */
export const nextSeason = (s: SeasonDef): SeasonDef => SEASONS[SEASON_IDS[(SEASON_IDS.indexOf(s.id) + 1) % SEASON_IDS.length]];

/** Extra travel hours (at 1× marching) for anything setting out at this game hour. */
export const seasonTravel = (time: number): number => seasonOf(time).travel;
