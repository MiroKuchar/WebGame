import { ALLIANCE_COLORS, ALLIANCE_GROWS_EVERY, ALLIANCE_GROWTH, ALLIANCE_MIN_LIMIT, ALLIANCE_SETTLES, ALLIANCE_SHARE, ALLIANCE_SHARE_MAX, DOMINION_HOLD_HOURS, DOMINION_SHARE } from '../data/alliances';
import { POST_IDS } from '../data/allianceTexts';
import { mayHoldPost, record, tagFor, writeCharter } from './allianceCharter';
import { villagesOf } from './lookup';
import type { Alliance, AllianceId, GameEvent, GameState, Owner, Side, TribeId } from './types';

/*
 * Alliances: clans (and the player) who never attack each other, share a war target and win together.
 * A side is an alliance, or a clan that stands alone.
 */

export const isAlliance = (side: Side): side is AllianceId => /^a\d+$/.test(side);

export function allianceOf(state: GameState, owner: Owner): Alliance | undefined {
  if (owner === 'barbarian') return undefined;
  const id = owner === 'player' ? state.playerAlliance : state.tribes[owner]?.alliance;
  return id ? state.alliances[id] : undefined;
}

export const sideOf = (state: GameState, owner: Owner): Side => allianceOf(state, owner)?.id ?? owner;

export const allied = (state: GameState, a: Owner, b: Owner): boolean => {
  if (a === b) return false;
  const mine = allianceOf(state, a);
  return !!mine && mine === allianceOf(state, b);
};

/** The owners that make up a side. */
export const membersOf = (state: GameState, side: Side): readonly Owner[] => (isAlliance(side) ? (state.alliances[side]?.members ?? []) : [side]);

export const onSide = (state: GameState, side: Side | undefined, owner: Owner): boolean => !!side && owner !== 'barbarian' && sideOf(state, owner) === side;

/** How many may join one alliance freely; it rises as the land grows together. Clans that submitted do not count towards it. */
export const memberLimit = (state: GameState): number => {
  const share = Math.min(ALLIANCE_SHARE_MAX, ALLIANCE_SHARE + ALLIANCE_GROWTH * Math.floor(state.time / ALLIANCE_GROWS_EVERY));
  const full = Math.max(ALLIANCE_MIN_LIMIT, (state.tribeOrder.length + (state.observer ? 0 : 1)) * share);
  // Over the first days it climbs from the least, so that nobody sweeps up a whole neighbourhood at once.
  return Math.round(ALLIANCE_MIN_LIMIT + (full - ALLIANCE_MIN_LIMIT) * Math.min(1, state.time / ALLIANCE_SETTLES));
};

export const freePlaces = (state: GameState, a: Alliance): number => memberLimit(state) - (a.members.length - a.submitted.length);

const setAlliance = (state: GameState, owner: Owner, id: AllianceId | undefined): void => {
  if (owner === 'player') state.playerAlliance = id;
  else if (owner !== 'barbarian') state.tribes[owner].alliance = id;
};

export function foundAlliance(state: GameState, founder: Owner, name: string): Alliance {
  const n = state.nextId++;
  const used = new Set(Object.values(state.alliances).map((a) => a.color));
  const a: Alliance = {
    id: `a${n}`,
    name,
    color: ALLIANCE_COLORS.find((c) => !used.has(c)) ?? ALLIANCE_COLORS[n % ALLIANCE_COLORS.length],
    tag: tagFor(state, name),
    motto: '',
    about: '',
    members: [founder],
    submitted: [],
    posts: {},
    joined: { [founder]: state.time },
    history: [],
    foundedAt: state.time,
  };
  state.alliances[a.id] = a;
  setAlliance(state, founder, a.id);
  record(state, a, { kind: 'founded', who: founder });
  writeCharter(state, a);
  return a;
}

/** Adds a member; pacts inside an alliance are no longer needed. `from` names the alliance it came over with. */
export function joinAlliance(state: GameState, a: Alliance, owner: Owner, submitted = false, from?: string): void {
  leaveAlliance(state, owner);
  a.members.push(owner);
  if (submitted) a.submitted.push(owner);
  a.joined[owner] = state.time;
  record(state, a, from ? { kind: 'merged', who: owner, name: from } : { kind: submitted ? 'submitted' : 'joined', who: owner });
  setAlliance(state, owner, a.id);
  state.pacts = state.pacts.filter((p) => !(a.members.includes(p.a) && a.members.includes(p.b)));
  retarget(state, owner, a.id);
}

/** Wars follow their target: when a side becomes part of another, whoever fought it now fights that one. */
export function retarget(state: GameState, from: Side, to: Side | undefined): void {
  for (const x of Object.values(state.alliances)) if (x.target === from) x.target = to === x.id ? undefined : to;
}

/** Takes an owner out of its alliance. The Second, or else the next free member, leads; an alliance of one is no alliance. */
export function leaveAlliance(state: GameState, owner: Owner, how: 'left' | 'sentAway' | 'fell' = 'left'): void {
  const a = allianceOf(state, owner);
  if (!a) return;
  const led = a.members[0] === owner;
  const heir = led ? (a.posts.second ?? a.members.find((o) => mayHoldPost(a, o)) ?? a.members[1]) : a.members[0];
  a.members = a.members.filter((o) => o !== owner);
  if (led && heir) a.members = [heir, ...a.members.filter((o) => o !== heir)];
  a.submitted = a.submitted.filter((o) => o !== owner);
  for (const p of POST_IDS) if (a.posts[p] === owner || a.posts[p] === a.members[0]) delete a.posts[p];
  delete a.joined[owner];
  setAlliance(state, owner, undefined);
  record(state, a, { kind: how, who: owner });
  if (a.members.length >= 2 || a.members[0] === 'player') {
    // Whoever leads is a full member, and writes the page anew.
    a.submitted = a.submitted.filter((o) => o !== a.members[0]);
    if (led) {
      record(state, a, { kind: 'leads', who: a.members[0] });
      writeCharter(state, a);
    }
    return;
  }
  for (const o of a.members) setAlliance(state, o, undefined);
  delete state.alliances[a.id];
  retarget(state, a.id, a.members[0]);
}

export interface SideStanding {
  side: Side;
  villages: number;
  /** Of all settled villages, 0–1. */
  share: number;
}

/** Settled villages: those of the player and the clans. Barbarian villages, untaken shrines and oases do not count. */
export function sideStandings(state: GameState): { total: number; sides: SideStanding[] } {
  const held = new Map<Side, number>();
  let total = 0;
  for (const o of ['player' as Owner, ...state.tribeOrder]) {
    const n = villagesOf(state, o).length;
    if (!n) continue;
    total += n;
    const side = sideOf(state, o);
    held.set(side, (held.get(side) ?? 0) + n);
  }
  const sides = [...held].map(([side, villages]) => ({ side, villages, share: villages / total }));
  return { total, sides: sides.sort((a, b) => b.villages - a.villages) };
}

/** Villages a side needs to rule. */
export const villagesToRule = (total: number): number => Math.ceil(DOMINION_SHARE * total - 1e-9);

/** Hours left until the side that holds enough villages wins, or null. */
export const dominionCountdown = (state: GameState): number | null =>
  state.dominion ? Math.max(0, DOMINION_HOLD_HOURS - (state.time - state.dominion.since)) : null;

export const livingRivals = (state: GameState): TribeId[] => state.tribeOrder.filter((id) => state.tribes[id].fallen === undefined);

export const say = (state: GameState, events: GameEvent[], text: string, kind: GameEvent['kind'] = 'diplomacy'): void => void events.push({ at: state.time, kind, text });
