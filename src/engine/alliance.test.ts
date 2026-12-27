import { describe, expect, it } from 'vitest';
import { DOMINION_HOLD_HOURS, SUBMIT_RATIO, SUBMIT_START } from '../data/alliances';
import { WORLD_SIZE_IDS, WORLD_SIZES, clansIn } from '../data/worldSize';
import { emptyUnits } from '../data/units';
import { applyAction } from './actions';
import { allianceTurn, checkInvite, submissionAnswer, submitRatio } from './aiAlliance';
import { allied, allianceOf, foundAlliance, joinAlliance, leaveAlliance, memberLimit, sideOf, sideStandings } from './alliance';
import { planOf } from './aiIntel';
import { mayAttack } from './aiWar';
import { PERSONALITIES } from '../data/tribes';
import { hasPact } from './diplomacy';
import { villagesNear, villagesOf, withLookup } from './lookup';
import { checkSend } from './movement';
import { newGame } from './newGame';
import { checkVictory } from './realm';
import { advance } from './time';
import { setTime } from './testing';
import type { GameEvent, GameState, TribeId } from './types';
import { distance } from './world';

const seat = (s: GameState, id: TribeId) => villagesOf(s, id)[0];
const act = (s: GameState, a: Parameters<typeof applyAction>[1]) => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
/** Puts a clan next door and makes it like the player. */
const befriend = (s: GameState, id: TribeId) => {
  s.tribes[id].attitude.player = 100;
  Object.assign(seat(s, id), { x: s.villages.v1.x + 4, y: s.villages.v1.y });
};

describe('alliances', () => {
  it('the player founds one and invites a clan that trusts them; members keep the peace', () => {
    let s = newGame(3);
    const [t, far] = s.tribeOrder;
    expect(checkInvite(s, t).ok).toBe(false);
    s = act(s, { type: 'foundAlliance', name: 'Hearth League' });
    s.tribes[t].attitude.player = -50;
    expect(applyAction(s, { type: 'inviteClan', tribeId: t }).ok).toBe(false);
    befriend(s, t);
    s = act(s, { type: 'inviteClan', tribeId: t });
    expect(allied(s, 'player', t)).toBe(true);
    expect(hasPact(s, 'player', t)).toBe(true);
    s.villages.v1.troops.axe = 50;
    const raid = checkSend(s, 'v1', seat(s, t).id, { ...emptyUnits(), axe: 50 }, 'raid');
    expect(raid.ok ? '' : raid.reason).toMatch(/in your alliance/);
    expect(mayAttack(s, t, PERSONALITIES.aggressor, s.villages.v1, 10)).toBe(false);
    // The war the player picks is the clan's war too.
    setTime(s, 100);
    s.tribes[t].attitude[far] = 100;
    expect(mayAttack(s, t, PERSONALITIES.builder, seat(s, far), 1)).toBe(false);
    s = act(s, { type: 'setWarTarget', side: far });
    expect(mayAttack(s, t, PERSONALITIES.builder, seat(s, far), 1)).toBe(true);
    s = act(s, { type: 'leaveAlliance' });
    expect(s.playerAlliance).toBeUndefined();
    expect(s.tribes[t].alliance).toBeUndefined();
    expect(s.alliances).toEqual({});
  });

  it('has a limit that rises with time; beaten clans do not count towards it', () => {
    const s = newGame(3);
    const a = foundAlliance(s, 'player', 'Full House');
    for (const id of s.tribeOrder.slice(0, memberLimit(s) - 1)) joinAlliance(s, a, id);
    const next = s.tribeOrder[memberLimit(s)];
    befriend(s, next);
    const full = checkInvite(s, next);
    expect(full.ok ? '' : full.reason).toMatch(/full/);
    const was = memberLimit(s);
    joinAlliance(s, a, next, true);
    expect(a.members.length - a.submitted.length).toBe(was);
    setTime(s, 480);
    expect(memberLimit(s)).toBeGreaterThan(was);
  });

  it('a clan submits only to a much bigger side that just attacked it', () => {
    let s = newGame(4);
    const t = s.tribeOrder[0];
    const no = () => {
      const r = submissionAnswer(s, t, sideOf(s, 'player'));
      return r.ok ? '' : r.reason;
    };
    expect(no()).toMatch(/before/);
    setTime(s, SUBMIT_START);
    expect(no()).toMatch(`${SUBMIT_RATIO} times`);
    Object.assign(s.villages.v1.fields, { timber: 20, clay: 20, ore: 20, grain: 20 });
    expect(no()).toMatch(/attacked/);
    planOf(s.tribes[t]).attackedBy.player = s.time;
    expect(no()).toBe('');
    s = act(s, { type: 'demandSubmission', tribeId: t });
    expect(allianceOf(s, t)?.submitted).toEqual([t]);
    expect(allianceOf(s, 'player')?.members).toEqual(['player', t]);
  });

  it('clans give in sooner the longer the wars last', () => {
    const s = newGame(4);
    const at = (h: number) => submitRatio(setTime(s, h));
    expect(at(479)).toBe(SUBMIT_RATIO);
    expect(at(480)).toBeCloseTo(1.7);
    expect(at(5000)).toBe(1.1);
  });

  it('wins together, and a leader without followers is alone again', () => {
    const s = newGame(5);
    const events: GameEvent[] = [];
    const a = foundAlliance(s, s.tribeOrder[0], 'Majority');
    const need = Math.ceil(0.8 * sideStandings(s).total);
    for (const id of s.tribeOrder.slice(1, need)) joinAlliance(s, a, id);
    checkVictory(s, events);
    expect(s.dominion?.side).toBe(a.id);
    setTime(s, s.time + DOMINION_HOLD_HOURS);
    checkVictory(s, events);
    expect(s.outcome).toMatchObject({ kind: 'dominionLoss', by: a.id });
    for (const id of [...a.members].slice(1)) leaveAlliance(s, id);
    expect(s.alliances).toEqual({});
    expect(allianceOf(s, s.tribeOrder[0])).toBeUndefined();
  });

  it('clans band together by themselves, never beyond the limit, and every record agrees', () => {
    const s = newGame(11, 'normal', 'norse', { observer: true });
    advance(s, 130);
    const all = Object.values(s.alliances);
    expect(all.length).toBeGreaterThan(1);
    for (const a of all) {
      expect(a.members.length).toBeGreaterThanOrEqual(2);
      expect(a.members.length - a.submitted.length).toBeLessThanOrEqual(memberLimit(s));
      for (const o of a.members) expect(sideOf(s, o)).toBe(a.id);
      expect(a.target && a.members.includes(a.target as TribeId)).toBeFalsy();
    }
    for (const id of s.tribeOrder) if (s.tribes[id].alliance) expect(s.alliances[s.tribes[id].alliance!].members).toContain(id);
    // A fallen clan leaves its alliance.
    const gone = all[0].members[1] as TribeId;
    s.tribes[gone].fallen = s.time;
    allianceTurn(s, []);
    expect(s.tribes[gone].alliance).toBeUndefined();
  });
});

describe('wars', () => {
  it('follow a target that joins or leaves an alliance, and end when it joins your own', () => {
    const s = newGame(6);
    const [a, b, c, d, e] = s.tribeOrder;
    const ours = foundAlliance(s, a, 'Ours');
    joinAlliance(s, ours, b);
    ours.target = c;
    const theirs = foundAlliance(s, d, 'Theirs');
    joinAlliance(s, theirs, c);
    expect(ours.target).toBe(theirs.id);
    leaveAlliance(s, d);
    expect(s.alliances[theirs.id]).toBeUndefined();
    expect(ours.target).toBe(c);
    joinAlliance(s, ours, c);
    expect(ours.target).toBeUndefined();
    ours.target = e;
    joinAlliance(s, ours, e);
    expect(ours.target).toBeUndefined();
  });
});

describe('world sizes', () => {
  it.each(WORLD_SIZE_IDS)('a %s land has its clans, camps, shrines and names in place', (size) => {
    const s = newGame(9, 'normal', 'celts', { size });
    const vs = s.villageOrder.map((id) => s.villages[id]);
    expect(s.world.terrain).toHaveLength(WORLD_SIZES[size].tiles ** 2);
    expect(s.tribeOrder).toHaveLength(clansIn(size, 'normal'));
    expect(vs.filter((v) => v.relic)).toHaveLength(5);
    expect(vs.filter((v) => v.oasis).length).toBeGreaterThan(0.95 * WORLD_SIZES[size].oases);
    expect(vs.filter((v) => v.barbarian && !v.relic).length).toBeGreaterThan(0.95 * WORLD_SIZES[size].camps);
    expect(new Set(vs.map((v) => `${v.x},${v.y}`)).size).toBe(vs.length);
    expect(new Set(vs.map((v) => v.name)).size).toBe(vs.length);
  });

  it('the index of near villages agrees with looking at every one', () => {
    const s = newGame(9, 'normal', 'celts', { size: 'medium' });
    const vs = s.villageOrder.map((id) => s.villages[id]);
    withLookup(s, () => {
      for (const from of [[vs[0]], vs.slice(3, 9), [vs.at(-1)!]]) {
        for (const range of [5, 14, 28]) {
          expect(villagesNear(s, from, range).map((v) => v.id)).toEqual(vs.filter((v) => from.some((f) => distance(f, v) <= range)).map((v) => v.id));
        }
      }
    });
    // A moved village is found where it now stands.
    Object.assign(vs[1], { x: vs[0].x + 1, y: vs[0].y });
    expect(villagesNear(s, [vs[0]], 2)).toContain(vs[1]);
  });
});
