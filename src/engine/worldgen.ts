import { BUILDING_IDS, storageCapacity, type BuildingId } from '../data/buildings';
import { uniformFields } from '../data/fields';
import { CULTURES, type CultureId } from '../data/cultures';
import { STRENGTHS, WEAKNESSES, type TraitId } from '../data/traits';
import { emptyUnits, UNIT_IDS, type UnitCounts } from '../data/units';
import { RELIC_IDS, RELICS, SHRINE_GARRISON, SHRINE_WALL } from '../data/relics';
import { REGIONS, type RegionId } from '../data/regions';
import { START_MARGIN } from '../data/worldSize';
import type { Rng } from './rng';
import type { Owner, Terrain, Village, World } from './types';
import { distance, TERRAIN_CHAR } from './world';

/** The first few camps are placed within this distance of home, so there is always something to raid early. */
const NEAR_COUNT = 4;
/** Weak camps placed near each rival capital, so rivals have something to raid too. */
const RIVAL_NEAR_COUNT = 2;
const NEAR_RADIUS = 6;
const MIN_SPACING = 3;

/** Smooth value noise in [0,1): random values on a coarse grid, bilinearly interpolated. */
function valueNoise(rng: Rng, size: number, cell: number): number[] {
  const n = Math.ceil(size / cell) + 2;
  const grid = Array.from({ length: n * n }, () => rng.next());
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const out: number[] = [];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = x / cell;
      const gy = y / cell;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = smooth(gx - x0);
      const ty = smooth(gy - y0);
      const v = (ix: number, iy: number) => grid[iy * n + ix];
      const top = v(x0, y0) * (1 - tx) + v(x0 + 1, y0) * tx;
      const bottom = v(x0, y0 + 1) * (1 - tx) + v(x0 + 1, y0 + 1) * tx;
      out.push(top * (1 - ty) + bottom * ty);
    }
  }
  return out;
}

function generateTerrain(rng: Rng, size: number): string {
  const height = valueNoise(rng, size, 7);
  const moisture = valueNoise(rng, size, 5);
  let s = '';
  for (let i = 0; i < size * size; i++) {
    const h = height[i];
    const m = moisture[i];
    const t: Terrain = h > 0.78 ? 'mountain' : h < 0.2 ? 'lake' : h > 0.64 ? 'hills' : m > 0.58 ? 'forest' : 'plains';
    s += TERRAIN_CHAR[t];
  }
  return s;
}

const NAME_PREFIXES = ['Upper', 'Lower', 'New', 'Old', 'Great', 'Little', 'North', 'South', 'East', 'West'];

/** A village name in the style of a culture, not yet in `used` (which it joins). */
export function placeName(rng: Rng, culture: CultureId, used: Set<string>): string {
  const c = CULTURES[culture];
  let name = '';
  for (let i = 0; i < 20 && (!name || used.has(name)); i++) name = rng.pick(c.placeStart) + rng.pick(c.placeEnd);
  // A wide land has more villages than plain names: "Upper Askdal", "New Askdal".
  for (const pre of rng.next() < 0.5 ? NAME_PREFIXES : [...NAME_PREFIXES].reverse()) if (used.has(name) && !used.has(`${pre} ${name}`)) name = `${pre} ${name}`;
  if (used.has(name)) name = `${name} ${used.size}`;
  used.add(name);
  return name;
}

/** Names barbarian villages after the people living nearest: the player or a rival tribe. */
export type Namer = (x: number, y: number) => string;

/** Garrison and development of barbarian villages by tier (1 = weak, near home). Field levels are per resource. */
export const BARBARIAN_TIERS: Record<number, { garrison: UnitCounts; fields: number; storage: number; wall: number }> = {
  1: { garrison: { ...emptyUnits(), spear: 15, axe: 5 }, fields: 2, storage: 1, wall: 0 },
  2: { garrison: { ...emptyUnits(), spear: 60, sword: 30, axe: 30, archer: 30, scout: 10 }, fields: 4, storage: 3, wall: 1 },
  3: { garrison: { ...emptyUnits(), spear: 200, sword: 100, axe: 100, archer: 150, lightCav: 25, scout: 25 }, fields: 8, storage: 5, wall: 3 },
  4: { garrison: { ...emptyUnits(), spear: 550, sword: 300, axe: 300, archer: 450, lightCav: 150, scout: 60 }, fields: 12, storage: 7, wall: 6 },
};

/** Chance that a trait slot is a weakness, by tier. Stronger camps hide more strengths. */
const WEAKNESS_CHANCE = [0, 0.85, 0.7, 0.55, 0.45];

/** 1–3 traits, at least one weakness, only traits that make sense for the garrison. */
export function rollTraits(rng: Rng, tier: number, garrison: UnitCounts): TraitId[] {
  const fits = (t: TraitId) =>
    (t !== 'exposedArchers' || garrison.archer > 0) && (t !== 'bristlingSpears' || garrison.spear > 0) && (t !== 'rottenPalisade' || tier > 1);
  const weak = WEAKNESSES.filter(fits);
  const strong = STRENGTHS.filter(fits);
  const count = tier === 1 ? 1 + (rng.next() < 0.4 ? 1 : 0) : 1 + (rng.next() < 0.6 ? 1 : 0) + (tier >= 3 && rng.next() < 0.5 ? 1 : 0);
  const out: TraitId[] = [rng.pick(weak)];
  for (let i = 1; i < count; i++) {
    const pool = (rng.next() < WEAKNESS_CHANCE[tier] ? weak : strong).filter((t) => !out.includes(t));
    if (pool.length) out.push(rng.pick(pool));
  }
  return out;
}

/** Tier of a barbarian village by its distance to the nearest clan capital: the wilds between clans are the strongest. */
export const barbarianTierFor = (dist: number): number => (dist < 7 ? 1 : dist < 11 ? 2 : dist < 15 ? 3 : 4);

/** Distance to the nearest of some points. */
export const nearest = (points: { x: number; y: number }[], at: { x: number; y: number }): number => Math.min(...points.map((p) => distance(p, at)));

export function makeVillage(opts: {
  id: string;
  name: string;
  owner: Owner;
  x: number;
  y: number;
  /** Level of each of the four fields. */
  fieldLevel: number;
  buildings: Partial<Record<BuildingId, number>>;
  resources: number;
}): Village {
  const buildings = Object.fromEntries(BUILDING_IDS.map((id) => [id, opts.buildings[id] ?? 0])) as Record<BuildingId, number>;
  const r = opts.resources;
  return {
    id: opts.id,
    name: opts.name,
    owner: opts.owner,
    x: opts.x,
    y: opts.y,
    resources: { timber: r, clay: r, ore: r, grain: r },
    fields: uniformFields(opts.fieldLevel),
    buildings,
    queue: [],
    troops: emptyUnits(),
    training: { barracks: [], stable: [], workshop: [], lodge: [] },
    trainProgress: { barracks: 0, stable: 0, workshop: 0, lodge: 0 },
    loyalty: 100,
    exchangeUsed: 0,
    settledAt: 0,
    traits: [],
    doctrine: 'hold',
  };
}

export const passable = (world: World, x: number, y: number) => {
  const t = world.terrain[y * world.width + x];
  return t !== 'l' && t !== 'm';
};

/** No rival capital starts closer than this to the player's home. */
export const RIVAL_MIN_HOME_DISTANCE = 11;

/** A place for the player's first village: open land in the part of the map they chose, never in the relic land. */
export function placeHome(rng: Rng, world: World, region: RegionId): { x: number; y: number } {
  const half = world.width / 2;
  const least = (world.heart ?? 0) + START_MARGIN;
  const wanted = REGIONS[region].angle;
  for (let attempt = 0; attempt < 20000; attempt++) {
    const x = rng.int(4, world.width - 5);
    const y = rng.int(4, world.height - 5);
    if (Math.hypot(x - half, y - half) < least) continue;
    if (wanted !== null) {
      const angle = (Math.atan2(y - half, x - half) * 180) / Math.PI;
      const off = Math.abs(((angle - wanted + 540) % 360) - 180);
      if (off > 22.5) continue;
    }
    if (attempt < 10000 && !passable(world, x, y)) continue;
    return { x, y };
  }
  return { x: 4, y: 4 };
}

/**
 * Spreads rival capitals over the whole map, apart from the player's home and from each other.
 * Spacing starts wide and is relaxed step by step until every clan has a place.
 */
export function placeRivals(rng: Rng, world: World, home: { x: number; y: number }, count: number): { x: number; y: number }[] {
  const middle = { x: Math.floor(world.width / 2), y: Math.floor(world.height / 2) };
  const out: { x: number; y: number }[] = [];
  for (let spacing = 20; out.length < count && spacing >= 6; spacing -= 2) {
    for (let attempt = 0; attempt < 4000 && out.length < count; attempt++) {
      const x = rng.int(3, world.width - 4);
      const y = rng.int(3, world.height - 4);
      if (!passable(world, x, y)) continue;
      if (distance(middle, { x, y }) < (world.heart ?? 0) + START_MARGIN) continue;
      if (distance(home, { x, y }) < Math.max(RIVAL_MIN_HOME_DISTANCE, spacing)) continue;
      if (out.some((p) => distance(p, { x, y }) < spacing)) continue;
      out.push({ x, y });
    }
  }
  return out;
}

/**
 * Places barbarian villages on passable tiles, with tiers rising with distance from home.
 * The first few go near home (and a couple near each rival), always tier I.
 */
export function generateBarbarians(rng: Rng, world: World, home: { x: number; y: number }, rivals: { x: number; y: number }[], nameAt: Namer, count: number, shrines: { x: number; y: number }[] = []): Village[] {
  const out: Village[] = [];
  const taken: { x: number; y: number }[] = [home, ...rivals, ...shrines];
  const anchors = [...Array(NEAR_COUNT).fill(home), ...rivals.flatMap((r) => Array(RIVAL_NEAR_COUNT).fill(r))] as { x: number; y: number }[];
  let anchorAttempts = 0;
  let attempts = 0;
  while (out.length < count + rivals.length * RIVAL_NEAR_COUNT && attempts++ < 8000 + 60 * count) {
    const anchor = anchors[0];
    if (anchor && anchorAttempts++ > 400) {
      // This anchor has no room left: give up on it.
      anchors.shift();
      anchorAttempts = 0;
      continue;
    }
    const x = anchor ? anchor.x + rng.int(-NEAR_RADIUS, NEAR_RADIUS) : rng.int(1, world.width - 2);
    const y = anchor ? anchor.y + rng.int(-NEAR_RADIUS, NEAR_RADIUS) : rng.int(1, world.height - 2);
    if (x < 1 || y < 1 || x > world.width - 2 || y > world.height - 2 || !passable(world, x, y)) continue;
    const d = nearest([home, ...rivals], { x, y });
    if (d < 3) continue;
    if (anchor && distance(anchor, { x, y }) > NEAR_RADIUS) continue;
    if (taken.some((p) => distance(p, { x, y }) < MIN_SPACING)) continue;

    const name = nameAt(x, y);
    const tier = anchor ? 1 : barbarianTierFor(d);
    if (anchor) {
      anchors.shift();
      anchorAttempts = 0;
    }
    const spec = BARBARIAN_TIERS[tier];
    const v = makeVillage({
      id: `b${out.length + 1}`,
      name,
      owner: 'barbarian',
      x,
      y,
      fieldLevel: spec.fields,
      buildings: { hall: tier, warehouse: spec.storage, granary: spec.storage, wall: spec.wall },
      resources: Math.floor(storageCapacity(spec.storage) * (0.3 + rng.next() * 0.4)),
    });
    // Each camp's garrison differs a little from the tier norm, so scouting matters.
    const garrison = emptyUnits();
    for (const id of UNIT_IDS) garrison[id] = tier === 1 ? spec.garrison[id] : Math.round(spec.garrison[id] * (0.7 + 0.6 * rng.next()));
    v.troops = { ...garrison };
    v.barbarian = { tier, garrison, grudge: 0 };
    v.traits = rollTraits(rng, tier, garrison);
    out.push(v);
    taken.push({ x, y });
  }
  return out;
}

export function generateWorld(rng: Rng, size: number, heart?: number): World {
  const terrain = generateTerrain(rng, size);
  return { width: size, height: size, terrain, explored: '1'.repeat(size * size), ...(heart ? { heart } : {}) };
}

/**
 * Places the five relic shrines in the relic land: one in the very middle, four around it. No clan starts
 * near them, and their guardians are a match for a whole alliance.
 */
/** Shrines never stand closer together than this (tiles). */
const SHRINE_GAP = 4;

export function generateShrines(rng: Rng, world: World): Village[] {
  const middle = { x: Math.floor(world.width / 2), y: Math.floor(world.height / 2) };
  const turn = rng.next() * Math.PI * 2;
  const placed: { x: number; y: number }[] = [];
  return shuffled(rng, RELIC_IDS).map((relic, i) => {
    const at = { ...middle };
    for (let attempt = 0; attempt < 2000; attempt++) {
      const angle = turn + ((i - 1) * Math.PI) / 2 + (rng.next() - 0.5) * 0.5;
      // Look a little further around when the land here is all water or rock.
      const loose = Math.min(0.3, attempt / 1000);
      const r = i === 0 ? rng.next() * (3 + attempt / 40) : world.heart! * (0.45 - loose + (0.1 + 2 * loose) * rng.next());
      at.x = Math.round(middle.x + Math.cos(angle) * r);
      at.y = Math.round(middle.y + Math.sin(angle) * r);
      if (passable(world, at.x, at.y) && placed.every((p) => distance(p, at) >= SHRINE_GAP)) break;
    }
    placed.push(at);
    const garrison = { ...SHRINE_GARRISON };
    const v = makeVillage({
      id: `r${i + 1}`,
      name: RELICS[relic].shrine,
      owner: 'barbarian',
      ...at,
      fieldLevel: 8,
      buildings: { hall: 5, warehouse: 6, granary: 6, wall: SHRINE_WALL, watchtower: 3 },
      resources: Math.floor(storageCapacity(6) * 0.5),
    });
    v.troops = { ...garrison };
    v.barbarian = { tier: 4, garrison, grudge: 0 };
    v.traits = rollTraits(rng, 4, garrison);
    v.relic = relic;
    return v;
  });
}

function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const pool = [...items];
  const out: T[] = [];
  while (pool.length) out.push(pool.splice(rng.int(0, pool.length - 1), 1)[0]);
  return out;
}
