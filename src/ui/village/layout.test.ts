import { describe, expect, it } from 'vitest';
import { buildingArt } from './buildings';
import { roofMat } from './iso';
import {
  covers,
  GARDEN_BACK,
  GARDEN_FRONT,
  GATE,
  GATES,
  ground,
  HOMES,
  lanesFor,
  MAIN_ROADS,
  planAt,
  PLOTS,
  SITE_AT,
  STREET,
  WALL_CLEAR,
  WALL_R,
  wild,
  type Plot,
  type Slot,
  type Stretch,
} from './layout';

const overlap = (p: Stretch, q: Stretch) => p.a0 < q.a1 && q.a0 < p.a1 && p.b0 < q.b1 && q.b0 < p.b1;
const ids = Object.keys(PLOTS) as Plot[];
const named: [string, Slot][] = [...ids.map((id): [string, Slot] => [id, PLOTS[id]]), ...HOMES.map((s, i): [string, Slot] => [`home ${i + 1}`, s])];
const roads = [...MAIN_ROADS, ...lanesFor(named.map(([, s]) => s))];
const corners = (r: Stretch) => [r.a0, r.a1].flatMap((a) => [r.b0, r.b1].map((b) => Math.hypot(a, b)));

describe('the plan of the village', () => {
  it('has room on each plot for its building at every level', () => {
    for (const id of ids)
      for (let level = 1; level <= 20; level++) {
        const art = buildingArt(id, level, roofMat('#805030'), '#c0392b');
        expect(art.w, `${id} ${level} along the street`).toBeLessThanOrEqual(PLOTS[id].w);
        expect(art.d, `${id} ${level} deep`).toBeLessThanOrEqual(PLOTS[id].d);
      }
  });

  it('keeps every building and home clear of the others', () => {
    for (let i = 0; i < named.length; i++)
      for (let j = i + 1; j < named.length; j++) expect(overlap(covers(named[i][1]), covers(named[j][1])), `${named[i][0]} and ${named[j][0]}`).toBe(false);
  });

  it('runs no road through a building', () => {
    for (const [name, slot] of named) for (const r of roads) expect(overlap(covers(slot), r), `${name} on a road`).toBe(false);
  });

  it('opens every door onto a road close by', () => {
    for (const [name, slot] of named) {
      const door = { a0: slot.a - 1, a1: slot.a + 1, b0: slot.front, b1: slot.front + 6 };
      expect(
        roads.some((r) => overlap(door, r)),
        name,
      ).toBe(true);
    }
  });

  it('keeps everything inside the wall', () => {
    for (const [name, slot] of named) expect(Math.max(...corners(covers(slot))), name).toBeLessThanOrEqual(WALL_R - WALL_CLEAR);
    for (const lane of lanesFor(named.map(([, s]) => s))) expect(Math.max(...corners(lane))).toBeLessThan(WALL_R);
    for (const [a, b] of [...GARDEN_BACK, ...GARDEN_FRONT]) expect(Math.hypot(a, b)).toBeLessThan(WALL_R - WALL_CLEAR);
  });

  it('grows no garden tree on a road or in a house', () => {
    for (const [a, b] of [...GARDEN_BACK, ...GARDEN_FRONT]) {
      const trunk = { a0: a - 3, a1: a + 3, b0: b - 3, b1: b + 3 };
      expect(
        roads.some((r) => overlap(trunk, r)),
        `${a} ${b}`,
      ).toBe(false);
      expect(named.filter(([, s]) => overlap(trunk, covers(s))).map(([n]) => n)).toEqual([]);
    }
  });

  it('has a gate wherever a road meets the wall, wide enough for it, and a road to every site', () => {
    expect(GATE).toBeGreaterThan(STREET);
    for (const g of GATES) {
      const across = g.along === 'a' ? { a0: g.a - 1, a1: g.a + 1, b0: g.b - STREET, b1: g.b + STREET } : { a0: g.a - STREET, a1: g.a + STREET, b0: g.b - 1, b1: g.b + 1 };
      expect(
        MAIN_ROADS.filter((r) => overlap(r, across)),
        g.to,
      ).toHaveLength(1);
      const s = SITE_AT[g.to];
      expect(
        MAIN_ROADS.some((r) => s.a >= r.a0 && s.a <= r.a1 && s.b >= r.b0 && s.b <= r.b1),
        g.to,
      ).toBe(true);
    }
  });

  it('lets trees grow only on free land', () => {
    expect(wild(0, 0)).toBe(false);
    expect(wild(-280, 2)).toBe(false);
    expect(wild(-300, -300)).toBe(true);
    for (const s of Object.values(SITE_AT)) expect(wild(s.a, s.b)).toBe(false);
  });

  it('finds its way from the plan to the picture and back', () => {
    const { a, b } = planAt(...ground(37, -58));
    expect([a, b]).toEqual([37, -58]);
  });
});
