import { describe, expect, it } from 'vitest';
import { emptyUnits } from '../data/units';
import { storageCapacity } from '../data/buildings';
import { FIELD_BASE_COST, FIELD_PRODUCTION, fieldOutput, MAX_FIELD_LEVEL } from '../data/fields';
import { applyAction } from './actions';
import { checkUpgrade, upgradeCost, builders, isBuilding } from './construction';
import { withoutRivals, nextHour } from './testing';
import { newGame, STARTING_RESOURCES } from './newGame';
import { createRng } from './rng';
import type { GameAction, GameState } from './types';
import { grossProduction, netProduction, playerVillages, storageCaps } from './village';

const run = (state: GameState, action: GameAction): GameState => {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const endTurns = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) s = run(s, nextHour(s));
  return s;
};

describe('rng', () => {
  it('is deterministic for the same seed', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 5 }, () => a.next());
    expect(Array.from({ length: 5 }, () => b.next())).toEqual(seqA);
    expect(seqA.every((x) => x >= 0 && x < 1)).toBe(true);
  });
});

describe('new game', () => {
  it('starts with one player village, one level-0 field per resource and a level-1 hall', () => {
    const s = newGame(1);
    expect(playerVillages(s)).toHaveLength(1);
    const v = s.villages.v1;
    expect(v.fields).toEqual({ timber: 0, clay: 0, ore: 0, grain: 0 });
    expect(v.buildings.hall).toBe(1);
    expect(v.resources).toEqual(STARTING_RESOURCES);
  });
});

describe('production', () => {
  it('adds net production each hour and grain pays upkeep', () => {
    let s = newGame(1);
    const net = netProduction(s, s.villages.v1);
    expect(grossProduction(s.villages.v1).timber).toBe(FIELD_PRODUCTION[0]);
    expect(net.grain).toBe(fieldOutput('grain', 0) - 2); // hall level 1 = 2 pop
    s = endTurns(s, 1);
    expect(s.time).toBe(1);
    expect(s.villages.v1.resources.timber).toBeCloseTo(STARTING_RESOURCES.timber + net.timber, 6);
    expect(s.villages.v1.resources.grain).toBeCloseTo(STARTING_RESOURCES.grain + net.grain, 6);
    // Resources come in continuously: half an hour later, half an hour's worth.
    s = run(s, { type: 'advance', to: 1.5 });
    expect(s.villages.v1.resources.timber).toBeCloseTo(STARTING_RESOURCES.timber + 1.5 * net.timber, 6);
  });

  it('never exceeds storage', () => {
    // With nobody to plunder the idle player, the stores fill up to the cap.
    const alone = withoutRivals(newGame(1));
    for (const v of Object.values(alone.villages)) if (v.barbarian) [v.troops, v.barbarian.garrison] = [emptyUnits(), emptyUnits()];
    const s = endTurns(alone, 100);
    expect(s.villages.v1.resources.timber).toBe(storageCapacity(0));
    const withRivals = endTurns(newGame(1), 100);
    for (const v of Object.values(withRivals.villages)) {
      const caps = storageCaps(v);
      for (const k of ['timber', 'clay', 'ore', 'grain'] as const) expect(v.resources[k]).toBeLessThanOrEqual(caps[k]);
    }
  });
});

describe('construction', () => {
  it('pays up front, completes after the right number of turns and raises output', () => {
    let s = newGame(1);
    const check = checkUpgrade(s, s.villages.v1, { type: 'field', kind: 'timber' });
    expect(check.ok).toBe(true);
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'timber' });
    expect(s.villages.v1.resources.timber).toBe(STARTING_RESOURCES.timber - check.cost.timber);
    s = endTurns(s, check.hours);
    expect(s.villages.v1.fields.timber).toBe(1);
    expect(s.villages.v1.queue).toHaveLength(0);
    expect(grossProduction(s.villages.v1).timber).toBe(FIELD_PRODUCTION[1]);
    expect(s.log.some((e) => e.kind === 'construction' && /level 1/.test(e.text))).toBe(true);
  });

  it('queues the same target twice at increasing levels and limits the queue', () => {
    let s = newGame(1);
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
    expect(s.villages.v1.queue.map((q) => q.toLevel)).toEqual([1, 2]);
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'clay' });
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'ore' });
    const r = applyAction(s, { type: 'upgradeField', villageId: 'v1', kind: 'timber' });
    expect(r).toEqual({ ok: false, error: 'Build queue is full' });
  });

  it('two builders work at once, but never on the same thing; a third comes at Main Building 10', () => {
    let s = newGame(1);
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'clay' });
    const v = s.villages.v1;
    expect([0, 1, 2].map((i) => isBuilding(v, i))).toEqual([true, false, true]);
    s = run(s, { type: 'advance', to: s.villages.v1.queue[0].finishAt! });
    // The farm and the clay pit (the same time each) are done; the farm's second level has started.
    expect(s.villages.v1.fields.grain).toBe(1);
    expect(s.villages.v1.fields.clay).toBe(1);
    expect(s.villages.v1.queue).toHaveLength(1);
    expect(builders({ ...v, buildings: { ...v.buildings, hall: 10 } })).toBe(3);
  });

  it('enforces building requirements', () => {
    const r = applyAction(newGame(1), { type: 'upgradeBuilding', villageId: 'v1', buildingId: 'barracks' });
    expect(r).toEqual({ ok: false, error: 'Requires Main Building level 3' });
  });

  it('cancelling refunds and drops dependent queue items', () => {
    let s = newGame(1);
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
    s = run(s, { type: 'cancelQueueItem', villageId: 'v1', index: 0 });
    expect(s.villages.v1.queue).toHaveLength(0);
    const v = newGame(1).villages.v1;
    const c1 = upgradeCost(v, { type: 'field', kind: 'grain' }, 1);
    expect(s.villages.v1.resources.timber).toBe(STARTING_RESOURCES.timber - c1.timber + Math.floor(c1.timber * 0.75));
  });

  it('blocks non-grain upgrades when grain would go negative', () => {
    const s = newGame(1);
    Object.assign(s.villages.v1.fields, { timber: 12, clay: 12, ore: 12, grain: 0 });
    // 3 fields at level 12 = 72 pop vs 30 grain income
    const r = applyAction(s, { type: 'upgradeBuilding', villageId: 'v1', buildingId: 'warehouse' });
    expect(r.ok).toBe(false);
    const g = applyAction(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
    expect(g.ok).toBe(true);
  });

  it('does not mutate the input state', () => {
    const s = newGame(1);
    const snapshot = JSON.stringify(s);
    applyAction(s, { type: 'upgradeField', villageId: 'v1', kind: 'timber' });
    applyAction(s, nextHour(s));
    expect(JSON.stringify(s)).toBe(snapshot);
  });
});

describe('determinism', () => {
  it('same seed and actions give an identical state', () => {
    const script: GameAction[] = [
      { type: 'upgradeField', villageId: 'v1', kind: 'timber' },
      { type: 'advance', to: 1 },
      { type: 'upgradeBuilding', villageId: 'v1', buildingId: 'warehouse' },
      { type: 'advance', to: 2 },
      { type: 'advance', to: 3.5 },
    ];
    const play = () => script.reduce(run, newGame(7));
    expect(JSON.stringify(play())).toBe(JSON.stringify(play()));
  });
});

describe('one field per resource', () => {
  /** The old layout: four fields per resource, levels 0–10, 6…152 each, costs growing ×1.45 a level. */
  const OLD_PRODUCTION = [6, 12, 19, 27, 37, 49, 63, 80, 100, 124, 152];
  const OLD_TIMBER_COST = { timber: 25, clay: 40, ore: 20, grain: 15 };

  it('level 2k yields what four old fields at level k did', () => {
    for (let k = 0; k <= 10; k++) expect(FIELD_PRODUCTION[2 * k]).toBe(4 * OLD_PRODUCTION[k]);
    expect(FIELD_PRODUCTION).toHaveLength(MAX_FIELD_LEVEL + 1);
    // The farm feeds more people: a quarter more, like its fifth field in the old layout.
    expect(fieldOutput('grain', 10)).toBe(Math.round(FIELD_PRODUCTION[10] * 1.25));
  });

  it('two levels cost about what one old level cost on four fields', () => {
    const v = newGame(1).villages.v1;
    const total = (lvl: number) => {
      const c = upgradeCost(v, { type: 'field', kind: 'timber' }, lvl);
      return c.timber + c.clay + c.ore + c.grain;
    };
    const oldBase = OLD_TIMBER_COST.timber + OLD_TIMBER_COST.clay + OLD_TIMBER_COST.ore + OLD_TIMBER_COST.grain;
    for (const k of [1, 5, 10]) {
      const now = total(2 * k - 1) + total(2 * k);
      const before = 4 * oldBase * Math.pow(1.45, k - 1);
      expect(now / before).toBeGreaterThan(0.9);
      expect(now / before).toBeLessThan(1.1);
    }
    expect(Object.values(FIELD_BASE_COST.timber).reduce((a, b) => a + b, 0)).toBeGreaterThan(oldBase);
  });
});
