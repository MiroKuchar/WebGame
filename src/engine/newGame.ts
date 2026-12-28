import { loyaltyCap } from './guardians';
import { DEFAULT_SPEED, type WorldSpeed } from '../data/speed';
import { DIFFICULTIES, PERSONALITY_IDS, tribeColor, type Difficulty, type Personality } from '../data/tribes';
import { emptyUnits } from '../data/units';
import type { RegionId } from '../data/regions';
import { clansIn, WORLD_SIZES, type WorldSizeId } from '../data/worldSize';
import { generateOases } from './oasis';
import { createRng, type Rng } from './rng';
import { newWarlord } from './warlord';
import { newStats } from './chronicle';
import { firstAlliances } from './aiAlliance';
import { SAVE_VERSION, type GameState, type Tribe, type TribeId, type Village } from './types';
import { reveal, tileIndex, VILLAGE_SIGHT } from './world';
import { generateBarbarians, generateShrines, generateWorld, makeVillage, placeHome, placeName, placeRivals, rollTraits } from './worldgen';
import { CULTURE_IDS, CULTURES, type CultureId } from '../data/cultures';
import { distance } from './world';

export const STARTING_RESOURCES = { timber: 400, clay: 400, ore: 400, grain: 400 };

/** Pick n distinct items. */
function pickDistinct<T>(rng: Rng, items: readonly T[], n: number): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
  return out;
}

/** n picks that use every item once before any repeats, in random order. */
function cycleDistinct<T>(rng: Rng, items: readonly T[], n: number): T[] {
  const out: T[] = [];
  while (out.length < n) out.push(...pickDistinct(rng, items, Math.min(items.length, n - out.length)));
  return out;
}

/** Every tribe gets a different nature while there are natures left. */
const personalities = (rng: Rng, n: number): Personality[] => cycleDistinct(rng, PERSONALITY_IDS, n);

/** A rival capital: a few years ahead of the player, with a small army. */
export function rivalCapital(rng: Rng, id: string, name: string, owner: TribeId | 'player', at: { x: number; y: number }, difficulty: Difficulty): Village {
  const v = makeVillage({
    id,
    name,
    owner,
    x: at.x,
    y: at.y,
    fieldLevel: DIFFICULTIES[difficulty].startFields * 2,
    buildings: { hall: 3, warehouse: 3, granary: 3, barracks: 2, wall: 1 },
    resources: 500,
  });
  // The farm a step ahead, so the young army does not starve the village.
  v.fields.grain += 2;
  v.troops = { ...emptyUnits(), spear: 40, sword: 20, axe: 40, scout: 10 };
  v.traits = rollTraits(rng, 2, v.troops);
  return v;
}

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

export function newGame(seed: number = Date.now() >>> 0, difficulty: Difficulty = 'normal', culture: CultureId = 'norse', opts: NewGameOptions = {}): GameState {
  const rng = createRng(seed);
  const size = WORLD_SIZES[opts.size ?? 'small'];
  const world = generateWorld(rng, size.tiles, size.heart);
  const { x: hx, y: hy } = placeHome(rng, world, opts.region ?? 'any');
  // The home tile is always open plains.
  const i = tileIndex(world, hx, hy);
  world.terrain = world.terrain.slice(0, i) + 'p' + world.terrain.slice(i + 1);

  const usedNames = new Set<string>();
  const home = makeVillage({
    id: 'v1',
    name: placeName(rng, culture, usedNames),
    owner: 'player',
    x: hx,
    y: hy,
    fieldLevel: 0,
    buildings: { hall: 1 },
    resources: 0,
  });
  home.resources = { ...STARTING_RESOURCES };

  const spots = placeRivals(rng, world, home, clansIn(size.id, difficulty));
  // Rivals each get a different culture (the player's own may come up too).
  const cultures = cycleDistinct(rng, CULTURE_IDS, spots.length);
  const natures = personalities(rng, spots.length);
  const tribes: Tribe[] = [];
  const capitals: Village[] = [];
  spots.forEach((at, k) => {
    const id: TribeId = `t${k + 1}`;
    const c = CULTURES[cultures[k]];
    const capital = placeName(rng, c.id, usedNames);
    tribes.push({
      id,
      name: `${c.name} of ${capital}`,
      chieftain: rng.pick(c.people),
      color: tribeColor(k),
      personality: natures[k],
      culture: c.id,
      attitude: {},
    });
    capitals.push(rivalCapital(rng, `c${k + 1}`, capital, id, at, difficulty));
  });

  // Barbarian villages take the names of the nearest people.
  const peoples = [{ at: home, culture }, ...spots.map((at, k) => ({ at, culture: cultures[k] }))];
  const nameAt = (x: number, y: number) =>
    placeName(rng, peoples.reduce((best, p) => (distance(p.at, { x, y }) < distance(best.at, { x, y }) ? p : best)).culture, usedNames);
  const shrines = generateShrines(rng, world);
  const barbarians = generateBarbarians(rng, world, home, spots, nameAt, size.camps, shrines);
  const placed = [home, ...capitals, ...barbarians, ...shrines];
  const oases = generateOases(rng, { world, villages: Object.fromEntries(placed.map((v) => [v.id, v])) }, home, size.oases);
  reveal(world, hx, hy, VILLAGE_SIGHT);
  const all = [...placed, ...oases];
  const warlord = newWarlord(rng, home.id, culture);

  if (opts.observer) {
    // One more clan takes the player's place: the same start as every other capital.
    const id: TribeId = 't0';
    const nature = personalities(rng, 1)[0];
    tribes.unshift({
      id,
      name: `${CULTURES[culture].name} of ${home.name}`,
      chieftain: rng.pick(CULTURES[culture].people),
      color: '#e8833a',
      personality: nature,
      culture,
      attitude: {},
    });
    const capital = rivalCapital(rng, home.id, home.name, id, home, difficulty);
    const at = all.findIndex((v) => v.id === home.id);
    all[at] = capital;
  }

  const state: GameState = {
    version: SAVE_VERSION,
    gameId: opts.gameId ?? `g${seed.toString(36)}`,
    ironman: !!opts.ironman && !opts.observer,
    observer: opts.observer || undefined,
    seed,
    rngState: rng.state,
    time: 0,
    speed: { ...(opts.speed ?? DEFAULT_SPEED) },
    nextId: 1,
    world,
    villages: Object.fromEntries(all.map((v) => [v.id, v])),
    villageOrder: all.map((v) => v.id),
    movements: [],
    reports: [],
    intel: {},
    log: [opts.observer ? { at: 0, kind: 'info', text: `${tribes.length} clans wake in a wide land.` } : { at: 0, kind: 'info', villageId: home.id, text: `Your tribe settles at ${home.name}.` }],
    difficulty,
    tribes: Object.fromEntries(tribes.map((t) => [t.id, t])),
    tribeOrder: tribes.map((t) => t.id),
    pacts: [],
    alliances: {},
    warlord,
    culture,
    quests: { current: 0, hidden: !!opts.observer },
    research: {},
    stats: newStats(),
  };
  firstAlliances(state, state.log);
  for (const v of Object.values(state.villages)) v.loyalty = loyaltyCap(state, v);
  return state;
}
