import { zeroResources } from '../data/resources';
import { defaultPlan } from '../data/tactics';
import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, PERSONALITIES } from '../data/tribes';
import { emptyUnits, type UnitCounts } from '../data/units';
import { advance, aiSupply, believed, campGarrison, defendVillages, defensiveCount, farmCamps, nukeReadiness, planConquest, planOf, planStrike, reviewPlan, scoutRivals, trimWorldReports } from './drills';
import { FARM_ODDS, FARM_SHARE, OBSERVER_MAX_MINOR, SIGHTING_FRESH } from '../data/rules';
import { attackStrength, ownedTroops, totalUnits } from './army';
import { applyAction } from './actions';
import { defensePower } from './battle';
import { villagesOf } from './world';
import { newGame } from './newGame';
import { nextHour, setTime } from './testing';
import type { BattleReport, ClanPlan, GameState, Report, Tribe, TribeId, Village } from './types';
import { storageCaps } from './village';

const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });

/** Which way along x the land goes on. */
const inland = (s: GameState, v: Village): number => (v.x > s.world.width / 2 ? -1 : 1);

/** An observed world with a warlike clan `a` whose nearest rival `b` lives 8 tiles away; everyone else is asleep. */
function twoClans(seed = 4, difficulty: 'easy' | 'normal' | 'hard' = 'normal') {
  const s = setTime(newGame(seed, difficulty, 'norse', { observer: true }), 40);
  const [ta, tb] = s.tribeOrder.slice(0, 2).map((id) => s.tribes[id]);
  s.alliances = {};
  for (const id of s.tribeOrder) s.tribes[id].alliance = undefined;
  ta.personality = 'aggressor';
  tb.personality = 'builder';
  // Sworn enemies, so no alliance ever takes in both.
  ta.attitude = { [tb.id]: -80 };
  tb.attitude = { [ta.id]: -80 };
  const a = villagesOf(s, ta.id)[0];
  const b = villagesOf(s, tb.id)[0];
  // Towards the middle, as a clan may start at the very edge.
  b.x = a.x + 8 * inland(s, a);
  b.y = a.y;
  // Out of everyone's way: the other clans swear pacts with these two.
  for (const id of s.tribeOrder) for (const o of [ta.id, tb.id]) if (id !== ta.id && id !== tb.id) s.pacts.push({ a: o, b: id, until: 9999 });
  const plan = planOf(ta);
  plan.phase = 'buildup';
  return { s, ta, tb, a, b, plan, def: PERSONALITIES.aggressor };
}

/** Hands a barbarian village to a clan, next to its capital. */
function secondVillage(s: GameState, owner: TribeId, near: Village, dx: number): Village {
  const v = s.villageOrder.map((id) => s.villages[id]).find((c) => c.barbarian && !c.relic && c.barbarian.tier === 1)!;
  v.owner = owner;
  v.barbarian = undefined;
  v.x = near.x + dx * inland(s, near);
  v.y = near.y + (near.y > s.world.height / 2 ? -2 : 2);
  v.troops = units({});
  v.fields = { ...near.fields };
  return v;
}

const see = (s: GameState, plan: ClanPlan, t: Village, at = s.time) => {
  plan.sightings[t.id] = { at, troops: { ...t.troops }, wall: t.buildings.wall, loyalty: t.loyalty, resources: { ...t.resources }, buildings: { ...t.buildings } };
};
const from = (s: GameState, v: Village, kind: string) => s.movements.filter((m) => m.homeId === v.id && m.kind === kind);

describe('a clan plans its game', () => {
  it('gives villages jobs by its nature, and keeps them', () => {
    expect([1, 2, 3, 4, 7].map((n) => defensiveCount(n, PERSONALITIES.aggressor))).toEqual([0, 0, 1, 1, 2]);
    expect([1, 2, 3, 4].map((n) => defensiveCount(n, PERSONALITIES.builder))).toEqual([0, 1, 2, 2]);
    const { s, ta, a, plan, def } = twoClans();
    reviewPlan(s, ta, def);
    expect(plan.roles[a.id]).toBe('hybrid');
    secondVillage(s, ta.id, a, 3);
    secondVillage(s, ta.id, a, -3);
    reviewPlan(s, ta, def);
    const roles = { ...plan.roles };
    expect(Object.values(roles).sort()).toEqual(['defense', 'offense', 'offense']);
    setTime(s, 60);
    reviewPlan(s, ta, def);
    expect(plan.roles).toEqual(roles);
  });

  it('moves through the phases in order and never back', () => {
    const { s, ta, a, plan, def } = twoClans();
    const order = ['opening', 'farming', 'buildup', 'expansion'];
    plan.phase = 'opening';
    a.fields = { timber: 2, clay: 2, ore: 2, grain: 2 };
    reviewPlan(s, ta, def);
    expect(plan.phase).toBe('opening');
    a.fields = { timber: 12, clay: 12, ore: 12, grain: 12 };
    Object.assign(a.buildings, { barracks: 5, stable: 2, smithy: 1 });
    setTime(s, 50);
    reviewPlan(s, ta, def);
    expect(plan.phase).toBe('buildup');
    a.fields = { timber: 2, clay: 2, ore: 2, grain: 2 };
    setTime(s, 60);
    reviewPlan(s, ta, def);
    expect(order.indexOf(plan.phase)).toBe(2);
  });
});

describe('farming', () => {
  it('sends parties that outnumber the guard, but keeps most of an attack army at home', () => {
    const { s, a } = twoClans();
    a.troops = units({ lightCav: 120, axe: 200 });
    const sent = farmCamps(s, a);
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThanOrEqual(DIFFICULTIES.normal.farmGroups);
    const raids = from(s, a, 'raid');
    for (const m of raids) {
      const camp = s.villages[m.toId];
      expect(camp.owner).toBe('barbarian');
      expect(attackStrength(m.troops)).toBeGreaterThanOrEqual(FARM_ODDS * defensePower(campGarrison(s, a.owner, camp), m.troops, 0));
    }
    expect(raids.reduce((n, m) => n + m.troops.lightCav, 0)).toBeLessThanOrEqual(120 * FARM_SHARE);
    expect(raids.reduce((n, m) => n + m.troops.axe, 0)).toBeLessThanOrEqual(200 * FARM_SHARE);
    // One party per camp at a time, and never a Scout.
    expect(new Set(raids.map((m) => m.toId)).size).toBe(raids.length);
    expect(from(s, a, 'scout')).toHaveLength(0);
  });

  it('leaves a camp alone after a raid that cost more than it brought', () => {
    const { s, a, plan } = twoClans();
    a.troops = units({ lightCav: 60 });
    farmCamps(s, a);
    const camps = from(s, a, 'raid').map((m) => m.toId);
    s.movements = [];
    a.troops = units({ lightCav: 60 });
    for (const id of camps) plan.farms[id] = { hitAt: 0, left: 5000, restUntil: s.time + 5 };
    farmCamps(s, a);
    for (const m of from(s, a, 'raid')) expect(camps).not.toContain(m.toId);
  });

  it('farming pays for the troops it costs', () => {
    const s = newGame(3, 'normal', 'norse', { observer: true });
    advance(s, 150);
    const raids = s.reports.filter((r): r is BattleReport => r.kind === 'battle' && r.mission === 'raid' && r.defenderOwner === 'barbarian');
    expect(raids.length).toBeGreaterThan(50);
    expect(raids.filter((r) => r.attackerWon).length / raids.length).toBeGreaterThan(0.95);
  });
});

describe('scouting and strikes', () => {
  it('scouts a rival first, and does not strike what it has not seen', () => {
    const { s, ta, a, b, plan, def } = twoClans();
    a.troops = units({ axe: 1250, lightCav: 300, scout: 50 });
    expect(planStrike(s, ta, def)).toBeNull();
    scoutRivals(s, ta, def);
    const [m] = from(s, a, 'scout');
    expect(m.toId).toBe(b.id);
    expect(m.troops.scout).toBeGreaterThanOrEqual(4);
    // Nor on old news.
    see(s, plan, b, s.time - SIGHTING_FRESH - 1);
    expect(planStrike(s, ta, def)).toBeNull();
  });

  it('scouts bring the clan its own knowledge, not the player', () => {
    const { s, ta, a, b, plan, def } = twoClans();
    b.troops = units({ spear: 150 });
    a.troops = units({ axe: 1250, scout: 50 });
    scoutRivals(s, ta, def);
    advance(s, s.time + 4);
    expect(plan.sightings[b.id]).toBeDefined();
    expect(s.intel[b.id]).toBeUndefined();
    expect(s.reports.some((r) => r.kind === 'scout' && r.targetVillageId === b.id)).toBe(true);
  });

  it('strikes with the whole attack army once the target is seen to be weak', () => {
    const { s, ta, a, b, plan, def } = twoClans();
    a.troops = units({ axe: 1250, lightCav: 300, spear: 200, scout: 50 });
    b.troops = units({ spear: 100 });
    see(s, plan, b);
    expect(nukeReadiness(s, a, 'hybrid')).toBeGreaterThan(1);
    expect(planStrike(s, ta, def)?.id).toBe(b.id);
    const [m] = from(s, a, 'assault');
    expect(m.troops).toEqual(units({ axe: 1250, lightCav: 300 }));
    expect(a.troops.spear).toBe(200);
  });

  it('sends nothing against a village that is too strong, or with an army half built', () => {
    const { s, ta, a, b, plan, def } = twoClans();
    a.troops = units({ axe: 1250, lightCav: 300 });
    b.troops = units({ spear: 2000, sword: 3000, archer: 2000 });
    see(s, plan, b);
    expect(planStrike(s, ta, def)).toBeNull();
    b.troops = units({});
    see(s, plan, b);
    a.troops = units({ axe: 100 });
    expect(planStrike(s, ta, def)).toBeNull();
    expect(s.movements).toHaveLength(0);
  });

  it('goes by what it saw: defenders who arrived since are a surprise', () => {
    const { s, ta, a, b, plan, def } = twoClans();
    a.troops = units({ axe: 1250, lightCav: 300 });
    b.troops = units({ spear: 50 });
    see(s, plan, b);
    b.troops = units({ spear: 2500, sword: 2500 });
    expect(believed(s, ta.id, b)!.troops.spear).toBe(50);
    expect(planStrike(s, ta, def)?.id).toBe(b.id);
  });

  it('on Easy, commits only part of its army against the player', () => {
    const s = setTime(newGame(4, 'easy'), DIFFICULTIES.easy.peaceHours);
    const t: Tribe = s.tribes[s.tribeOrder[0]];
    t.personality = 'aggressor';
    t.attitude.player = -80;
    const cap = villagesOf(s, t.id)[0];
    cap.x = s.villages.v1.x + 8 * inland(s, s.villages.v1);
    cap.y = s.villages.v1.y;
    cap.troops = units({ axe: 1500 });
    const plan = planOf(t);
    see(s, plan, s.villages.v1);
    expect(planStrike(s, t, PERSONALITIES.aggressor)?.id).toBe('v1');
    expect(from(s, cap, 'assault')[0].troops.axe).toBe(900);
  });
});

describe('joint strikes', () => {
  it('two armies join when neither is enough alone, and land minutes apart', () => {
    const { s, ta, a, b, plan, def } = twoClans();
    const a2 = secondVillage(s, ta.id, a, 3);
    plan.roles = { [a.id]: 'offense', [a2.id]: 'offense' };
    plan.plannedAt = s.time;
    a.troops = units({ axe: 1300 });
    a2.troops = units({ axe: 1300 });
    b.troops = units({ sword: 850 });
    b.buildings.wall = 0;
    see(s, plan, b);
    expect(planStrike(s, ta, def)?.id).toBe(b.id);
    const op = plan.operation!;
    expect(op.waves).toHaveLength(2);
    expect(new Set(op.waves.map((w) => w.villageId)).size).toBe(2);
    expect(op.waves[1].landAt - op.waves[0].landAt).toBeCloseTo(0.05);
    const landAt = op.waves.map((w) => w.landAt);
    advance(s, landAt[1] + 0.01);
    const hits = s.reports.filter((r): r is BattleReport => r.kind === 'battle' && r.attackerOwner === ta.id && r.defenderVillageId === b.id);
    expect(hits.map((r) => r.wave?.n)).toEqual([1, 2]);
    hits.forEach((r, i) => expect(r.at).toBeCloseTo(landAt[i], 5));
  });

  it('a Noble train follows a clearing army and takes the village', () => {
    const { s, ta, a, b, plan, def } = twoClans();
    a.troops = units({ axe: 1750, lightCav: 300, noble: 2 });
    b.troops = units({ spear: 75 });
    b.loyalty = 30;
    b.buildings.wall = 0;
    see(s, plan, b);
    expect(planConquest(s, ta, def)).toBe(true);
    const op = plan.operation!;
    expect(op.targetId).toBe(b.id);
    expect(op.waves.map((w) => w.kind)).toEqual(['clear', 'noble', 'noble']);
    expect([...op.waves].map((w) => w.landAt)).toEqual([...op.waves].map((w) => w.landAt).sort((x, y) => x - y));
    advance(s, op.landAt + 2);
    expect(s.villages[b.id].owner).toBe(ta.id);
    // Nobody marches on a village that is already theirs, and the strike is over.
    expect(plan.operation).toBeUndefined();
  });

  it('is called off when a pact is sworn before the armies set out', () => {
    const { s, ta, tb, a, b, plan, def } = twoClans();
    a.troops = units({ axe: 1750, lightCav: 300, noble: 1 });
    b.troops = units({ spear: 75 });
    see(s, plan, b);
    expect(planConquest(s, ta, def)).toBe(true);
    const waiting = plan.operation!.waves.filter((w) => !w.sent).length;
    expect(waiting).toBeGreaterThan(0);
    s.pacts.push({ a: ta.id, b: tb.id, until: 9999 });
    advance(s, s.time + 6);
    expect(plan.operation).toBeUndefined();
    expect(s.reports.some((r) => r.kind === 'battle' && r.attackerOwner === ta.id && r.defenderOwner === tb.id)).toBe(false);
  });
});

describe('defence', () => {
  it('neighbours lend defenders to a threatened village and get them back', () => {
    const { s, ta, tb, a, b, plan } = twoClans();
    const a2 = secondVillage(s, ta.id, a, 1);
    plan.roles = { [a.id]: 'offense', [a2.id]: 'defense' };
    plan.plannedAt = s.time;
    a.buildings.watchtower = 9;
    a.troops = units({ spear: 5 });
    a2.troops = units({ spear: 200, archer: 200 });
    s.movements.push({
      id: 'mX', kind: 'raid', homeId: b.id, fromId: b.id, toId: a.id, troops: units({ axe: 150 }),
      loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: s.time, arriveAt: s.time + 3,
    });
    defendVillages(s, ta);
    expect(plan.loans).toEqual([{ fromId: a2.id, toId: a.id, troops: units({ spear: 100, archer: 100 }), until: s.time + 5 }]);
    expect(from(s, a2, 'reinforce')[0].arriveAt).toBeLessThan(s.time + 3);
    // The danger passes: whoever is left goes home.
    s.movements = [];
    a.troops = units({ spear: 80, archer: 90 });
    setTime(s, s.time + 6);
    defendVillages(s, ta);
    expect(plan.loans).toHaveLength(0);
    expect(from(s, a, 'reinforce')[0]).toMatchObject({ toId: a2.id, troops: units({ spear: 80, archer: 90 }) });
    expect(s.tribes[tb.id].fallen).toBeUndefined();
  });

  it('an attack army that cannot hold leaves before the blow falls', () => {
    const { s, ta, a, b, plan } = twoClans();
    const a2 = secondVillage(s, ta.id, a, 5);
    plan.roles = { [a.id]: 'offense', [a2.id]: 'offense' };
    a.buildings.watchtower = 9;
    a.buildings.wall = 0;
    a.troops = units({ axe: 60 });
    s.movements.push({
      id: 'mX', kind: 'assault', homeId: b.id, fromId: b.id, toId: a.id, troops: units({ axe: 400 }),
      loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: s.time, arriveAt: s.time + 1,
    });
    defendVillages(s, ta);
    expect(totalUnits(a.troops)).toBe(0);
    expect(from(s, a, 'reinforce')[0].toId).toBe(a2.id);
    expect(plan.loans[0].troops.axe).toBe(60);
  });
});

describe('the player and rival Scouts', () => {
  it('sees them only with Scouts or a Watchtower, and never learns what they saw', () => {
    for (const watch of [0, 2]) {
      let s = newGame(4);
      const cap = villagesOf(s, s.tribeOrder[0])[0];
      s.villages.v1.troops = units({});
      s.villages.v1.buildings.watchtower = watch;
      s.movements.push({
        id: 'mX', kind: 'scout', homeId: cap.id, fromId: cap.id, toId: 'v1', troops: units({ scout: 6 }),
        loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 0.5,
      });
      const r = applyAction(s, nextHour(s));
      if (!r.ok) throw new Error(r.error);
      s = r.state;
      const reports = s.reports.filter((x) => x.kind === 'scout');
      expect(reports).toHaveLength(watch ? 1 : 0);
      if (reports[0]?.kind === 'scout') expect(reports[0].seen).toBeNull();
      expect(s.log.some((e) => e.text.startsWith('Scouts of'))).toBe(watch > 0);
      expect(s.tribes[s.tribeOrder[0]].ai!.sightings.v1).toBeDefined();
      expect(s.intel.v1).toBeUndefined();
    }
  });

  it('saved games from before clans had plans go on', () => {
    const s = newGame(4);
    for (const id of s.tribeOrder) delete s.tribes[id].ai;
    advance(s, 3);
    expect(s.tribeOrder.every((id) => s.tribes[id].ai)).toBe(true);
    expect(ownedTroops(s, s.villages.v1)).toBeDefined();
  });
});

describe('supply and reports', () => {
  it('a grown village sends carts to a younger one of its clan, never more than fits', () => {
    const { s, ta, a, b } = twoClans();
    b.owner = ta.id;
    a.fields = { timber: 15, clay: 15, ore: 15, grain: 15 };
    a.buildings.market = 8;
    a.buildings.warehouse = a.buildings.granary = 12;
    a.resources = { timber: 9000, clay: 9000, ore: 9000, grain: 9000 };
    b.fields = { timber: 3, clay: 3, ore: 3, grain: 3 };
    b.buildings.warehouse = b.buildings.granary = 5;
    b.resources = { timber: 0, clay: 0, ore: 0, grain: 0 };
    aiSupply(s, ta.id);
    const carts = s.movements.filter((m) => m.kind === 'trade' && m.homeId === a.id && m.toId === b.id);
    expect(carts).toHaveLength(1);
    expect(carts[0].loot.timber).toBeGreaterThan(0);
    expect(carts[0].loot.timber).toBeLessThanOrEqual(storageCaps(b).timber);
    expect(a.resources.timber).toBe(9000 - carts[0].loot.timber);
    expect(s.movements.some((m) => m.kind === 'trade' && m.homeId === b.id)).toBe(false);
  });

  it('farming and scouting never push the wars out of an observed world', () => {
    const s = newGame(7, 'normal', 'norse', { observer: true });
    const [x, y] = s.tribeOrder.map((id) => villagesOf(s, id)[0]);
    const camp = s.villageOrder.map((id) => s.villages[id]).find((v) => v.barbarian)!;
    const battle = (id: string, target: Village, mission: 'raid' | 'assault'): Report => ({
      kind: 'battle', id, at: 0, mission, plan: defaultPlan(mission), doctrine: 'hold', result: 'defendersRouted', rounds: [], triggered: [], discovered: [], morale: 1, captured: false,
      attackerVillageId: x.id, defenderVillageId: target.id, attackerOwner: x.owner, defenderOwner: target.owner, attackerTroops: units({ axe: 9 }), attackerLosses: units({}),
      defenderTroops: units({}), defenderLosses: units({}), wallLevel: 0, attackPower: 1, defensePower: 1, luck: 0, attackerWon: true, loot: zeroResources(), read: true,
    });
    const isWar = (r: Report) => r.kind === 'battle' && r.defenderOwner === y.owner;
    s.reports = [
      battle('r1', y, 'assault'),
      ...Array.from({ length: 900 }, (_, i): Report => (i % 2 ? battle(`f${i}`, camp, 'raid') : { kind: 'scout', id: `s${i}`, at: 0, attackerVillageId: x.id, targetVillageId: y.id, sent: 5, lost: 5, seen: null, read: true })),
      battle('r2', y, 'assault'),
    ];
    trimWorldReports(s);
    const kept = s.reports;
    expect(kept.filter(isWar)).toHaveLength(2);
    expect(kept[0].id).toBe('r1');
    expect(kept.filter((r) => r.kind === 'battle' && !isWar(r))).toHaveLength(OBSERVER_MAX_MINOR);
    expect(kept.filter((r) => r.kind === 'scout')).toHaveLength(OBSERVER_MAX_MINOR);
  });
});
