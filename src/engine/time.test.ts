import { describe, expect, it } from 'vitest';
import { applyAction } from './actions';
import { checkSend } from './army';
import { villagesOf } from './world';
import { newGame } from './newGame';
import { withoutRivals } from './testing';
import { levelHours, netProduction, storageCaps } from './village';
import { advance, simulateBattle } from './drills';
import { createRng } from './rng';
import { LOYALTY_REGEN } from '../data/rules';
import type { GameAction, GameState } from './types';
import { emptyUnits, trainingPointsPerHour, UNITS, type UnitCounts } from '../data/units';
import type { WorldSpeed } from '../data/speed';

const run = (s: GameState, a: GameAction): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const to = (s: GameState, at: number) => run(s, { type: 'advance', to: at });
const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });
const custom = (x: Partial<WorldSpeed>): WorldSpeed => ({ preset: 'custom', world: 25, build: 25, train: 25, produce: 25, march: 25, ...x });

describe('real time', () => {
  it('a build finishes at exactly its moment', () => {
    let s = withoutRivals(newGame(1));
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'timber' });
    const at = s.villages.v1.queue[0].finishAt!;
    expect(at).toBeCloseTo(levelHours({ type: 'field', kind: 'timber' }, 1, s.villages.v1.buildings.hall), 9);
    s = to(s, at - 1e-4);
    expect(s.villages.v1.fields.timber).toBe(0);
    s = to(s, at);
    expect(s.villages.v1.fields.timber).toBe(1);
    expect(s.villages.v1.queue).toHaveLength(0);
  });

  it('resources come in continuously and stop at the storage limit', () => {
    let s = withoutRivals(newGame(1));
    const start = s.villages.v1.resources.timber;
    const rate = netProduction(s, s.villages.v1).timber;
    s = to(s, 0.25);
    expect(s.villages.v1.resources.timber).toBeCloseTo(start + rate * 0.25, 6);
    // Before the first war parties set out.
    s = to(s, 14);
    expect(s.villages.v1.resources.timber).toBe(storageCaps(s.villages.v1).timber);
  });

  it('training turns out units one by one as the points come in', () => {
    let s = withoutRivals(newGame(1));
    const v = s.villages.v1;
    Object.assign(v.buildings, { hall: 3, barracks: 1 });
    v.resources = { timber: 5000, clay: 5000, ore: 5000, grain: 5000 };
    s = run(s, { type: 'train', villageId: 'v1', unitId: 'spear', count: 5 });
    const perUnit = UNITS.spear.trainPoints / trainingPointsPerHour(1);
    s = to(s, perUnit * 2 + 1e-6);
    expect(s.villages.v1.troops.spear).toBe(2);
    s = to(s, perUnit * 5 + 1e-6);
    expect(s.villages.v1.troops.spear).toBe(5);
    expect(s.log.some((e) => e.kind === 'training')).toBe(true);
  });

  it('the world takes its turn once every whole hour', () => {
    let s = withoutRivals(newGame(1));
    s.villages.v1.loyalty = 50;
    s = to(s, 0.9);
    expect(s.villages.v1.loyalty).toBe(50);
    s = to(s, 3.5);
    expect(s.villages.v1.loyalty).toBe(50 + 3 * LOYALTY_REGEN);
  });

  it('playing out time in small steps gives the same village as one long step', () => {
    // The player's own economy: builds, training (whose upkeep starts the moment a unit steps out), production.
    const start = () => {
      let s = withoutRivals(newGame(9));
      const v = s.villages.v1;
      Object.assign(v.buildings, { hall: 3, barracks: 2 });
      v.resources = { timber: 3000, clay: 3000, ore: 3000, grain: 3000 };
      s = run(s, { type: 'train', villageId: 'v1', unitId: 'spear', count: 12 });
      s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'grain' });
      return run(s, { type: 'upgradeBuilding', villageId: 'v1', buildingId: 'barracks' });
    };
    let a = start();
    for (let h = 0.37; h < 12; h += 0.37) a = to(a, h);
    a = to(a, 12);
    const b = to(start(), 12);
    const round = (s: GameState) => JSON.stringify(s.villages.v1, (_k, x) => (typeof x === 'number' ? Math.round(x * 1e6) / 1e6 : x));
    expect(round(a)).toBe(round(b));
    expect(a.villages.v1.troops.spear).toBe(12);
  });
});

describe('world speed', () => {
  it('custom speeds change only their own part of the world', () => {
    const base = newGame(1, 'normal', 'norse', { speed: custom({}) });
    const quickBuild = newGame(1, 'normal', 'norse', { speed: custom({ build: 50 }) });
    const fieldAt = (s: GameState) => run(s, { type: 'upgradeField', villageId: 'v1', kind: 'timber' }).villages.v1.queue[0].finishAt!;
    expect(fieldAt(quickBuild)).toBeCloseTo(fieldAt(base) / 2, 9);
    expect(netProduction(quickBuild, quickBuild.villages.v1)).toEqual(netProduction(base, base.villages.v1));
    const rich = newGame(1, 'normal', 'norse', { speed: custom({ produce: 100 }) });
    expect(netProduction(rich, rich.villages.v1).timber).toBe(4 * netProduction(base, base.villages.v1).timber);
    const fast = newGame(1, 'normal', 'norse', { speed: custom({ march: 75 }) });
    const travel = (s: GameState) => checkSend(s, 'v1', villagesOf(s, 'barbarian').at(-1)!.id, units({ axe: 1 })).travel;
    expect(travel(fast)).toBeCloseTo(travel(base) / 3, 9);
  });

  it('a preset is the same world at a different pace: game times do not change', () => {
    const slow = newGame(1, 'normal', 'norse', { speed: { preset: 'classic', world: 1, build: 1, train: 1, produce: 1, march: 1 } });
    const fast = newGame(1, 'normal', 'norse', { speed: { preset: 'blitz', world: 100, build: 100, train: 100, produce: 100, march: 100 } });
    const fieldAt = (s: GameState) => run(s, { type: 'upgradeField', villageId: 'v1', kind: 'timber' }).villages.v1.queue[0].finishAt!;
    expect(fieldAt(fast)).toBeCloseTo(fieldAt(slow), 9);
  });
});

describe('pause', () => {
  it('a paused world does not move; Ironman can never pause', () => {
    let s = newGame(1);
    s = run(s, { type: 'setPaused', paused: true });
    expect(applyAction(s, { type: 'advance', to: 5 }).ok).toBe(false);
    s = run(s, { type: 'setPaused', paused: false });
    expect(to(s, 5).time).toBe(5);
    const iron = newGame(1, 'normal', 'norse', { ironman: true });
    expect(applyAction(iron, { type: 'setPaused', paused: true }).ok).toBe(false);
  });

  it('advance mutates only the state it is given', () => {
    const s = newGame(1);
    const copy = structuredClone(s);
    advance(copy, 3);
    expect(s.time).toBe(0);
    expect(copy.time).toBe(3);
  });
});

describe('natural casualties', () => {
  const average = (att: Partial<UnitCounts>, def: Partial<UnitCounts>, mission: 'raid' | 'assault', n = 400) => {
    const rng = createRng(11);
    let lost = 0;
    for (let i = 0; i < n; i++) {
      const o = simulateBattle({ attacker: units(att), defender: units(def), wallLevel: 0, mission }, rng);
      lost += o.attackerLosses.axe;
    }
    return lost / n;
  };

  it('20 Axemen lose one or two to 5 Spearmen; 2000 lose none', () => {
    const few = average({ axe: 20 }, { spear: 5 }, 'raid');
    expect(few).toBeGreaterThanOrEqual(1);
    expect(few).toBeLessThanOrEqual(2);
    expect(average({ axe: 2000 }, { spear: 5 }, 'raid')).toBe(0);
    expect(average({ axe: 2000 }, { spear: 5 }, 'assault')).toBe(0);
  });

  it('an empty village is taken for free', () => {
    expect(average({ axe: 10 }, {}, 'raid')).toBe(0);
    expect(average({ axe: 10 }, {}, 'assault')).toBe(0);
  });

  it('an assault costs at least as much as a raid, and more troops lose a smaller share', () => {
    expect(average({ axe: 30 }, { spear: 10 }, 'assault')).toBeGreaterThanOrEqual(average({ axe: 30 }, { spear: 10 }, 'raid'));
    expect(average({ axe: 120 }, { spear: 10 }, 'raid') / 120).toBeLessThan(average({ axe: 30 }, { spear: 10 }, 'raid') / 30);
  });
});
