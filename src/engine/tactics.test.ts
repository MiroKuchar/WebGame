import { describe, expect, it } from 'vitest';
import { defaultPlan, type BattlePlan } from '../data/tactics';
import { TRAITS, type TraitId } from '../data/traits';
import { emptyUnits, UNITS, type UnitCounts } from '../data/units';
import { applyAction } from './actions';
import { advise } from './combat/advisor';
import { planEffects } from './combat/modifiers';
import { predictBattle } from './combat/predict';
import { simulateBattle } from './combat/simulate';
import { barbarianTurn, WAR_PARTY_START_HOUR } from './barbarians';
import { estimateDefenders, intelFor } from './intel';
import { newGame } from './newGame';
import { withoutRivals, nextHour, setTime } from './testing';
import { createRng } from './rng';
import type { BattleReport, GameAction, GameState, ScoutReport, Village } from './types';
import { distance, isExplored, travelHours } from './world';

const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });
const run = (state: GameState, action: GameAction): GameState => {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const endTurns = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) s = run(s, nextHour(s));
  return s;
};
const plan = (p: Partial<BattlePlan>, mission: 'raid' | 'assault' = 'assault'): BattlePlan => ({ ...defaultPlan(mission), ...p });
/** A sampler that always returns the same, fully known defenders. */
const known = (troops: UnitCounts, wall = 0) => ({
  sample: () => ({ troops, wall, resources: { timber: 500, clay: 500, ore: 500, grain: 500 } }),
});

function armedGame(troops: Partial<UnitCounts> = {}): GameState {
  const s = withoutRivals(newGame(3));
  const v = s.villages.v1;
  Object.assign(v.buildings, { barracks: 3, stable: 1, granary: 10, warehouse: 10, hall: 5 });
  Object.assign(v.fields, { timber: 6, clay: 6, ore: 6, grain: 20 });
  v.resources = { timber: 9000, clay: 9000, ore: 9000, grain: 9000 };
  v.troops = units(troops);
  return s;
}
const visibleCamps = (s: GameState): Village[] =>
  s.villageOrder
    .map((id) => s.villages[id])
    .filter((v) => v.owner === 'barbarian' && isExplored(s.world, v.x, v.y))
    .sort((a, b) => distance(a, s.villages.v1) - distance(b, s.villages.v1));

// A fair fight: cavalry-heavy attackers against a mixed garrison.
const ATTACKERS = units({ axe: 30, lightCav: 20 });
const DEFENDERS = units({ spear: 40, archer: 25 });

describe('traits', () => {
  it('every camp has 1–3 traits and at least one weakness', () => {
    const s = newGame(21);
    for (const id of s.villageOrder) {
      const v = s.villages[id];
      if (!v.barbarian) continue;
      expect(v.traits.length).toBeGreaterThanOrEqual(1);
      expect(v.traits.length).toBeLessThanOrEqual(3);
      expect(v.traits.some((t) => TRAITS[t].kind === 'weakness')).toBe(true);
    }
  });

  const winWith = (p: BattlePlan, traits: TraitId[]) =>
    predictBattle({ mission: 'assault', attacker: ATTACKERS, plan: p, defenders: known(DEFENDERS, 2), traits }, 400).winChance;

  it.each<[TraitId, Partial<BattlePlan>]>([
    ['weakFlankGate', { approach: 'flank' }],
    ['revellingGarrison', { approach: 'night' }],
    ['lowStores', { approach: 'siege' }],
    ['rottenPalisade', { approach: 'siege' }],
    ['exposedArchers', { opening: 'charge' }],
    ['rashCommander', { opening: 'feint' }],
  ])('exploiting %s raises the win chance', (trait, p) => {
    expect(winWith(plan(p), [trait])).toBeGreaterThan(winWith(plan(p), []));
  });

  it.each<[TraitId, Partial<BattlePlan>]>([
    ['moat', { approach: 'frontal' }],
    ['watchful', { approach: 'flank' }],
    ['bristlingSpears', { opening: 'charge' }],
    ['veterans', {}],
  ])('the strength %s lowers the win chance of the plan it counters', (trait, p) => {
    expect(winWith(plan(p), [trait])).toBeLessThan(winWith(plan(p), []));
  });

  it('only triggers traits the plan touches', () => {
    const e = planEffects(plan({ approach: 'frontal' }), ['weakFlankGate', 'revellingGarrison']);
    expect(e.triggered).toEqual([]);
  });
});

describe('battle rules', () => {
  it('the retreat point limits losses in a losing fight', () => {
    const weak = units({ axe: 20 });
    const strong = units({ spear: 60 });
    const loss = (retreatAt: BattlePlan['retreatAt']) =>
      predictBattle({ mission: 'assault', attacker: weak, plan: plan({ retreatAt }), defenders: known(strong), traits: [] }, 300).attackerLoss.p50;
    expect(loss(0.25)).toBeLessThan(0.5);
    expect(loss(1)).toBe(1);
  });

  it('hidden troops do not fight or die', () => {
    const o = simulateBattle(
      { mission: 'raid', attacker: units({ axe: 5 }), defender: units({ spear: 50 }), wallLevel: 0, effects: planEffects(plan({}, 'raid'), [], 'hide') },
      createRng(1),
    );
    expect(o.result).toBe('undefended');
    expect(o.defenderLosses.spear).toBe(0);
  });
});

describe('prediction', () => {
  it('matches the real simulation within 5 points', () => {
    const p = plan({ approach: 'flank', opening: 'charge' });
    const traits: TraitId[] = ['weakFlankGate'];
    const defenders = units({ spear: 60, archer: 35 });
    const predicted = predictBattle({ mission: 'assault', attacker: ATTACKERS, plan: p, defenders: known(defenders, 2), traits }, 2000, 99).winChance;
    expect(predicted).toBeGreaterThan(0.1);
    expect(predicted).toBeLessThan(0.95);
    const rng = createRng(12345);
    let wins = 0;
    const effects = planEffects(p, traits);
    for (let i = 0; i < 2000; i++) {
      if (simulateBattle({ mission: 'assault', attacker: ATTACKERS, defender: defenders, wallLevel: 2, effects, retreatAt: p.retreatAt }, rng).attackerWon) wins++;
    }
    expect(Math.abs(predicted - wins / 2000)).toBeLessThan(0.05);
  });

  it('poor intel gives wider loss ranges than exact intel', () => {
    const s = armedGame();
    const camp = visibleCamps(s).find((v) => (v.barbarian?.tier ?? 0) >= 1)!;
    camp.barbarian!.tier = 2;
    camp.troops = units({ spear: 75, axe: 30, archer: 30 });
    const army = units({ axe: 125 });
    const rumor = predictBattle({ mission: 'raid', attacker: army, plan: plan({}, 'raid'), defenders: estimateDefenders(s, camp.id), traits: [] }, 400);
    const spread = (q: { p10: number; p90: number }) => q.p90 - q.p10;
    const exact = predictBattle({ mission: 'raid', attacker: army, plan: plan({}, 'raid'), defenders: known(camp.troops, camp.buildings.wall), traits: [] }, 400);
    expect(spread(rumor.attackerLoss)).toBeGreaterThan(spread(exact.attackerLoss));
  });

  it('the Advisor picks the plan that exploits a known weakness', () => {
    const small = units({ axe: 30, lightCav: 10 });
    const advice = advise({ mission: 'assault', attacker: small, defenders: known(DEFENDERS, 2), traits: ['revellingGarrison'] });
    expect(advice.plan.approach).toBe('night');
  });
});

describe('scouting', () => {
  it('enough scouts reveal everything, including traits', () => {
    let s = armedGame({ scout: 50 });
    const camp = visibleCamps(s)[0];
    camp.troops.scout = 5;
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ scout: 50 }), mission: 'scout' });
    s = endTurns(s, travelHours(distance(s.villages.v1, camp), UNITS.scout.speed));
    const report = s.reports[0] as ScoutReport;
    expect(report.kind).toBe('scout');
    expect(report.seen?.tier).toBe(3);
    const intel = intelFor(s, camp.id);
    expect(intel.traitsComplete).toBe(true);
    expect(intel.traits).toEqual(camp.traits);
    expect(intel.troops?.min).toEqual(intel.troops?.max);
  });

  it('too few scouts against a guarded camp learn nothing', () => {
    let s = armedGame({ scout: 2 });
    const camp = visibleCamps(s)[0];
    camp.troops.scout = 5;
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ scout: 2 }), mission: 'scout' });
    s = endTurns(s, travelHours(distance(s.villages.v1, camp), UNITS.scout.speed));
    expect((s.reports[0] as ScoutReport).seen).toBeNull();
    expect(intelFor(s, camp.id).troops).toBeUndefined();
  });

  it('only Pathfinders can scout', () => {
    const s = armedGame({ axe: 5 });
    const r = applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: visibleCamps(s)[0].id, troops: units({ axe: 5 }), mission: 'scout' });
    expect(r.ok).toBe(false);
  });
});

describe('planned attacks', () => {
  it('a battle reveals the traits it triggered and the defenders', () => {
    let s = armedGame({ lightCav: 60 });
    const camp = visibleCamps(s)[0];
    camp.traits = ['weakFlankGate', 'lowStores'];
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ lightCav: 60 }), mission: 'assault', plan: plan({ approach: 'flank' }) });
    s = endTurns(s, travelHours(distance(s.villages.v1, camp), UNITS.lightCav.speed));
    const report = s.reports[0] as BattleReport;
    expect(report.discovered).toEqual(['weakFlankGate']);
    expect(intelFor(s, camp.id).traits).toEqual(['weakFlankGate']);
    expect(intelFor(s, camp.id).traitsComplete).toBe(false);
  });

  it('a siege arrives one turn later', () => {
    const s = armedGame({ axe: 10, ram: 1 });
    const camp = visibleCamps(s)[0];
    const army = units({ axe: 10, ram: 1 });
    const normal = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: army, mission: 'raid' });
    const siege = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: army, mission: 'raid', plan: plan({ approach: 'siege' }, 'raid') });
    expect(siege.movements[0].arriveAt).toBe(normal.movements[0].arriveAt + 1);
    // Without Rams there is no siege.
    const r = applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ axe: 10 }), mission: 'raid', plan: plan({ approach: 'siege' }, 'raid') });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Ram/) });
  });

  it('refuses plans the troops cannot carry out', () => {
    const s = armedGame({ axe: 10 });
    const r = applyAction(s, { type: 'sendArmy', fromId: 'v1', toId: visibleCamps(s)[0].id, troops: units({ axe: 10 }), mission: 'raid', plan: plan({ approach: 'flank' }, 'raid') });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/Mounted/) });
  });
});

describe('war parties and defense', () => {
  it('a camp with a grudge sends a war party, and a watchtower spots it', () => {
    let s = armedGame({ spear: 30 });
    setTime(s, WAR_PARTY_START_HOUR);
    s.villages.v1.buildings.watchtower = 9; // 4 turns of warning
    const camp = visibleCamps(s)[0];
    camp.barbarian!.grudge = 100;
    camp.troops = units({ axe: 20 });
    // A party sets out with a 25% chance per turn at most: try a few turns.
    for (let i = 1; i < 40 && !s.movements.some((m) => m.homeId === camp.id); i++) barbarianTurn(s, createRng(i));
    const party = s.movements.find((m) => m.homeId === camp.id);
    expect(party?.toId).toBe('v1');
    expect(camp.troops.axe).toBeLessThan(20);

    s = endTurns(s, 1);
    expect(s.movements.find((m) => m.homeId === camp.id)?.spotted).toBe(true);
    expect(s.log.some((e) => e.text.startsWith('Watchtower'))).toBe(true);
  });

  it('the Evacuate doctrine protects most of the stores', () => {
    const lootWith = (doctrine: 'hold' | 'evacuate') => {
      let s = armedGame();
      s.villages.v1.doctrine = doctrine;
      s.villages.v1.resources = { timber: 500, clay: 500, ore: 500, grain: 500 };
      const camp = visibleCamps(s)[0];
      s.movements.push({
        id: 'mX', kind: 'raid', plan: defaultPlan('raid'), homeId: camp.id, fromId: camp.id, toId: 'v1',
        troops: units({ axe: 40 }), loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 1,
      });
      s = endTurns(s, 1);
      const r = s.reports.find((x) => x.kind === 'battle') as BattleReport;
      return r.loot.timber + r.loot.clay + r.loot.ore + r.loot.grain;
    };
    expect(lootWith('evacuate')).toBeLessThan(lootWith('hold'));
  });
});
