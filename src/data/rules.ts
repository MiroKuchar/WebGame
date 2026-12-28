import { emptyUnits, type UnitCounts } from './units';

/**
 * The rules' own numbers: what a battle, a capture, a camp or a clan goes by. The engine (engine/src, in Rust)
 * gets them from here through scripts/gen-engine-data.ts, and the wiki quotes them. After a change:
 * `npm run engine`.
 */

// ---------- time and records ----------
/** The version of the saves. */
export const SAVE_VERSION = 13;
/** The oldest save that still opens. */
export const OLDEST_SAVE = 10;
export const HOURS_PER_DAY = 24;
/** Log lines kept. */
export const MAX_LOG = 200;
/** Reports kept in a played world. */
export const MAX_REPORTS = 300;
/** Reports kept in an observed world, and how many of them may be farming or scouting. */
export const OBSERVER_MAX_REPORTS = 600;
export const OBSERVER_MAX_MINOR = 150;
/** Game hours between points in the histories, and the points kept. */
export const STAT_EVERY = 5;
export const MAX_HISTORY = 400;

// ---------- villages ----------
export const STARTING_RESOURCES = { timber: 400, clay: 400, ore: 400, grain: 400 };
/** Builds in a village's queue. */
export const MAX_QUEUE = 4;
/** Levels up to this one go faster than the long-run curve; from here on they follow it. */
export const EARLY_LEVELS = 10;
/** The first level takes this share of the long-run curve: minutes, not hours. */
export const FIRST_LEVEL_SHARE = 1 / 12;
/** Batches in a training yard's queue. */
export const MAX_TRAIN_QUEUE = 5;
/** Share of the troops at home that deserts each hour when grain runs out. */
export const MAX_DESERTION = 0.1;

// ---------- battle ----------
/** Every village defends itself a little, even without troops. */
export const BASE_VILLAGE_DEFENSE = 50;
/** The winner loses at least (loser ÷ winner) to this power of its army; rounds share out losses by it too. */
export const CASUALTY_EXPONENT = 1.5;
export const MAX_LUCK = 0.1;
/** Each round's strength varies by this much. */
export const ROUND_NOISE = 0.05;
/** Battles played for a forecast on screen. */
export const DEFAULT_SAMPLES = 200;
/** Battles played for each plan the advisor weighs. */
export const ADVISOR_SAMPLES = 80;

// ---------- scouting ----------
/** Scouts that must get through to see more: troops and wall; stores and one trait; every trait and building. */
export const SCOUT_TIER_SURVIVORS = { 1: 5, 2: 15, 3: 30 } as const;
/** Scouts at home fight scouts from outside this much harder. */
export const DEFENDING_SCOUT_STRENGTH = 1.5;

// ---------- loyalty ----------
/** Loyalty that comes back each game hour. */
export const LOYALTY_REGEN = 3;
export const LOYALTY_AFTER_CAPTURE = 25;
/** Game hours after a Noble's visit in which loyalty does not recover. */
export const UNREST_HOURS = 10;
/** Loyalty one Noble takes, at least and at most. */
export const ENVOY_HIT_MIN = 20;
export const ENVOY_HIT_MAX = 35;

// ---------- barbarians and beasts ----------
/** Barbarian war parties set out from this game hour on. */
export const WAR_PARTY_START_HOUR = 15;
/** Garrison and development of barbarian villages by tier (1 = weak, near home). Field levels are per resource. */
export const BARBARIAN_TIERS: Record<number, { garrison: UnitCounts; fields: number; storage: number; wall: number }> = {
  1: { garrison: { ...emptyUnits(), spear: 15, axe: 5 }, fields: 2, storage: 1, wall: 0 },
  2: { garrison: { ...emptyUnits(), spear: 60, sword: 30, axe: 30, archer: 30, scout: 10 }, fields: 4, storage: 3, wall: 1 },
  3: { garrison: { ...emptyUnits(), spear: 200, sword: 100, axe: 100, archer: 150, lightCav: 25, scout: 25 }, fields: 8, storage: 5, wall: 3 },
  4: { garrison: { ...emptyUnits(), spear: 550, sword: 300, axe: 300, archer: 450, lightCav: 150, scout: 60 }, fields: 12, storage: 7, wall: 6 },
};
/** A village can hold oases this far away. */
export const OASIS_RANGE = 7;
/** Beasts stay away from a cleared oasis this long before they start coming back. */
export const OASIS_QUIET_HOURS = 5;
/** Share of an oasis's normal beasts that come back each game hour. */
export const BEAST_REGEN = 0.1;
/** Beasts per tier (each oasis varies ±30%). */
export const OASIS_TIERS: Record<number, Partial<UnitCounts>> = {
  1: { wolf: 30 },
  2: { wolf: 60, boar: 25 },
  3: { wolf: 50, boar: 80, bear: 20 },
  4: { boar: 125, bear: 70 },
};
/** Rival capitals stand at least this far from the player's. */
export const RIVAL_MIN_HOME_DISTANCE = 11;

// ---------- clans ----------
/** Clans join against the leader from this game hour on, and look at it this often. */
export const COALITION_START = 20;
export const COALITION_INTERVAL = 10;
/** Farming parties go only where they are this many times stronger. */
export const FARM_ODDS = 3;
/** Share of an offensive village's army that may be out farming. */
export const FARM_SHARE = 0.35;
/** Armies with Nobles that follow one clearing army. */
export const MAX_NOBLE_WAVES = 4;
/** Armies that join at most to take a shrine. */
export const RELIC_ARMIES = 8;
/** A clan strikes only on what its scouts saw at most this many game hours ago. */
export const SIGHTING_FRESH = 12;
/** Game hours between a village's drafts of troops. */
export const DRAFT_EVERY = 3;
