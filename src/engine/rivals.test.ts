import { nextHour, setTime } from './testing';
import { describe, expect, it } from 'vitest';
import { RESOURCE_KEYS } from '../data/resources';
import { BETRAYAL, DIFFICULTIES, GRIEVANCE, PACT_HOURS, PERSONALITIES } from '../data/tribes';
import { emptyUnits, UNIT_IDS, UNITS, type UnitCounts } from '../data/units';
import { applyAction } from './actions';
import { planOf } from './aiIntel';
import { planStrike } from './aiWar';
import { ownedTroops } from './army';
import { attitude, COALITION_START, diplomacyTurn, hasPact, pactAnswer, tributeGain } from './diplomacy';
import { villagesOf } from './lookup';
import { checkSend } from './movement';
import { newGame } from './newGame';
import { RIVAL_MIN_HOME_DISTANCE } from './worldgen';
import type { BattleReport, GameAction, GameEvent, GameState, TribeId, Village } from './types';
import { population } from './village';
import { distance, isExplored, reveal, travelHours } from './world';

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
const capitalOf = (s: GameState, t: TribeId): Village => villagesOf(s, t)[0];
/** The clan of a nature whose capital is nearest the player. */
const tribeWith = (s: GameState, personality: keyof typeof PERSONALITIES): TribeId =>
  s.tribeOrder
    .filter((t) => s.tribes[t].personality === personality)
    .sort((a, b) => distance(capitalOf(s, a), s.villages.v1) - distance(capitalOf(s, b), s.villages.v1))[0];

describe('rival tribes: setup', () => {
  it('each difficulty brings its number of tribes, each with a capital at a fair distance', () => {
    for (const d of ['easy', 'normal', 'hard'] as const) {
      const s = newGame(5, d);
      expect(s.tribeOrder).toHaveLength(DIFFICULTIES[d].rivals);
      const names = new Set(s.tribeOrder.map((t) => s.tribes[t].name));
      expect(names.size).toBe(s.tribeOrder.length);
      const capitals = s.tribeOrder.map((t) => capitalOf(s, t));
      for (const c of capitals) {
        expect(distance(c, s.villages.v1)).toBeGreaterThanOrEqual(RIVAL_MIN_HOME_DISTANCE);
        for (const o of capitals) if (o !== c) expect(distance(c, o)).toBeGreaterThanOrEqual(6);
      }
      // Neighbours are near enough to matter, and the whole map is in view.
      expect(Math.min(...capitals.map((c) => distance(c, s.villages.v1)))).toBeLessThanOrEqual(25);
      expect(capitals.every((c) => isExplored(s.world, c.x, c.y))).toBe(true);
    }
  });

  it('with three tribes, every nature is present once', () => {
    const s = newGame(9, 'normal');
    expect(new Set(s.tribeOrder.map((t) => s.tribes[t].personality)).size).toBe(3);
  });
});

describe('rival tribes: growth and war', () => {
  it('tribes build and train on their own', () => {
    const start = newGame(2);
    const s = endTurns(start, 60);
    for (const t of s.tribeOrder) {
      expect(population(capitalOf(s, t))).toBeGreaterThan(population(capitalOf(start, t)));
    }
    // Some tribe now owns more of some unit than it started with.
    const trained = s.tribeOrder.some((t) =>
      villagesOf(s, t).some((v) => UNIT_IDS.some((u) => ownedTroops(s, v)[u] > capitalOf(start, t).troops[u])),
    );
    expect(trained).toBe(true);
  });

  it('nobody attacks the player before the peace ends', () => {
    let s = newGame(3, 'hard');
    const peace = DIFFICULTIES.hard.peaceHours;
    while (s.time < peace) {
      s = run(s, nextHour(s));
      const hostile = s.movements.filter((m) => m.toId === 'v1' && s.villages[m.homeId].owner !== 'barbarian');
      expect(hostile).toHaveLength(0);
    }
  });

  /** A warlike clan, its peace with the player over, with an army at home and the player's village freshly scouted. */
  const warReady = (s: GameState) => {
    const t = tribeWith(s, 'aggressor');
    const cap = capitalOf(s, t);
    setTime(s, DIFFICULTIES.normal.peaceHours);
    cap.troops = units({ axe: 750, spear: 100 });
    // Next door, whatever the seed made of the map.
    cap.x = s.villages.v1.x + 8;
    cap.y = s.villages.v1.y;
    s.villages.v1.resources = { timber: 3000, clay: 3000, ore: 3000, grain: 3000 };
    s.tribes[t].attitude.player = -80;
    const plan = planOf(s.tribes[t]);
    plan.sightings.v1 = { at: s.time, troops: { ...s.villages.v1.troops }, wall: 0, loyalty: 100, resources: { ...s.villages.v1.resources } };
    return { t, cap, plan, strike: () => planStrike(s, s.tribes[t], plan, PERSONALITIES.aggressor) };
  };

  it('a warlike tribe goes for a rich, weak player once the peace is over', () => {
    const s = newGame(4);
    const { cap, strike } = warReady(s);
    expect(strike()?.id).toBe('v1');
    expect(s.movements.some((m) => m.homeId === cap.id && m.toId === 'v1')).toBe(true);
  });

  it('a pact keeps a tribe away, and the player cannot attack a pact partner either', () => {
    const s = newGame(4);
    const { t, cap, strike } = warReady(s);
    s.pacts.push({ a: 'player', b: t, until: s.time + PACT_HOURS });
    expect(strike()?.id).not.toBe('v1');

    s.villages.v1.troops = units({ axe: 10 });
    reveal(s.world, cap.x, cap.y, 1);
    const check = checkSend(s, 'v1', cap.id, units({ axe: 10 }), 'raid');
    expect(check.ok).toBe(false);
    expect(!check.ok && check.reason).toMatch(/pact/);
  });

  it('an army that arrives after a pact was sworn turns back without a fight', () => {
    let s = newGame(4);
    const t = s.tribeOrder[0];
    const cap = capitalOf(s, t);
    cap.troops = units({ axe: 30 });
    s.movements.push({
      id: 'mX', kind: 'raid', homeId: cap.id, fromId: cap.id, toId: 'v1', troops: units({ axe: 30 }),
      loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 1,
    });
    cap.troops = units({});
    s.pacts.push({ a: 'player', b: t, until: 50 });
    s = endTurns(s, 1);
    expect(s.reports.filter((r) => r.kind === 'battle')).toHaveLength(0);
    expect(s.movements.some((m) => m.kind === 'return' && m.homeId === cap.id && m.troops.axe === 30)).toBe(true);
  });
});

describe('diplomacy', () => {
  it('a wary tribe refuses a pact; tribute warms it up until it accepts', () => {
    let s = newGame(4);
    const t = tribeWith(s, 'opportunist');
    s.tribes[t].attitude.player = -10;
    expect(pactAnswer(s, t).ok).toBe(false);
    expect(applyAction(s, { type: 'proposePact', tribeId: t }).ok).toBe(false);

    const gift = { timber: 400, clay: 400, ore: 400, grain: 400 };
    const expected = tributeGain(s.tribes[t], gift);
    const seat = capitalOf(s, t);
    const before = { ...seat.resources };
    s = run(s, { type: 'sendTribute', villageId: 'v1', tribeId: t, resources: gift });
    expect(s.villages.v1.resources.timber).toBe(0);
    expect(attitude(s.tribes[t], 'player')).toBeCloseTo(-10 + expected);
    expect(capitalOf(s, t).resources.timber).toBeGreaterThan(before.timber);

    s.tribes[t].attitude.player = PERSONALITIES.opportunist.pactThreshold;
    s = run(s, { type: 'proposePact', tribeId: t });
    expect(hasPact(s, 'player', t)).toBe(true);
    expect(s.log.at(-1)!.kind).toBe('diplomacy');
  });

  it('breaking a pact angers the victim and makes the others wary', () => {
    let s = newGame(4);
    const [a, b] = s.tribeOrder;
    s.pacts.push({ a: 'player', b: a, until: 40 });
    const beforeA = attitude(s.tribes[a], 'player');
    const beforeB = attitude(s.tribes[b], 'player');
    s = run(s, { type: 'breakPact', tribeId: a });
    expect(hasPact(s, 'player', a)).toBe(false);
    expect(attitude(s.tribes[a], 'player')).toBe(beforeA - BETRAYAL.victim);
    expect(attitude(s.tribes[b], 'player')).toBe(beforeB - BETRAYAL.others);
  });

  it('a raid on a tribe leaves a grievance', () => {
    let s = newGame(4);
    const t = [...s.tribeOrder].sort((a, b) => distance(capitalOf(s, a), s.villages.v1) - distance(capitalOf(s, b), s.villages.v1))[0];
    const cap = capitalOf(s, t);
    s.villages.v1.troops = units({ axe: 200 });
    const before = attitude(s.tribes[t], 'player');
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: cap.id, troops: units({ axe: 200 }), mission: 'raid' });
    s = endTurns(s, travelHours(distance(s.villages.v1, cap), UNITS.axe.speed) + 1);
    // At least the grievance (attitude drifts back by at most 1 a turn).
    expect(attitude(s.tribes[t], 'player')).toBeLessThanOrEqual(before - GRIEVANCE.raid + 10);
    expect(attitude(s.tribes[t], 'player')).toBeLessThan(before);
  });

  it('when the player is far ahead, the tribes band together against them', () => {
    const s = newGame(4);
    setTime(s, COALITION_START);
    s.alliances = {};
    for (const t of s.tribeOrder) s.tribes[t].alliance = undefined;
    Object.assign(s.villages.v1.fields, { timber: 20, clay: 20, ore: 20, grain: 20 });
    for (const t of s.tribeOrder) for (const o of s.tribeOrder) if (o !== t) s.tribes[t].attitude[o] = 0;
    const [a, b, c] = s.tribeOrder;
    // Only neighbours band together.
    [a, b, c].forEach((t, i) => Object.assign(capitalOf(s, t), { x: 40 + 6 * i, y: 40 }));
    const events: GameEvent[] = [];
    diplomacyTurn(s, events);
    expect(hasPact(s, a, b) && hasPact(s, a, c) && hasPact(s, b, c)).toBe(true);
    expect(events.some((e) => e.kind === 'warning' && e.text.includes('against you'))).toBe(true);
    // And they like the player less for it.
    expect(attitude(s.tribes[a], 'player')).toBeLessThan(PERSONALITIES[s.tribes[a].personality].baseAttitude);
  });
});

describe('conquest by rivals', () => {
  it('in Ironman, a tribe that takes the player\'s last village ends the game', () => {
    let s = newGame(4, 'normal', 'norse', { ironman: true });
    const t = s.tribeOrder[0];
    const cap = capitalOf(s, t);
    s.villages.v1.loyalty = 10;
    s.movements.push({
      id: 'mX', kind: 'assault', homeId: cap.id, fromId: cap.id, toId: 'v1', troops: units({ axe: 40, noble: 1 }),
      loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 1,
    });
    s = endTurns(s, 1);
    expect(s.villages.v1.owner).toBe(t);
    expect(s.outcome).toEqual({ kind: 'defeat', at: 1 });
    const report = s.reports.find((r) => r.kind === 'battle') as BattleReport;
    expect(report.captured).toBe(true);
    expect(s.log.some((e) => e.text.includes('has fallen'))).toBe(true);
    expect(applyAction(s, nextHour(s)).ok).toBe(false);
  });

  it('armies of a lost village go home to the nearest village the player still holds', () => {
    let s = newGame(4);
    const t = s.tribeOrder[0];
    const cap = capitalOf(s, t);
    const second = Object.values(s.villages).find((v) => v.barbarian)!;
    second.owner = 'player';
    second.barbarian = undefined;
    s.villages.v1.loyalty = 10;
    s.movements.push(
      {
        id: 'mX', kind: 'assault', homeId: cap.id, fromId: cap.id, toId: 'v1', troops: units({ axe: 40, noble: 1 }),
        loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 1,
      },
      {
        id: 'mY', kind: 'return', homeId: 'v1', fromId: 'v1', toId: 'v1', troops: units({ spear: 5 }),
        loot: { timber: 10, clay: 10, ore: 10, grain: 10 }, departAt: 0, arriveAt: 8,
      },
    );
    s = endTurns(s, 1);
    expect(s.villages.v1.owner).toBe(t);
    expect(s.outcome).toBeUndefined();
    const squad = s.movements.find((m) => m.id === 'mY')!;
    expect(squad.homeId).toBe(second.id);
    expect(squad.toId).toBe(second.id);
  });

  it('a tribe that loses its last village starts again elsewhere', () => {
    let s = newGame(4);
    const t = s.tribeOrder[0];
    const cap = capitalOf(s, t);
    cap.troops = units({});
    cap.loyalty = 5;
    reveal(s.world, cap.x, cap.y, 1);
    s.villages.v1.troops = units({ axe: 40, noble: 1 });
    s.movements.push({
      id: 'mX', kind: 'assault', homeId: 'v1', fromId: 'v1', toId: cap.id, troops: units({ axe: 40, noble: 1 }),
      loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: 0, arriveAt: 1,
    });
    s = endTurns(s, 1);
    expect(s.villages[cap.id].owner).toBe('player');
    expect(s.tribes[t]).toMatchObject({ restarts: 1, restartedAt: 1 });
    expect(s.tribes[t].fallen).toBeUndefined();
    expect(capitalOf(s, t).id).not.toBe(cap.id);
    expect(s.pacts.some((p) => p.a === t || p.b === t)).toBe(false);
  });
});

describe('a long game', () => {
  it('only battles the player fought in are reported', () => {
    const s = endTurns(newGame(2, 'hard'), 120);
    for (const r of s.reports) {
      if (r.kind !== 'battle') continue;
      expect(r.attackerOwner === 'player' || r.defenderOwner === 'player').toBe(true);
    }
  });

  it('is deterministic with rivals in play', () => {
    const play = () => endTurns(newGame(21, 'normal'), 80);
    expect(JSON.stringify(play())).toBe(JSON.stringify(play()));
  });

  it('keeps stocks and armies sane for 250 hours on hard', () => {
    const s = endTurns(newGame(6, 'hard'), 250);
    for (const v of Object.values(s.villages)) {
      for (const k of RESOURCE_KEYS) {
        expect(Number.isFinite(v.resources[k]) && v.resources[k] >= 0).toBe(true);
      }
      for (const u of UNIT_IDS) expect(Number.isInteger(v.troops[u]) && v.troops[u] >= 0).toBe(true);
    }
    for (const m of s.movements) expect(s.villages[m.homeId]).toBeDefined();
  });
});
