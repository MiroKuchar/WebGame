import type { ResourceKey } from './resources';

export const SEASON_DAYS = 30;
export const SEASON_IDS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonId = (typeof SEASON_IDS)[number];

export interface SeasonDef {
  id: SeasonId;
  name: string;
  icon: string;
  /** Production multiplier per resource. */
  production: Record<ResourceKey, number>;
  /** Extra days on the road for anything that sets out in this season. */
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
    description: 'Snow: grain −25%, and every army or merchant that sets out takes 1 day longer.',
  },
};

/** The season of a day (day 1 is the first day of spring). */
export const seasonOf = (turn: number): SeasonDef => SEASONS[SEASON_IDS[Math.floor((Math.max(1, turn) - 1) / SEASON_DAYS) % SEASON_IDS.length]];

/** Days until the next season begins (1 on the season's last day). */
export const daysToNextSeason = (turn: number): number => SEASON_DAYS - ((Math.max(1, turn) - 1) % SEASON_DAYS);

/** The season after this one. */
export const nextSeason = (s: SeasonDef): SeasonDef => SEASONS[SEASON_IDS[(SEASON_IDS.indexOf(s.id) + 1) % SEASON_IDS.length]];

/** Extra travel days for anything setting out on this day. */
export const seasonTravel = (turn: number): number => seasonOf(turn).travel;
