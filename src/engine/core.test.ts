import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BUILDING_IDS, storageCapacity } from '../data/buildings';
import { emptyUnits, UNIT_IDS } from '../data/units';
import { applyAction } from './actions';
import { ownedTroops } from './army';
import { readAnew, rule } from './core';
import { standing } from './diplomacy';
import { newGame } from './newGame';
import { nextHour } from './testing';
import type { GameAction, GameState } from './types';
import { netProduction, population, storageCaps } from './village';
import { villagesNear, villagesOf } from './world';

/* The way to the engine, as the game uses it: states are never changed by hand, so only changes go back and forth. */

beforeAll(() => readAnew(false));
afterAll(() => readAnew(true));

const run = (s: GameState, a: GameAction): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
/** The state as a file holds it. */
const saved = (s: GameState): unknown => JSON.parse(JSON.stringify(s));
/** The same state, as the engine has it after reading it from a file. */
const reread = (s: GameState): GameState => run(run(saved(s) as GameState, { type: 'setPaused', paused: true }), { type: 'setPaused', paused: false });

describe('the copy the screens show', () => {
  it.each([[true], [false]])('stays equal to the world in the engine, hour after hour (observed: %s)', (observer) => {
    let s = newGame(7, 'hard', 'norse', { observer });
    for (let day = 1; day <= 6; day++) {
      for (let h = 0; h < 24; h++) s = run(s, nextHour(s));
      // A world that went on and one read anew at this moment go the same way from here.
      const fresh = run(saved(s) as GameState, nextHour(s));
      const on = run(s, nextHour(s));
      expect(saved(on)).toEqual(saved(fresh));
      // What the engine keeps at hand agrees with looking everywhere.
      for (const id of [...s.tribeOrder.slice(0, 4), 'player' as const]) expect(standing(on, id).villages).toBe(villagesOf(on, id).length);
      s = on;
    }
    expect(s.movements.length).toBeGreaterThan(0);
  });

  it('goes on the same way from whichever hour it is opened at', () => {
    // First straight through, so that the world is never opened anew on the way.
    const hours = [newGame(7, 'hard', 'norse', { observer: true })];
    for (let h = 0; h < 230; h++) hours.push(run(hours[h], nextHour(hours[h])));
    for (let h = 150; h < 230; h++) expect(saved(run(saved(hours[h]) as GameState, nextHour(hours[h])))).toEqual(saved(hours[h + 1]));
  });

  it('leaves the old state as it was, and shares with it what did not change', () => {
    const before = newGame(3);
    const was = structuredClone(before);
    const after = run(before, { type: 'upgradeField', villageId: 'v1', kind: 'timber' });
    expect(before).toEqual(was);
    expect(after.villages.v1.queue).toHaveLength(1);
    expect(after.villages.v1).not.toBe(before.villages.v1);
    expect(after.world).toBe(before.world);
    expect(after.villages[before.villageOrder[5]]).toBe(before.villages[before.villageOrder[5]]);
  });

  it('answers for whichever state it is asked about', () => {
    const one = newGame(3);
    const two = run(one, { type: 'upgradeField', villageId: 'v1', kind: 'timber' });
    const other = newGame(4);
    expect(standing(two, 'player').population).toBe(population(two.villages.v1));
    expect(standing(one, 'player').population).toBe(population(one.villages.v1));
    expect(ownedTroops(other, other.villages.v1)).toEqual(other.villages.v1.troops);
    expect(applyAction(one, { type: 'upgradeField', villageId: 'v1', kind: 'timber' })).toEqual({ ok: true, state: two });
  });

  it('remembers what it said about an earlier state, and does not mix the two up', () => {
    const before = newGame(3);
    const net = netProduction(before, before.villages.v1);
    const after = run(before, { type: 'advance', to: 5 });
    const now = netProduction(after, after.villages.v1);
    // The very same answer: nothing had to be worked out again.
    expect(netProduction(before, before.villages.v1)).toBe(net);
    expect(netProduction(after, after.villages.v1)).toBe(now);
    // Not asked before the change: the engine goes back to the earlier world for it, and on again.
    expect(standing(before, 'player').population).toBe(population(before.villages.v1));
    expect(run(after, nextHour(after)).time).toBe(6);
  });

  it('a refusal changes nothing', () => {
    const s = newGame(3);
    const r = applyAction(s, { type: 'research', villageId: 'v1', unitId: 'axe' });
    expect(r.ok).toBe(false);
    expect(saved(reread(s))).toEqual(saved(s));
  });

  it('comes back after the engine breaks down', () => {
    const s = run(newGame(3), nextHour(newGame(3)));
    // A question about a village that does not exist.
    expect(() => villagesNear(s, [{ ...s.villages.v1, id: 'nowhere' }], 5)).toThrow();
    expect(run(s, nextHour(s)).time).toBe(2);
  });
});

it('the sums the screens do themselves agree with the engine', () => {
  const s = newGame(11, 'hard');
  const v = structuredClone(s.villages[villagesOf(s, s.tribeOrder[0])[0].id]);
  BUILDING_IDS.forEach((id, i) => (v.buildings[id] = i));
  expect(population(v)).toBe(rule('population', v));
  for (let level = 0; level <= 20; level++) {
    v.buildings.warehouse = level;
    v.buildings.granary = 20 - level;
    expect(storageCaps(v)).toEqual(rule('storageCaps', v));
    expect(storageCaps(v).timber).toBe(storageCapacity(level));
  }
  for (const u of UNIT_IDS) expect(Object.keys(rule('offenseOf', { ...emptyUnits(), [u]: 1 }))).toEqual(UNIT_IDS);
});
