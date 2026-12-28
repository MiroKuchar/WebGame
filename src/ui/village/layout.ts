import type { BuildingId } from '../../data/buildings';
import type { ResourceKey } from '../../data/resources';
import { iso, type P } from './iso';

/*
 * The plan of the village, in iso units from its centre: `a` runs down-right, `b` down-left. Two main streets
 * cross in front of the Main Building and leave through four gates, one to each resource site. Lanes run
 * alongside the main street. Every building stands on a plot behind a street, so that its door (on the side
 * towards the lower left) opens onto it. Roads, gates, plots, homes and trees all follow from this plan.
 */

/** The picture. */
export const W = 1040;
export const H = 670;
const CENTRE: P = [W / 2, H / 2];

/** Where a place of the plan is in the picture. */
export const ground = (a: number, b: number): P => {
  const [x, y] = iso(a, b);
  return [CENTRE[0] + x, CENTRE[1] + y];
};
/** The place of the plan at a point of the picture. */
export const planAt = (x: number, y: number): { a: number; b: number } => {
  const dx = x - CENTRE[0];
  const dy = 2 * (y - CENTRE[1]);
  return { a: (dx + dy) / 2, b: (dy - dx) / 2 };
};

/** The wall: a circle on the ground. */
export const WALL_R = 236;
/** Nothing is built closer to the centre line of the wall than this. */
export const WALL_CLEAR = 12;

/** Half the width of a main street and of a lane. */
export const STREET = 12;
export const LANE = 7;
/** The main street from the forest to the farm runs along `a` at this b; the one from the mine to the clay pit along `b` at this a. */
export const MAIN_B = 2;
export const MAIN_A = 8;
/** How far the two roads that lead on into the world reach, and where the other two end: in the yard of their site. */
export const ROAD_OUT = 760;
export const YARD = 318;

/** Lanes, by the b they run at. Buildings of the row above a lane open onto it. */
export const LANES = { back: -99, front: 92, low: 148 } as const;
export type LaneId = keyof typeof LANES;

export interface Slot {
  /** Middle of the plot along the street. */
  a: number;
  /** The plot's edge at the street, where the building's front stands whatever its size. */
  front: number;
  /** The most room there is, along the street and away from it. */
  w: number;
  d: number;
  /** The street it opens onto. */
  on: LaneId | 'main';
}

export type Plot = Exclude<BuildingId, 'wall'>;

/** The four rows, from the back to the front: the edge at their street. */
const ROW = { back: -108, main: -14, front: 82, low: 138 };

export const PLOTS: Record<Plot, Slot> = {
  lodge: { a: -46, front: ROW.back, w: 72, d: 58, on: 'back' },
  granary: { a: 67, front: ROW.back, w: 82, d: 52, on: 'back' },
  smithy: { a: -165, front: ROW.main, w: 74, d: 48, on: 'main' },
  hall: { a: -66, front: ROW.main, w: 112, d: 76, on: 'main' },
  market: { a: 64, front: ROW.main, w: 78, d: 60, on: 'main' },
  warehouse: { a: 156, front: ROW.main, w: 94, d: 56, on: 'main' },
  workshop: { a: -147, front: ROW.front, w: 72, d: 54, on: 'front' },
  barracks: { a: -58, front: ROW.front, w: 98, d: 64, on: 'front' },
  stable: { a: 75, front: ROW.front, w: 98, d: 62, on: 'front' },
  // The tall tower stands at the back, where it hides nothing.
  watchtower: { a: 146, front: ROW.back, w: 30, d: 30, on: 'back' },
  cellar: { a: -29, front: ROW.low, w: 36, d: 36, on: 'low' },
};

/** Family homes, in the order they appear as the Main Building grows. */
const home = (a: number, front: number, on: LaneId): Slot => ({ a, front, w: 26, d: 24, on });
export const HOMES: Slot[] = [
  home(-101, ROW.back, 'back'),
  home(146, ROW.front, 'front'),
  home(-68, ROW.low, 'low'),
  home(40, ROW.low, 'low'),
  home(-134, ROW.back, 'back'),
  home(74, ROW.low, 'low'),
  home(178, ROW.front, 'front'),
  home(-102, ROW.low, 'low'),
  home(108, ROW.low, 'low'),
  home(-166, ROW.back, 'back'),
  home(-136, ROW.low, 'low'),
  home(142, ROW.low, 'low'),
];

/** Trees inside the wall, where nobody builds: at the back, and in front of the last lane. */
export const GARDEN_BACK: P[] = [
  [-88, -188],
  [-52, -200],
  [-24, -190],
  [44, -198],
  [78, -186],
  [104, -190],
];
export const GARDEN_FRONT: P[] = [
  [-92, 178],
  [-58, 188],
  [-26, 198],
  [46, 192],
  [82, 182],
];

/** The four gates, by the site beyond. `along` is the direction of the street through it. */
export const GATES = [
  { to: 'timber', a: -WALL_R, b: MAIN_B, along: 'a' },
  { to: 'ore', a: MAIN_A, b: -WALL_R, along: 'b' },
  { to: 'clay', a: MAIN_A, b: WALL_R, along: 'b' },
  { to: 'grain', a: WALL_R, b: MAIN_B, along: 'a' },
] as const;
/** Half the opening of a gate: the street and a little room. */
export const GATE = STREET + 2;

/** Where each resource site begins: a point on its road. */
export const SITE_AT = {
  timber: { a: -YARD, b: MAIN_B },
  ore: { a: MAIN_A, b: -YARD },
  clay: { a: MAIN_A, b: YARD },
  grain: { a: YARD + 12, b: MAIN_B },
} as const;

/** Is this place on (or within `room` of) one of the two main streets, inside the wall or out? */
export function onMainStreet(a: number, b: number, room = 0): boolean {
  const reach = STREET + room;
  return (Math.abs(b - MAIN_B) < reach && a > -YARD - room) || (Math.abs(a - MAIN_A) < reach && b > -YARD - room);
}

/** The ground a building of this size covers on its plot. */
export const covers = (s: Slot, w = s.w, d = s.d) => ({ a0: s.a - w / 2, a1: s.a + w / 2, b0: s.front - d, b1: s.front });

/** How far a lane reaches with these plots on it: from the main street to the last of them. null: there is none yet. */
export function laneReach(lane: LaneId, slots: Slot[]): [number, number] | null {
  const mine = slots.filter((s) => s.on === lane);
  return mine.length ? [Math.min(MAIN_A, ...mine.map((s) => s.a)), Math.max(MAIN_A, ...mine.map((s) => s.a))] : null;
}

/** A stretch of road: a rectangle on the plan. */
export interface Stretch {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
}

/** The two main streets, from the yards of the forest and the mine, through the gates and on past the farm and the pit. */
export const MAIN_ROADS: Stretch[] = [
  { a0: -YARD, a1: ROAD_OUT, b0: MAIN_B - STREET, b1: MAIN_B + STREET },
  { a0: MAIN_A - STREET, a1: MAIN_A + STREET, b0: -YARD, b1: ROAD_OUT },
];
/** The lanes that lead to what is built, as far as the last door. */
export function lanesFor(slots: Slot[]): Stretch[] {
  return (Object.keys(LANES) as LaneId[]).flatMap((id) => {
    const reach = laneReach(id, slots);
    return reach ? [{ a0: reach[0] - LANE, a1: reach[1] + LANE, b0: LANES[id] - LANE, b1: LANES[id] + LANE }] : [];
  });
}

/** How far each site reaches around its anchor, on the plan. */
export const SITE_REACH: Record<ResourceKey, Stretch> = {
  timber: { a0: -250, a1: 62, b0: -170, b1: 120 },
  ore: { a0: -160, a1: 170, b0: -260, b1: 96 },
  clay: { a0: -75, a1: 185, b0: -80, b1: 112 },
  grain: { a0: -85, a1: 168, b0: -115, b1: 115 },
};

/** Is there nothing here yet: no wall, road or site, with room for a tree? */
export function wild(a: number, b: number): boolean {
  if (Math.hypot(a, b) < WALL_R + (a + b > 0 ? 62 : 26)) return false;
  if (onMainStreet(a, b, 20)) return false;
  // Nothing tall right in front of a road either, or it would stand in its way.
  if (onMainStreet(a - 26, b - 26, 8)) return false;
  return (Object.keys(SITE_AT) as ResourceKey[]).every((k) => {
    const [da, db] = [a - SITE_AT[k].a, b - SITE_AT[k].b];
    const r = SITE_REACH[k];
    return da < r.a0 || da > r.a1 || db < r.b0 || db > r.b1;
  });
}
