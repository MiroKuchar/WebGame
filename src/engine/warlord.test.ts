import { describe, expect, it } from 'vitest';
import { fieldOutput } from '../data/fields';
import { defaultPlan } from '../data/tactics';
import { emptyUnits, type UnitCounts } from '../data/units';
import { seasonOf } from '../data/seasons';
import { MIN_HEALTH_TO_LEAD, POINTS_PER_LEVEL, xpToNext } from '../data/warlord';
import { applyAction } from './actions';
import { applyLeader, planEffects } from './combat/modifiers';
import { checkSend } from './movement';
import { newGame } from './newGame';
import { OASIS_QUIET_HOURS, OASIS_RANGE } from './oasis';
import { withoutRivals, nextHour } from './testing';
import type { BattleReport, GameAction, GameEvent, GameState, Village } from './types';
import { grossProduction, netProduction } from './village';
import { leaderBonus, xpForKills } from './warlord';
import { distance, reveal, travelHours } from './world';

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
const battles = (s: GameState) => s.reports.filter((r) => r.kind === 'battle') as BattleReport[];

function game(troops: Partial<UnitCounts> = {}): GameState {
  const s = withoutRivals(newGame(12));
  const v = s.villages.v1;
  Object.assign(v.buildings, { hall: 5, barracks: 3, stable: 1, warehouse: 10, granary: 10 });
  Object.assign(v.fields, { timber: 6, clay: 6, ore: 6, grain: 20 });
  v.resources = { timber: 5000, clay: 5000, ore: 5000, grain: 5000 };
  v.troops = units(troops);
  return s;
}
const nearestCamp = (s: GameState): Village =>
  Object.values(s.villages)
    .filter((v) => v.barbarian && v.barbarian.tier === 1)
    .sort((a, b) => distance(a, s.villages.v1) - distance(b, s.villages.v1))[0];
const nearestOasis = (s: GameState): Village =>
  Object.values(s.villages)
    .filter((v) => v.oasis)
    .sort((a, b) => distance(a, s.villages.v1) - distance(b, s.villages.v1))[0];

describe('the Hero', () => {
  it('starts at home, level 1, with points to spend', () => {
    const s = newGame(12);
    expect(s.warlord).toMatchObject({ level: 1, health: 100, homeId: 'v1', away: false, points: 3 });
    const t = run(s, { type: 'spendPoint', stat: 'might' });
    expect(t.warlord.stats.might).toBe(1);
    expect(t.warlord.points).toBe(2);
  });

  it('leads an army: it marches with it, boosts its attack and comes home with it', () => {
    const camp = nearestCamp(game());
    const attack = (lead: boolean) => {
      let s = game({ axe: 20 });
      s.warlord.stats.might = 20;
      s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ axe: 20 }), mission: 'raid', warlord: lead });
      if (lead) {
        expect(s.warlord.away).toBe(true);
        expect(checkSend(s, 'v1', camp.id, units({ axe: 1 }), 'raid', undefined, true).ok).toBe(false);
      }
      for (let i = 0; i < 20 && (s.warlord.away || battles(s).length === 0); i++) s = run(s, nextHour(s));
      return s;
    };
    const led = attack(true);
    const alone = attack(false);
    const r = battles(led)[0];
    // The first round's attack includes the Hero's +20% (luck differs a little between the runs).
    expect(r.attackPower / battles(alone)[0].attackPower).toBeGreaterThan(1.05);
    expect(r.warlord?.side).toBe('attacker');
    expect(r.warlord?.xp).toBe(xpForKills(r.defenderLosses));
    expect(led.warlord.away).toBe(false);
    expect(led.warlord.homeId).toBe('v1');
  });

  it('a won battle that pushes past the threshold raises the level and grants points', async () => {
    const { gainXp } = await import('./warlord');
    const s = game();
    const events: GameEvent[] = [];
    const gained = gainXp(s, xpToNext(1) + xpToNext(2), events);
    expect(gained).toBe(2);
    expect(s.warlord.level).toBe(3);
    expect(s.warlord.points).toBe(3 + 2 * POINTS_PER_LEVEL);
    expect(events).toHaveLength(2);
    const t = run(s, { type: 'learnTalent', talent: 'ambusher' });
    expect(t.warlord.talents).toEqual(['ambusher']);
    expect(applyAction(t, { type: 'learnTalent', talent: 'warcaller' }).ok).toBe(false);
  });

  it('passive talents: Ambusher, Warcaller and Trickster sharpen the army the Hero leads', () => {
    const s = game();
    const camp = nearestCamp(s);
    const plain = leaderBonus(s.warlord, camp);
    expect(plain).toMatchObject({ openingDef: 1, attLoss: 1, rangedDefOpening: 1, rangedDef: 1 });
    s.warlord.talents.push('ambusher', 'warcaller', 'trickster');
    const b = leaderBonus(s.warlord, camp);
    const e = planEffects(defaultPlan('raid'), []);
    applyLeader(e, b);
    expect(e.opening.def).toBeCloseTo(0.85);
    expect(e.all.attLoss).toBeCloseTo(0.92);
    expect(e.opening.defClass.ranged).toBeCloseTo(0.7);
    expect(e.all.defClass.ranged).toBeCloseTo(0.9);
  });

  it('Quartermaster: armies the Hero leads march 25% faster', () => {
    const s = game({ axe: 10 });
    const camp = nearestCamp(s);
    const normal = checkSend(s, 'v1', camp.id, units({ axe: 10 }), 'raid', undefined, true).travel;
    s.warlord.talents.push('quartermaster');
    const quick = checkSend(s, 'v1', camp.id, units({ axe: 10 }), 'raid', undefined, true).travel;
    expect(quick).toBeCloseTo(normal * 0.75, 9);
  });

  it('when the army is wiped out the Hero escapes alone, badly hurt, and heals at home', () => {
    let s = game({ axe: 2 });
    const camp = nearestCamp(s);
    camp.troops = units({ spear: 200 });
    // Far enough that the way home takes more than an hour.
    Object.assign(camp, { x: s.villages.v1.x + (s.villages.v1.x > 50 ? -14 : 14), y: s.villages.v1.y });
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: camp.id, troops: units({ axe: 2 }), mission: 'assault', warlord: true });
    for (let i = 0; i < 10 && battles(s).length === 0; i++) s = run(s, nextHour(s));
    const r = battles(s)[0];
    expect(r.warlord?.escaped).toBe(true);
    const back = s.movements.find((m) => m.warlord);
    expect(back?.kind).toBe('return');
    expect(back && Object.values(back.troops).every((n) => n === 0)).toBe(true);
    expect(s.warlord.health).toBeLessThan(MIN_HEALTH_TO_LEAD + 20);
    s.warlord.health = 10;
    while (s.warlord.away) s = run(s, nextHour(s));
    expect(checkSend(s, 'v1', camp.id, units({}), 'reinforce', undefined, true).ok).toBe(false);
    const h = s.warlord.health;
    s = endTurns(s, 2);
    expect(s.warlord.health).toBeGreaterThan(h);
  });

  it('defends the village they are in: Guard raises defense', () => {
    const defend = (guard: number) => {
      let s = game({ spear: 30 });
      s.warlord.stats.guard = guard;
      const camp = nearestCamp(s);
      s.movements.push({
        id: 'mX', kind: 'raid', plan: defaultPlan('raid'), homeId: camp.id, fromId: camp.id, toId: 'v1',
        troops: units({ axe: 40 }), loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 1,
      });
      s = endTurns(s, 1);
      return battles(s)[0];
    };
    const strong = defend(25);
    const plain = defend(0);
    expect(strong.defensePower / plain.defensePower).toBeCloseTo(1.25, 1);
    expect(strong.warlord?.side).toBe('defender');
  });

  it('can ride alone to another village of the tribe', () => {
    let s = game();
    const other = nearestCamp(s);
    other.owner = 'player';
    other.barbarian = undefined;
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: other.id, troops: units({}), mission: 'reinforce', warlord: true });
    while (s.warlord.away) s = run(s, nextHour(s));
    expect(s.warlord.homeId).toBe(other.id);
  });

  it('flees to another village when theirs falls', () => {
    let s = game();
    const other = nearestCamp(s);
    other.owner = 'player';
    other.barbarian = undefined;
    const enemy = Object.values(s.villages).find((v) => v.barbarian)!;
    s.villages.v1.loyalty = 5;
    s.movements.push({
      id: 'mX', kind: 'assault', plan: defaultPlan('assault'), homeId: enemy.id, fromId: enemy.id, toId: 'v1',
      troops: units({ axe: 60, noble: 1 }), loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 1,
    });
    // A camp has no Nobles of its own, so pretend a tribe sent them.
    s.tribes = { t9: { id: 't9', name: 'Test Tribe', chieftain: 'X', color: '#fff', personality: 'aggressor', culture: 'norse', attitude: {} } };
    s.tribeOrder = ['t9'];
    enemy.owner = 't9';
    enemy.barbarian = undefined;
    s = endTurns(s, 1);
    expect(s.villages.v1.owner).toBe('t9');
    expect(s.warlord.homeId).toBe(other.id);
    expect(s.log.some((e) => e.text.includes('escaped the fall'))).toBe(true);
  });
});

describe('oases', () => {
  it('have unique names on every map', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame(seed);
      const names = Object.values(s.villages).filter((v) => v.oasis).map((v) => v.name);
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it('are scattered over the map, a couple near home, and produce nothing themselves', () => {
    const s = newGame(12);
    const oases = Object.values(s.villages).filter((v) => v.oasis);
    expect(oases.length).toBeGreaterThanOrEqual(12);
    expect(oases.filter((o) => distance(o, s.villages.v1) <= OASIS_RANGE).length).toBeGreaterThanOrEqual(2);
    for (const o of oases) {
      expect(o.owner).toBe('barbarian');
      expect(Object.values(grossProduction(o)).every((x) => x === 0)).toBe(true);
      expect(Object.values(o.troops).some((n) => n > 0)).toBe(true);
    }
  });

  it('cannot be scouted, and Nobles stay out', () => {
    const s = game({ scout: 5, noble: 1, axe: 10 });
    const o = nearestOasis(s);
    expect(checkSend(s, 'v1', o.id, units({ scout: 5 }), 'scout').ok).toBe(false);
    expect(checkSend(s, 'v1', o.id, units({ axe: 10, noble: 1 }), 'assault').ok).toBe(false);
  });

  it('clear the beasts, carry home the spoils, claim the oasis and enjoy the bonus', () => {
    let s = game({ lightCav: 40 });
    const o = nearestOasis(s);
    expect(applyAction(s, { type: 'claimOasis', villageId: 'v1', oasisId: o.id }).ok).toBe(false); // beasts still there
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: o.id, troops: units({ lightCav: 40 }), mission: 'assault' });
    s = endTurns(s, travelHours(distance(s.villages.v1, o), 7));
    const r = battles(s)[0];
    expect(r.attackerWon).toBe(true);
    expect(r.spoils).toBeGreaterThan(0);
    expect(Object.values(s.villages[o.id].troops).every((n) => n === 0)).toBe(true);

    const kind = o.oasis!.kind;
    const before = netProduction(s, s.villages.v1)[kind];
    s = run(s, { type: 'claimOasis', villageId: 'v1', oasisId: o.id });
    const after = netProduction(s, s.villages.v1)[kind];
    const fieldsOut = fieldOutput(kind, s.villages.v1.fields[kind]);
    // The season may have turned on the way there.
    expect(after - before).toBeCloseTo(fieldsOut * o.oasis!.bonus * seasonOf(s.time).production[kind], -0.5);

    // Held: the beasts never come back.
    s = endTurns(s, OASIS_QUIET_HOURS + 3);
    expect(Object.values(s.villages[o.id].troops).every((n) => n === 0)).toBe(true);
    // Released: they return.
    s = run(s, { type: 'releaseOasis', oasisId: o.id });
    s = endTurns(s, 2);
    expect(Object.values(s.villages[o.id].troops).some((n) => n > 0)).toBe(true);
  });

  it('a village needs a Main Building at level 5 per oasis, and must be close', () => {
    const s = game();
    const o = nearestOasis(s);
    o.troops = units({});
    s.villages.v1.buildings.hall = 4;
    const low = applyAction(s, { type: 'claimOasis', villageId: 'v1', oasisId: o.id });
    expect(!low.ok && low.error).toMatch(/Main Building level 5/);
    const far = Object.values(s.villages).find((v) => v.oasis && distance(v, s.villages.v1) > OASIS_RANGE)!;
    far.troops = units({});
    reveal(s.world, far.x, far.y, 1);
    s.villages.v1.buildings.hall = 5;
    const r = applyAction(s, { type: 'claimOasis', villageId: 'v1', oasisId: far.id });
    expect(!r.ok && r.error).toMatch(/Too far/);
    expect(applyAction(s, { type: 'claimOasis', villageId: 'v1', oasisId: o.id }).ok).toBe(true);
  });

  it('beastmaster: +40% attack against beasts only', () => {
    const s = game();
    s.warlord.talents.push('beastmaster');
    expect(leaderBonus(s.warlord, nearestOasis(s)).att).toBeCloseTo(1.4);
    expect(leaderBonus(s.warlord, nearestCamp(s)).att).toBeCloseTo(1);
  });
});

describe('a Hero campaign (rivals present)', () => {
  it('120 hours (through a winter) of clearing oases: levels, talents, a claimed oasis, and the state stays consistent', () => {
    let s = newGame(5);
    const home = s.villages[s.warlord.homeId];
    Object.assign(home.buildings, { hall: 5, barracks: 5, warehouse: 12, granary: 12, wall: 5 });
    Object.assign(home.fields, { timber: 12, clay: 12, ore: 12, grain: 20 });
    home.troops = units({ spear: 200, axe: 300, lightCav: 50 });
    const lairsAround = (st: GameState) =>
      Object.values(st.villages)
        .filter((v) => v.oasis && distance(st.villages[st.warlord.homeId], v) <= 9)
        .sort((a, b) => distance(st.villages[st.warlord.homeId], a) - distance(st.villages[st.warlord.homeId], b));
    let sent = 0;
    let claimed = 0;
    for (let hour = 0; hour < 160 && !s.outcome; hour++) {
      const w = s.warlord;
      const at = s.villages[w.homeId];
      while (s.warlord.points > 0) s = run(s, { type: 'spendPoint', stat: 'might' });
      for (const t of ['beastmaster', 'ironhide', 'warcaller'] as const) {
        if (!s.warlord.talents.includes(t) && applyAction(s, { type: 'learnTalent', talent: t }).ok) s = run(s, { type: 'learnTalent', talent: t });
      }
      for (const o of lairsAround(s)) {
        const r = applyAction(s, { type: 'claimOasis', villageId: at.id, oasisId: o.id });
        if (r.ok) {
          s = r.state;
          claimed++;
        }
      }
      const target = lairsAround(s).find((v) => v.troops.wolf + v.troops.boar + v.troops.bear > 0);
      const troops = units({ axe: at.troops.axe, spear: Math.min(at.troops.spear, 100) });
      if (target && !w.away && w.health >= MIN_HEALTH_TO_LEAD && troops.axe >= 50) {
        const r = applyAction(s, { type: 'sendArmy', fromId: at.id, toId: target.id, troops, mission: 'assault', plan: defaultPlan('assault'), warlord: true });
        if (r.ok) {
          s = r.state;
          sent++;
        }
      }
      s = run(s, nextHour(s));
      // Invariants.
      expect(s.warlord.away).toBe(s.movements.some((m) => m.warlord));
      expect(s.warlord.health).toBeGreaterThanOrEqual(0);
      expect(s.warlord.health).toBeLessThanOrEqual(100);
      for (const v of Object.values(s.villages)) {
        if (v.oasis) expect(v.owner).toBe('barbarian');
        if (v.oasis?.holder) expect(s.villages[v.oasis.holder].owner).toBe('player');
      }
    }
    expect(sent).toBeGreaterThanOrEqual(3);
    expect(claimed).toBeGreaterThanOrEqual(1);
    expect(s.warlord.level).toBeGreaterThanOrEqual(3);
    expect(s.warlord.talents.length).toBeGreaterThanOrEqual(1);
    expect(battles(s).filter((r) => r.warlord).length).toBeGreaterThanOrEqual(3);
  });
});
