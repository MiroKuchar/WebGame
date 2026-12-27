import type { BuildingId } from './buildings';
import type { UnitId } from './units';

export const PERSONALITY_IDS = ['aggressor', 'builder', 'opportunist'] as const;
export type Personality = (typeof PERSONALITY_IDS)[number];

export const DIFFICULTY_IDS = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTY_IDS)[number];

export interface PersonalityDef {
  id: Personality;
  name: string;
  icon: string;
  description: string;
  /** Share of the income spent on troops (half as much again once the opening is over). */
  troopShare: number;
  /** Win chance (from its own forecast) the tribe wants before it attacks. */
  minWin: number;
  /** Largest expected share of the strike force it accepts to lose. */
  maxLoss: number;
  /** Attack ÷ defense it wants, going by its Scouts, before it strikes a clan. */
  strikeOdds: number;
  /** Offensive villages for every defensive one. */
  offensePerDefense: number;
  /** Starting attitude towards everyone, and where attitude drifts back to. */
  baseAttitude: number;
  /** Attacks tribes it feels worse than this about. */
  hostility: number;
  /** Desired building level per average field level (slope), plus an offset. */
  build: Partial<Record<BuildingId, [slope: number, offset: number]>>;
  /** Wants Envoys and new villages. */
  expands: boolean;
  /** Attitude gained per 100 resources of tribute. */
  tributeValue: number;
  /** Attitude needed before it signs a pact with the player. */
  pactThreshold: number;
}

export const PERSONALITIES: Record<Personality, PersonalityDef> = {
  aggressor: {
    id: 'aggressor',
    name: 'Warlike',
    icon: 'fire',
    description: 'Builds a big army early and attacks anyone weaker. Hard to bribe.',
    troopShare: 0.5,
    minWin: 0.6,
    maxLoss: 0.4,
    strikeOdds: 1.6,
    offensePerDefense: 3,
    baseAttitude: -25,
    hostility: 10,
    build: { hall: [0.8, 1], barracks: [0.9, 1], stable: [0.6, -1], workshop: [0.4, -1], wall: [0.4, 0], watchtower: [0.2, 0], market: [0.3, 0], lodge: [0.2, 0], smithy: [0.45, -1], cellar: [0.2, 0] },
    expands: true,
    tributeValue: 0.6,
    pactThreshold: 40,
  },
  builder: {
    id: 'builder',
    name: 'Settled',
    icon: 'hall',
    description: 'Grows its villages and walls. Fights back hard, rarely starts a war.',
    troopShare: 0.22,
    minWin: 0.85,
    maxLoss: 0.2,
    strikeOdds: 2.5,
    offensePerDefense: 1,
    baseAttitude: 25,
    hostility: -40,
    build: { hall: [1, 1], barracks: [0.5, 0], stable: [0.3, -1], wall: [0.8, 0], watchtower: [0.4, 0], market: [0.4, 0], lodge: [0.4, -1], smithy: [0.35, -1], cellar: [0.5, 0] },
    expands: true,
    tributeValue: 1,
    pactThreshold: 10,
  },
  opportunist: {
    id: 'opportunist',
    name: 'Cunning',
    icon: 'fox',
    description: 'Raids whoever is weak or busy elsewhere. Can be bought.',
    troopShare: 0.35,
    minWin: 0.7,
    maxLoss: 0.3,
    strikeOdds: 2,
    offensePerDefense: 2,
    baseAttitude: 0,
    hostility: -5,
    build: { hall: [0.9, 1], barracks: [0.7, 0], stable: [0.5, -1], workshop: [0.25, -1], wall: [0.5, 0], watchtower: [0.3, 0], market: [0.4, 0], lodge: [0.3, 0], smithy: [0.4, -1], cellar: [0.35, 0] },
    expands: true,
    tributeValue: 1.5,
    pactThreshold: 20,
  },
};

/**
 * What each kind of village trains, by upkeep share. The offensive village is the classic full attack army
 * (about two Axemen to one rider, some Rams); the defensive one mixes spears, swords and archers 1:2:2.
 */
export const ROLE_MIX: Record<'offense' | 'defense' | 'hybrid', Partial<Record<UnitId, number>>> = {
  offense: { axe: 58, lightCav: 30, mountedArcher: 3, ram: 5, scout: 4 },
  defense: { spear: 19, sword: 38, archer: 38, scout: 5 },
  hybrid: { axe: 34, lightCav: 20, ram: 2, spear: 16, sword: 12, archer: 12, scout: 4 },
};

export interface DifficultyDef {
  id: Difficulty;
  name: string;
  description: string;
  rivals: number;
  /** Production multiplier of rival tribes. */
  production: number;
  /** Rivals leave the player alone until today. */
  peaceHours: number;
  /** Field level of rival capitals at the start. */
  startFields: number;
  /** From today, rival tribes mass their armies to take relic shrines. */
  relicStart: number;
  /** Share of an attack army a clan commits against the player. */
  commit: number;
  /** Most villages that join one strike. */
  coordinate: number;
  /** Raiding parties a clan village keeps out farming camps. */
  farmGroups: number;
  /** Most villages that send help to a threatened one. */
  support: number;
}

export const DIFFICULTIES: Record<Difficulty, DifficultyDef> = {
  easy: {
    id: 'easy',
    name: 'Easy',
    description: 'Clans grow slowly and leave you alone for the first 40 hours.',
    rivals: 20,
    production: 0.9,
    peaceHours: 40,
    startFields: 1,
    relicStart: 140,
    commit: 0.6,
    coordinate: 2,
    farmGroups: 4,
    support: 2,
  },
  normal: {
    id: 'normal',
    name: 'Normal',
    description: 'A fair fight. Peace for the first 30 hours.',
    rivals: 22,
    production: 1.1,
    peaceHours: 30,
    startFields: 2,
    relicStart: 90,
    commit: 1,
    coordinate: 3,
    farmGroups: 6,
    support: 3,
  },
  hard: {
    id: 'hard',
    name: 'Hard',
    description: 'More clans, with richer lands. Peace for the first 20 hours.',
    rivals: 24,
    production: 1.35,
    peaceHours: 20,
    startFields: 2,
    relicStart: 60,
    commit: 1,
    coordinate: 8,
    farmGroups: 8,
    support: 4,
  },
};

/** 24 clan colours, evenly spread in hue in three lightness bands, so neighbours on the map stay apart. */
export const TRIBE_COLORS: string[] = Array.from({ length: 24 }, (_, i) => {
  const hue = Math.round((i * 360 * 7) / 24) % 360;
  const light = [46, 58, 38][i % 3];
  return `hsl(${hue} ${i % 2 ? 62 : 72}% ${light}%)`;
});
/** The colour of the k-th clan: the 24 first, then hues between them, a little paler. */
export const tribeColor = (k: number): string => TRIBE_COLORS[k] ?? `hsl(${Math.round(k * 137.5) % 360} ${40 + (k % 3) * 14}% ${36 + (k % 4) * 8}%)`;
export const PLAYER_COLOR = '#e0893a';

/** How long a pact lasts. */
export const PACT_HOURS = 30;
/** Game hours between two pact offers to the same tribe. */
export const PACT_COOLDOWN = 5;
/** Attitude lost by a tribe when it is attacked. */
export const GRIEVANCE = { raid: 12, assault: 20, capture: 40 } as const;
/** Attitude lost when the player breaks a pact: the betrayed tribe, and everyone else. */
export const BETRAYAL = { victim: 50, others: 15 } as const;

export function attitudeLabel(a: number): string {
  if (a >= 50) return 'Friendly';
  if (a >= 15) return 'Warm';
  if (a > -15) return 'Neutral';
  if (a > -50) return 'Wary';
  return 'Hostile';
}
