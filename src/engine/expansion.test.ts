import { FIELD_PRODUCTION } from '../data/fields';
import { describe, expect, it } from 'vitest';
import { EXCHANGE_RATE, MERCHANT_SPEED } from '../data/buildings';
import { defaultPlan } from '../data/tactics';
import { emptyUnits, UNITS, type UnitCounts } from '../data/units';
import { applyAction } from './actions';
import { freeExpansionSlots, ownedTroops } from './army';
import { predictBattle } from './combat/predict';
import { LOYALTY_REGEN, morale, UNREST_TURNS } from './conquest';
import { estimateLoyalty } from './intel';
import { newGame } from './newGame';
import { withoutRivals } from './testing';
import type { BattleReport, GameAction, GameState, Village } from './types';
import { playerVillages, storageCaps } from './village';
import { distance, isExplored, travelTurns } from './world';

const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });
const run = (state: GameState, action: GameAction): GameState => {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const endTurns = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) s = run(s, { type: 'endTurn' });
  return s;
};

function richGame(troops: Partial<UnitCounts> = {}): GameState {
  const s = withoutRivals(newGame(8));
  const v = s.villages.v1;
  Object.assign(v.buildings, { hall: 8, barracks: 3, stable: 1, lodge: 1, market: 3, warehouse: 12, granary: 12 });
  Object.assign(v.fields, { timber: 10, clay: 10, ore: 10, grain: 20 });
  v.resources = { timber: 12000, clay: 12000, ore: 12000, grain: 12000 };
  v.troops = units(troops);
  return s;
}
const nearestCamp = (s: GameState): Village =>
  s.villageOrder
    .map((id) => s.villages[id])
    .filter((v) => v.owner === 'barbarian' && !v.oasis && !v.relic && isExplored(s.world, v.x, v.y))
    .sort((a, b) => distance(a, s.villages.v1) - distance(b, s.villages.v1))[0];
const travelOf = (s: GameState, to: Village, speed: number) => travelTurns(distance(s.villages.v1, to), speed);

/** Gives the player a second village by flipping the nearest camp. */
function withSecondVillage(s: GameState): Village {
  const c = nearestCamp(s);
  c.owner = 'player';
  c.barbarian = undefined;
  c.troops = emptyUnits();
  return c;
}

describe('expansion slots and Nobles', () => {
  it('Nobles need a free expansion slot', () => {
    let s = richGame();
    expect(freeExpansionSlots(s)).toBe(1);
    expect(applyAction(s, { type: 'train', villageId: 'v1', unitId: 'noble', count: 2 }).ok).toBe(false);
    s = run(s, { type: 'train', villageId: 'v1', unitId: 'noble', count: 1 });
    expect(freeExpansionSlots(s)).toBe(0);
    s.villages.v1.buildings.lodge = 5;
    expect(freeExpansionSlots(s)).toBe(1);
  });

  it('Nobles cannot join raids', () => {
    const s = richGame({ noble: 1, axe: 10 });
    const r = applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: nearestCamp(s).id, troops: units({ noble: 1, axe: 10 }), mission: 'raid' });
    expect(r).toMatchObject({ ok: false, error: 'Nobles only join assaults' });
  });
});

describe('conquest', () => {
  it('a won assault with Nobles lowers loyalty, which recovers over time', () => {
    let s = richGame({ noble: 1, lightCav: 40 });
    const camp = nearestCamp(s);
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ noble: 1, lightCav: 40 }), mission: 'assault' });
    s = endTurns(s, travelOf(s, camp, UNITS.noble.speed));
    const r = s.reports.find((x) => x.kind === 'battle') as BattleReport;
    expect(r.attackerWon).toBe(true);
    expect(r.loyalty!.before).toBe(100);
    expect(r.loyalty!.after).toBeLessThanOrEqual(80);
    expect(r.loyalty!.after).toBeGreaterThanOrEqual(65);
    expect(r.captured).toBe(false);
    // Unrest: no recovery for UNREST_TURNS turns (counting the turn of the battle), then 3 a turn.
    expect(s.villages[camp.id].loyalty).toBe(r.loyalty!.after);
    expect(estimateLoyalty(s, camp.id, UNREST_TURNS - 1)).toBe(r.loyalty!.after);
    s = endTurns(s, UNREST_TURNS - 1);
    expect(s.villages[camp.id].loyalty).toBe(r.loyalty!.after);
    s = endTurns(s, 2);
    expect(s.villages[camp.id].loyalty).toBe(Math.min(100, r.loyalty!.after + 2 * LOYALTY_REGEN));
    expect(estimateLoyalty(s, camp.id)).toBe(s.villages[camp.id].loyalty);
  });

  it('at 0 loyalty the village joins the tribe and the army garrisons it', () => {
    let s = richGame({ noble: 1, lightCav: 40 });
    const camp = nearestCamp(s);
    camp.loyalty = 15;
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ noble: 1, lightCav: 40 }), mission: 'assault' });
    s = endTurns(s, travelOf(s, camp, UNITS.noble.speed));
    const v = s.villages[camp.id];
    expect(v.owner).toBe('player');
    expect(v.barbarian).toBeUndefined();
    expect(v.troops.noble).toBe(0);
    expect(v.troops.lightCav).toBeGreaterThan(30);
    expect(v.loyalty).toBe(25 + LOYALTY_REGEN);
    expect(playerVillages(s)).toHaveLength(2);
    expect(s.movements.filter((m) => m.homeId === 'v1')).toHaveLength(0);
    expect(s.log.some((e) => e.kind === 'conquest')).toBe(true);
    // The Noble is used up, so its slot now holds the village.
    expect(freeExpansionSlots(s)).toBe(0);
  });

  it('the forecast shows the chance to capture', () => {
    const known = { sample: () => ({ troops: units({ spear: 3 }), wall: 0, resources: { timber: 0, clay: 0, ore: 0, grain: 0 } }) };
    const base = { mission: 'assault' as const, plan: defaultPlan('assault'), defenders: known, traits: [] };
    expect(predictBattle({ ...base, attacker: units({ lightCav: 30, noble: 2 }), loyalty: 40 }).captureChance).toBeGreaterThan(0.9);
    expect(predictBattle({ ...base, attacker: units({ lightCav: 30, noble: 1 }), loyalty: 100 }).captureChance).toBe(0);
    expect(predictBattle({ ...base, attacker: units({ lightCav: 30 }), loyalty: 1 }).captureChance).toBe(0);
  });

  it('morale shields small realms from big ones, but never barbarians', () => {
    expect(morale(1000, 100, 'player')).toBeCloseTo(0.37);
    expect(morale(100, 1000, 'player')).toBe(1);
    expect(morale(1000, 10, 'barbarian')).toBe(1);
  });
});

describe('several villages', () => {
  it('reinforcements join the other village, which then feeds them', () => {
    let s = richGame({ spear: 20 });
    const second = withSecondVillage(s);
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: second.id, troops: units({ spear: 20 }), mission: 'reinforce' });
    s = endTurns(s, travelOf(s, second, UNITS.spear.speed));
    expect(s.villages[second.id].troops.spear).toBe(20);
    expect(ownedTroops(s, s.villages.v1).spear).toBe(0);
  });

  it('you cannot attack your own village or reinforce a camp', () => {
    const s = richGame({ spear: 5 });
    const second = withSecondVillage(s);
    expect(applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: second.id, troops: units({ spear: 5 }), mission: 'raid' }).ok).toBe(false);
    const camp = nearestCamp(s);
    expect(applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ spear: 5 }), mission: 'reinforce' }).ok).toBe(false);
  });

  it('merchants carry goods to another village and come back', () => {
    let s = richGame();
    const second = withSecondVillage(s);
    second.resources = { timber: 0, clay: 0, ore: 0, grain: 0 };
    const goods = { timber: 600, clay: 400, ore: 0, grain: 0 }; // 1000 → 2 merchants
    s = run(s, { type: 'sendResources', fromId: 'v1', toId: second.id, resources: goods });
    expect(s.villages.v1.resources.timber).toBe(12000 - 600);
    expect(applyAction(s, { type: 'sendResources', fromId: 'v1', toId: second.id, resources: { ...goods, timber: 1000 } }).ok).toBe(false);
    const travel = travelTurns(distance(s.villages.v1, second), MERCHANT_SPEED);
    s = endTurns(s, travel);
    expect(s.villages[second.id].resources.timber).toBeGreaterThanOrEqual(600);
    expect(s.movements.some((m) => m.merchants && m.kind === 'return')).toBe(true);
    s = endTurns(s, travel);
    expect(s.movements).toHaveLength(0);
  });

  it('goods that do not fit come back with the merchants', () => {
    let s = richGame();
    s.turn = 31; // summer: no seasonal change to wood
    const second = withSecondVillage(s);
    const cap = storageCaps(second).timber;
    second.resources = { timber: cap - 100, clay: 0, ore: 0, grain: 0 };
    s = run(s, { type: 'sendResources', fromId: 'v1', toId: second.id, resources: { timber: 500, clay: 0, ore: 0, grain: 0 } });
    const after = s.villages.v1.resources.timber;
    Object.assign(s.villages.v1.fields, { timber: 0, clay: 0, ore: 0, grain: 20 });
    const travel = travelTurns(distance(s.villages.v1, second), MERCHANT_SPEED);
    s = endTurns(s, travel);
    expect(s.villages[second.id].resources.timber).toBe(cap);
    s = endTurns(s, travel);
    expect(s.villages.v1.resources.timber).toBe(after + 400 + FIELD_PRODUCTION[0] * 2 * travel);
  });

  it('traders swap resources at a loss, up to a limit per turn', () => {
    let s = richGame();
    s = run(s, { type: 'exchange', villageId: 'v1', give: 'timber', get: 'ore', amount: 1000 });
    expect(s.villages.v1.resources.timber).toBe(11000);
    expect(s.villages.v1.resources.ore).toBe(12000 + 1000 * EXCHANGE_RATE);
    expect(applyAction(s, { type: 'exchange', villageId: 'v1', give: 'timber', get: 'ore', amount: 600 }).ok).toBe(false); // 1500 / turn at level 3
    s = endTurns(s, 1);
    expect(applyAction(s, { type: 'exchange', villageId: 'v1', give: 'timber', get: 'ore', amount: 1500 }).ok).toBe(true);
  });
});

describe('captured camps', () => {
  it('a war party from a camp disbands when the camp is captured', () => {
    let s = richGame({ noble: 1, lightCav: 40 });
    const camp = nearestCamp(s);
    camp.loyalty = 10;
    s.movements.push({
      id: 'mWP', kind: 'raid', plan: defaultPlan('raid'), homeId: camp.id, fromId: camp.id, toId: 'v1',
      troops: units({ axe: 3 }), loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departTurn: 1, arriveTurn: 50,
    });
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ noble: 1, lightCav: 40 }), mission: 'assault' });
    s = endTurns(s, travelOf(s, camp, UNITS.noble.speed));
    expect(s.villages[camp.id].owner).toBe('player');
    expect(s.movements.find((m) => m.id === 'mWP')).toBeUndefined();
  });
});

describe('loyalty estimate', () => {
  it('projects recovery until the army arrives', async () => {
    const { estimateLoyalty } = await import('./intel');
    const s = newGame(8);
    s.intel.b1 = { traits: [], traitsComplete: false, loyalty: { turn: s.turn - 2, value: 30 } };
    expect(estimateLoyalty(s, 'b1')).toBe(30 + 2 * LOYALTY_REGEN);
    expect(estimateLoyalty(s, 'b1', 3)).toBe(30 + 4 * LOYALTY_REGEN);
    expect(estimateLoyalty(s, 'b2')).toBe(100);
  });

  it('matches what a Noble really meets on arrival', () => {
    let s = richGame({ noble: 1, lightCav: 40 });
    const camp = nearestCamp(s);
    camp.loyalty = 50;
    s.intel[camp.id] = { traits: [], traitsComplete: false, loyalty: { turn: s.turn, value: 50 } };
    const travel = travelOf(s, camp, UNITS.noble.speed);
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ noble: 1, lightCav: 40 }), mission: 'assault' });
    s = endTurns(s, travel);
    const r = s.reports.find((x) => x.kind === 'battle') as BattleReport;
    expect(r.loyalty!.before).toBe(Math.min(100, 50 + LOYALTY_REGEN * (travel - 1)));
  });
});
