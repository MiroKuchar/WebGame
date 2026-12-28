import { describe, expect, it } from 'vitest';
import { ALLIANCE_SWAY, ALLIANCE_TRUST, DOMINION_HOLD_HOURS, SUBMIT_RATIO, SUBMIT_START, SWAY_COST } from '../data/alliances';
import { WORLD_SIZE_IDS, WORLD_SIZES, clansIn } from '../data/worldSize';
import { ABOUT_MAX, MOTTO_MAX } from '../data/allianceTexts';
import { emptyUnits } from '../data/units';
import { applyAction } from './actions';
import { allianceTurn, checkInvite, submissionAnswer, submitRatio } from './aiAlliance';
import { allied, allianceOf, foundAlliance, joinAlliance, leaveAlliance, memberLimit, sideOf, sideStandings } from './alliance';
import { mayHoldPost } from './allianceCharter';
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
/** Dissolves the alliances the land woke up with. */
const alone = (s: GameState): GameState => {
  s.alliances = {};
  for (const id of s.tribeOrder) s.tribes[id].alliance = undefined;
  return s;
};
/** Puts a clan next door and makes it like the player. */
const befriend = (s: GameState, id: TribeId) => {
  s.tribes[id].attitude.player = 100;
  Object.assign(seat(s, id), { x: s.villages.v1.x + 4, y: s.villages.v1.y });
};

describe('alliances', () => {
  it('the player founds one and invites a clan that trusts them; members keep the peace', () => {
    let s = alone(newGame(3));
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

  it('exist from the first hour, and leave the player neighbours to ask', () => {
    for (const seed of [1, 2, 3, 4]) {
      const s = newGame(seed, 'normal', 'norse', { size: 'small' });
      expect(Object.keys(s.alliances).length).toBeGreaterThan(0);
      expect(s.playerAlliance).toBeUndefined();
      const own = act(s, { type: 'foundAlliance', name: 'Hearth League' });
      expect(own.tribeOrder.some((id) => checkInvite(own, id).ok)).toBe(true);
    }
  });

  it('carry a tag, a page, posts and a chronicle', () => {
    const s = newGame(11, 'normal', 'norse', { observer: true, size: 'medium' });
    advance(s, 60);
    const all = Object.values(s.alliances);
    expect(new Set(all.map((a) => a.tag)).size).toBe(all.length);
    for (const a of all) {
      expect(a.tag).toMatch(/^[\p{L}\p{N}]{2,4}$/u);
      expect(a.motto && a.about).toBeTruthy();
      expect(a.about.length).toBeLessThanOrEqual(ABOUT_MAX);
      expect(a.motto.length).toBeLessThanOrEqual(MOTTO_MAX);
      expect(a.history[0].kind).toBe('founded');
      expect(Object.keys(a.joined).sort()).toEqual([...a.members].sort());
      const held = Object.values(a.posts);
      expect(new Set(held).size).toBe(held.length);
      for (const o of held) expect(mayHoldPost(a, o)).toBe(true);
    }
    expect(all.some((a) => a.posts.second && a.posts.marshal && a.posts.envoy)).toBe(true);
  });

  it('the Second takes over from a fallen leader and writes a page of their own', () => {
    const s = alone(newGame(6));
    const [a, b, c, d] = s.tribeOrder;
    const x = foundAlliance(s, a, 'Oath of Stone');
    for (const o of [b, c, d]) joinAlliance(s, x, o);
    x.posts = { second: d };
    const was = x.about;
    leaveAlliance(s, a, 'fell');
    expect(x.members).toEqual([d, b, c]);
    expect(x.posts.second).toBeUndefined();
    expect(x.about).not.toBe(was);
    expect(x.history.slice(-2).map((e) => e.kind)).toEqual(['fell', 'leads']);
  });

  it('the player writes the page and fills the posts, and a post gives its rights', () => {
    let s = alone(newGame(3));
    const [t, u, far] = s.tribeOrder;
    s = act(s, { type: 'foundAlliance', name: 'Hearth League' });
    befriend(s, t);
    s = act(s, { type: 'inviteClan', tribeId: t });
    expect(applyAction(s, { type: 'editAlliance', name: ' ', tag: 'HL', motto: '', about: '' }).ok).toBe(false);
    expect(applyAction(s, { type: 'editAlliance', name: 'Hearth', tag: '!', motto: '', about: '' }).ok).toBe(false);
    s = act(s, { type: 'editAlliance', name: 'Hearth', tag: 'h-t!h', motto: '  Warm   halls ', about: 'x'.repeat(999) });
    expect(allianceOf(s, 'player')).toMatchObject({ name: 'Hearth', tag: 'HTH', motto: 'Warm halls', about: 'x'.repeat(ABOUT_MAX) });
    // A clan that dislikes the player comes for the sake of the Envoy.
    befriend(s, u);
    s.tribes[u].attitude = { player: -50, [t]: 100 };
    expect(checkInvite(s, u).ok).toBe(false);
    s = act(s, { type: 'givePost', post: 'envoy', to: t });
    expect(checkInvite(s, u).ok).toBe(true);
    // One post each.
    s = act(s, { type: 'givePost', post: 'marshal', to: t });
    expect(allianceOf(s, 'player')!.posts).toEqual({ marshal: t });
    // The Marshal picks a war when there is none, and keeps the one the player picked.
    s = act(s, { type: 'setWarTarget', side: far });
    setTime(s, 100);
    allianceTurn(s, []);
    expect(allianceOf(s, 'player')!.target).toBe(sideOf(s, far));

    // In a clan's alliance the player acts by the post held.
    s = act(s, { type: 'leaveAlliance' });
    const theirs = foundAlliance(s, t, 'Iron Pact of Test');
    joinAlliance(s, theirs, 'player');
    expect(applyAction(s, { type: 'setWarTarget', side: far }).ok).toBe(false);
    expect(applyAction(s, { type: 'givePost', post: 'envoy', to: 'player' }).ok).toBe(false);
    s.alliances[theirs.id].posts = { marshal: 'player' };
    s = act(s, { type: 'setWarTarget', side: far });
    expect(s.alliances[theirs.id].target).toBe(far);
  });

  it('a clan leaves another alliance for the player only when it trusts them much more', () => {
    let s = alone(newGame(3));
    const [t, x, y] = s.tribeOrder;
    s = act(s, { type: 'foundAlliance', name: 'Hearth League' });
    const theirs = foundAlliance(s, x, 'Oath of Stone');
    joinAlliance(s, theirs, y);
    joinAlliance(s, theirs, t);
    befriend(s, t);
    const usual = PERSONALITIES[s.tribes[t].personality].pactThreshold + ALLIANCE_TRUST;
    s.tribes[t].attitude.player = usual + ALLIANCE_SWAY - 1;
    expect(checkInvite(s, t).ok).toBe(false);
    s.tribes[t].attitude.player = usual + ALLIANCE_SWAY;
    s.tribes[y].attitude.player = 0;
    s = act(s, { type: 'inviteClan', tribeId: t });
    expect(allied(s, 'player', t)).toBe(true);
    expect(s.alliances[theirs.id].members).toEqual([x, y]);
    expect(s.tribes[y].attitude.player).toBe(-SWAY_COST);
    befriend(s, x);
    expect(checkInvite(s, x).ok).toBe(false);
  });

  it('has a limit that rises with time; beaten clans do not count towards it', () => {
    const s = alone(newGame(3));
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
    let s = alone(newGame(4));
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
    const s = alone(newGame(4));
    const at = (h: number) => submitRatio(setTime(s, h));
    expect(at(479)).toBe(SUBMIT_RATIO);
    expect(at(480)).toBeCloseTo(1.7);
    expect(at(5000)).toBe(1);
  });

  it('wins together, and a leader without followers is alone again', () => {
    const s = alone(newGame(5));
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
    const s = alone(newGame(6));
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
