import { describe, expect, it } from 'vitest';
import { emptyUnits, trainingPointsPerHour, UNITS, type UnitCounts } from '../data/units';
import { applyAction } from './actions';
import { totalUnits } from './army';
import { defensePower, takeLoot } from './battle';
import { simulateBattle } from './drills';
import { newGame } from './newGame';
import { nextHour, withoutRivals, travelHours } from './testing';
import { createRng } from './rng';
import type { BattleReport, GameAction, GameState } from './types';
import { netProduction } from './village';
import { distance, isExplored, terrainAt } from './world';

const run = (state: GameState, action: GameAction): GameState => {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const endTurns = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) s = run(s, nextHour(s));
  return s;
};
const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });

/** A game where the home village has a barracks and plenty of grain. */
function armedGame(troops: Partial<UnitCounts> = {}): GameState {
  const s = withoutRivals(newGame(3));
  const v = s.villages.v1;
  v.buildings.barracks = 2;
  v.buildings.granary = 10;
  v.buildings.warehouse = 10;
  Object.assign(v.fields, { timber: 6, clay: 6, ore: 6, grain: 20 });
  v.resources = { timber: 5000, clay: 5000, ore: 5000, grain: 5000 };
  v.troops = units(troops);
  return s;
}

const nearestBarbarian = (s: GameState) =>
  s.villageOrder
    .map((id) => s.villages[id])
    .filter((v) => !!v.barbarian && isExplored(s.world, v.x, v.y))
    .sort((a, b) => distance(a, s.villages.v1) - distance(b, s.villages.v1))[0];

describe('world generation', () => {
  it('is deterministic and places barbarians on open, spaced tiles', () => {
    const a = newGame(11);
    expect(JSON.stringify(newGame(11))).toBe(JSON.stringify(a));
    const barbs = a.villageOrder.map((id) => a.villages[id]).filter((v) => v.barbarian);
    expect(barbs.length).toBeGreaterThan(20);
    for (const b of barbs) {
      expect(['lake', 'mountain']).not.toContain(terrainAt(a.world, b.x, b.y));
      for (const o of barbs) if (o !== b) expect(distance(o, b)).toBeGreaterThanOrEqual(3);
    }
  });

  it('shows the whole map from the start', () => {
    const s = newGame(11);
    expect(isExplored(s.world, 50, 50)).toBe(true);
    expect(isExplored(s.world, 0, 0)).toBe(true);
    expect(isExplored(s.world, s.world.width - 1, s.world.height - 1)).toBe(true);
  });

  it('puts weak (tier 1) barbarians closest to home', () => {
    const s = newGame(11);
    expect(nearestBarbarian(s).barbarian?.tier).toBe(1);
  });
});

describe('training', () => {
  it('needs the right building', () => {
    const r = applyAction(newGame(1), { type: 'train', villageId: 'v1', unitId: 'spear', count: 1 });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Barracks/) });
  });

  it('pays up front and trains units over turns', () => {
    let s = armedGame();
    s = run(s, { type: 'train', villageId: 'v1', unitId: 'axe', count: 30 });
    expect(s.villages.v1.resources.ore).toBe(5000 - 30 * UNITS.axe.cost.ore);
    s = endTurns(s, 1);
    const first = Math.floor(trainingPointsPerHour(s.villages.v1.buildings.barracks) / UNITS.axe.trainPoints);
    expect(first).toBeLessThan(30);
    expect(s.villages.v1.troops.axe).toBe(first);
    s = endTurns(s, 1);
    expect(s.villages.v1.troops.axe).toBe(30);
    expect(s.villages.v1.training.barracks).toHaveLength(0);
  });

  it('troops eat grain, also while away', () => {
    const s = armedGame({ lightCav: 10 });
    const before = netProduction(s, s.villages.v1).grain;
    s.villages.v1.troops = emptyUnits();
    expect(netProduction(s, s.villages.v1).grain).toBe(before + 10 * UNITS.lightCav.upkeep);
  });

  it('cancelling refunds the untrained units', () => {
    let s = armedGame();
    s = run(s, { type: 'train', villageId: 'v1', unitId: 'spear', count: 3 });
    s = run(s, { type: 'cancelTraining', villageId: 'v1', building: 'barracks', index: 0 });
    expect(s.villages.v1.resources.timber).toBe(5000);
  });
});

describe('combat', () => {
  it('the stronger side wins and the wall helps the defender', () => {
    const rng = createRng(1);
    const win = simulateBattle({ mission: 'assault', attacker: units({ axe: 50 }), defender: units({ spear: 10 }), wallLevel: 0 }, rng);
    expect(win.attackerWon).toBe(true);
    expect(totalUnits(win.defenderLosses)).toBe(10);
    expect(defensePower(units({ spear: 10 }), units({ axe: 1 }), 5)).toBeGreaterThan(
      defensePower(units({ spear: 10 }), units({ axe: 1 }), 0),
    );
  });

  it('spearguards defend better against cavalry than against infantry', () => {
    const d = units({ spear: 10 });
    expect(defensePower(d, units({ lightCav: 1 }), 0)).toBeGreaterThan(defensePower(d, units({ axe: 1 }), 0));
  });

  it('a raid costs the winner fewer losses than an assault', () => {
    const avg = (mission: 'raid' | 'assault') => {
      const rng = createRng(5);
      let lost = 0;
      for (let i = 0; i < 300; i++) {
        lost += totalUnits(
          simulateBattle({ mission, attacker: units({ axe: 40 }), defender: units({ spear: 30 }), wallLevel: 0 }, rng).attackerLosses,
        );
      }
      return lost / 300;
    };
    expect(avg('raid')).toBeLessThan(avg('assault'));
  });

  it('loot is limited by carry capacity and by stock', () => {
    const stock = { timber: 1000, clay: 1000, ore: 10, grain: 1000 };
    const loot = takeLoot(stock, units({ axe: 4 })); // carry 120
    expect(loot.ore).toBe(10);
    expect(loot.timber + loot.clay + loot.ore + loot.grain).toBeLessThanOrEqual(120);
    expect(loot.timber + loot.clay + loot.ore + loot.grain).toBeGreaterThan(110);
    // Norse carry a fifth more.
    const norse = takeLoot(stock, units({ axe: 4 }), 1, 1.2);
    expect(norse.timber + norse.clay + norse.ore + norse.grain).toBeGreaterThan(130);
  });
});

describe('armies on the map', () => {
  it('a raid marches, fights, reports and comes home with loot', () => {
    let s = armedGame({ axe: 30 });
    const target = nearestBarbarian(s);
    const travel = travelHours(distance(s.villages.v1, target), UNITS.axe.speed);
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: target.id, troops: units({ axe: 30 }), mission: 'raid' });
    expect(s.villages.v1.troops.axe).toBe(0);
    expect(s.movements).toHaveLength(1);

    s = endTurns(s, travel);
    expect(s.reports).toHaveLength(1);
    const report = s.reports[0] as BattleReport;
    expect(report.attackerWon).toBe(true);
    expect(s.movements[0].kind).toBe('return');
    const lootTotal = report.loot.timber + report.loot.clay + report.loot.ore + report.loot.grain;
    expect(lootTotal).toBeGreaterThan(0);

    const resBefore = s.villages.v1.resources.timber;
    s = endTurns(s, travel);
    expect(s.movements).toHaveLength(0);
    expect(s.villages.v1.troops.axe).toBe(30 - report.attackerLosses.axe);
    expect(s.villages.v1.resources.timber).toBeGreaterThan(resBefore);
  });

  it('cannot send troops you do not have', () => {
    const s = armedGame({ axe: 5 });
    const target = nearestBarbarian(s);
    expect(applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: target.id, troops: units({ axe: 6 }), mission: 'raid' }).ok).toBe(false);
    expect(applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: target.id, troops: units({ axe: 5 }), mission: 'raid' }).ok).toBe(true);
  });

  it('barbarian garrisons recover after a beating', () => {
    let s = armedGame({ lightCav: 200 });
    const target = nearestBarbarian(s);
    s.villages.v1.buildings.stable = 1;
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: target.id, troops: units({ lightCav: 200 }), mission: 'assault' });
    s = endTurns(s, travelHours(distance(s.villages.v1, target), UNITS.lightCav.speed));
    expect((s.reports[0] as BattleReport).attackerWon).toBe(true);
    s = endTurns(s, 10);
    expect(s.villages[target.id].troops).toEqual(target.barbarian!.garrison);
  });
});

describe('famine', () => {
  it('troops desert when grain runs out, at most 10% per turn', () => {
    let s = newGame(1);
    const v = s.villages.v1;
    v.troops = units({ lightCav: 1000 });
    v.resources.grain = 0;
    s = endTurns(s, 1);
    const left = s.villages.v1.troops.lightCav;
    expect(left).toBeLessThan(1000);
    expect(left).toBeGreaterThanOrEqual(900);
    expect(s.log.some((e) => e.kind === 'warning' && /Famine/.test(e.text))).toBe(true);
  });
});
