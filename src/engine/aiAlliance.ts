import { DIFFICULTIES } from '../data/tribes';
import {
  ALLIANCE_COOLDOWN, ALLIANCE_EVERY, ALLIANCE_NAMES, ALLIANCE_RANGE, ALLIANCE_SETTLES, ALLIANCE_SWAY, ALLIANCE_TRUST, SWAY_COST,
  SUBMIT_EASE, SUBMIT_EASE_EVERY, SUBMIT_EASE_START, SUBMIT_MEMORY, SUBMIT_RATIO, SUBMIT_RATIO_MIN, SUBMIT_START, TARGET_EVERY,
} from '../data/alliances';
import { POST_IDS, type PostId } from '../data/allianceTexts';
import { PERSONALITIES } from '../data/tribes';
import { planOf } from './aiIntel';
import { AI_WAR_RANGE } from './aiWar';
import { allianceOf, foundAlliance, freePlaces, joinAlliance, leaveAlliance, livingRivals, memberLimit, membersOf, onSide, retarget, say, sideOf, sideStandings } from './alliance';
import { cleanTag, givePost, mayHoldPost, postOf, record } from './allianceCharter';
import { whenText } from './calendar';
import { adjustAttitude, attitude, ownerName, standing, type Check } from './diplomacy';
import { villagesNear, villagesOf } from './lookup';
import type { Alliance, AllianceId, GameEvent, GameState, Owner, Side, TribeId, Village } from './types';
import { population } from './village';
import { distance } from './world';

/*
 * How alliances come about and what they do: neighbours who get on band together, pick one enemy at a time,
 * and take in the clans they have beaten. The player founds, joins and leads alliances by the same rules.
 */

const people = (state: GameState, owner: Owner): number => villagesOf(state, owner).reduce((s, v) => s + population(v), 0);
const sidePeople = (state: GameState, side: Side): number => membersOf(state, side).reduce((s, o) => s + people(state, o), 0);
const seatOf = (state: GameState, owner: Owner): Village | undefined => villagesOf(state, owner)[0];

/** Tiles from an owner's first village to the nearest village of any of these owners. */
function reach(state: GameState, owner: Owner, others: readonly Owner[]): number {
  const seat = seatOf(state, owner);
  if (!seat) return Infinity;
  let d = Infinity;
  for (const o of others) for (const v of villagesOf(state, o)) d = Math.min(d, distance(seat, v));
  return d;
}

// ---------- submission ----------

/** How many times the people of its own side a clan must face to give in, at this point of the game. */
export const submitRatio = (state: GameState): number =>
  Math.max(SUBMIT_RATIO_MIN, SUBMIT_RATIO - SUBMIT_EASE * Math.max(0, 1 + Math.floor((state.time - SUBMIT_EASE_START) / SUBMIT_EASE_EVERY)));

/** Would this clan submit to that side now? Its own whole side must be far weaker, and it freshly attacked. */
export function submissionAnswer(state: GameState, tribeId: TribeId, side: Side): Check {
  const tribe = state.tribes[tribeId];
  const fail = (reason: string): Check => ({ ok: false, reason });
  if (!tribe || tribe.fallen !== undefined) return fail('That clan is gone');
  if (onSide(state, side, tribeId)) return fail('They are already on your side');
  if (state.time < SUBMIT_START) return fail(`No clan submits before ${whenText(SUBMIT_START)}`);
  const ratio = sidePeople(state, side) / Math.max(1, sidePeople(state, sideOf(state, tribeId)));
  const needed = submitRatio(state);
  if (ratio < needed - 1e-9) return fail(`Your side needs ${needed.toFixed(1)} times the people of theirs (now ${ratio.toFixed(1)} times)`);
  const by = planOf(tribe).attackedBy;
  if (!membersOf(state, side).some((o) => state.time - (by[o] ?? -Infinity) <= SUBMIT_MEMORY)) return fail(`Your side must have attacked them in the last ${SUBMIT_MEMORY} hours`);
  return { ok: true };
}

/** Takes a beaten clan in. A side that stood alone becomes an alliance. */
export function submit(state: GameState, tribeId: TribeId, side: Side, events: GameEvent[]): void {
  const lead = membersOf(state, side)[0];
  const a = allianceOf(state, lead) ?? foundAlliance(state, lead, allianceName(state, lead));
  joinAlliance(state, a, tribeId, true);
  settleFeelings(state, a, tribeId);
  say(state, events, `${state.tribes[tribeId].name} submitted to ${a.name}.`);
}

/** Members put old quarrels behind them. */
function settleFeelings(state: GameState, a: Alliance, joined: Owner): void {
  for (const o of a.members) {
    if (o === joined) continue;
    if (o !== 'player' && o !== 'barbarian') adjustAttitude(state.tribes[o], joined, Math.max(0, 20 - attitude(state.tribes[o], joined)));
    if (joined !== 'player' && joined !== 'barbarian') adjustAttitude(state.tribes[joined], o, Math.max(0, 20 - attitude(state.tribes[joined], o)));
  }
}

const allianceName = (state: GameState, founder: Owner): string => {
  const seat = seatOf(state, founder)?.name ?? 'the Land';
  const taken = new Set(Object.values(state.alliances).map((a) => a.name.split(' of ')[0]));
  const free = ALLIANCE_NAMES.filter((n) => !taken.has(n.split(' of ')[0]));
  const pool = free.length ? free : ALLIANCE_NAMES;
  return `${pool[[...seat].reduce((s, c) => s + c.charCodeAt(0), 0) % pool.length]} of ${seat}`;
};

// ---------- the player's alliance ----------

/** Would this clan enter an alliance with the player (invited, or asked by them as its leader)? */
export function trustAnswer(state: GameState, tribeId: TribeId): Check & { needed: number; have: number } {
  const tribe = state.tribes[tribeId];
  const sways = tribe?.alliance && tribe.alliance !== state.playerAlliance && state.alliances[tribe.alliance]?.members[0] !== tribeId;
  const needed = PERSONALITIES[tribe?.personality ?? 'builder'].pactThreshold + ALLIANCE_TRUST + (sways ? ALLIANCE_SWAY : 0);
  // A clan judges by whoever it likes best of you and those who speak for your alliance.
  const a = allianceOf(state, 'player');
  const voices: Owner[] = a && a.members[0] !== tribeId ? ['player', a.members[0], ...(a.posts.envoy ? [a.posts.envoy] : [])] : ['player'];
  const have = tribe ? Math.round(Math.max(...voices.map((o) => attitude(tribe, o)))) : 0;
  const fail = (reason: string) => ({ ok: false as const, reason, needed, have });
  if (!tribe || tribe.fallen !== undefined) return fail('That clan is gone');
  if (tribe.refusedAt !== undefined && state.time - tribe.refusedAt < ALLIANCE_COOLDOWN) return fail(`They will hear you again on ${whenText(tribe.refusedAt + ALLIANCE_COOLDOWN)}`);
  if (have < needed) return fail(`${tribe.chieftain} does not trust ${a ? 'your alliance' : 'you'} enough (attitude ${have}, needs ${needed})`);
  return { ok: true, needed, have };
}

export function checkFound(state: GameState, name: string): Check {
  if (state.playerAlliance) return { ok: false, reason: 'Leave your alliance first' };
  if (!name.trim()) return { ok: false, reason: 'Give the alliance a name' };
  return { ok: true };
}

export function checkInvite(state: GameState, tribeId: TribeId): Check {
  const a = allianceOf(state, 'player');
  if (!a) return { ok: false, reason: 'Found an alliance first' };
  if (a.members[0] !== 'player' && a.posts.envoy !== 'player') return { ok: false, reason: 'Only the leader and the Envoy of an alliance invite' };
  const theirs = allianceOf(state, tribeId);
  if (theirs === a) return { ok: false, reason: 'They are already in your alliance' };
  if (theirs?.members[0] === tribeId) return { ok: false, reason: `They lead ${theirs.name} and will not leave it` };
  if (theirs?.submitted.includes(tribeId)) return { ok: false, reason: `They are sworn to ${theirs.name} and dare not leave it` };
  if (freePlaces(state, a) <= 0) return { ok: false, reason: 'Your alliance is full. Only beaten clans can still join, by submitting' };
  if (reach(state, tribeId, a.members) > ALLIANCE_RANGE) return { ok: false, reason: `They live too far away (more than ${ALLIANCE_RANGE} tiles)` };
  return trustAnswer(state, tribeId);
}

export function checkJoin(state: GameState, id: AllianceId): Check {
  const a = state.alliances[id];
  if (!a) return { ok: false, reason: 'That alliance is gone' };
  if (state.playerAlliance) return { ok: false, reason: 'Leave your alliance first' };
  if (freePlaces(state, a) <= 0) return { ok: false, reason: 'That alliance is full' };
  if (reach(state, 'player', a.members) > ALLIANCE_RANGE) return { ok: false, reason: `They live too far away (more than ${ALLIANCE_RANGE} tiles)` };
  return trustAnswer(state, a.members[0] as TribeId);
}

export function checkTarget(state: GameState, side: Side | null): Check {
  const a = allianceOf(state, 'player');
  if (!a || (a.members[0] !== 'player' && a.posts.marshal !== 'player')) return { ok: false, reason: 'Only the leader and the Marshal of an alliance pick its war' };
  if (side && (side === a.id || side === 'barbarian' || !membersOf(state, side).some((o) => villagesOf(state, o).length))) return { ok: false, reason: 'Choose another clan or alliance' };
  return { ok: true };
}

export function checkEdit(state: GameState, text: { name: string; tag: string }): Check {
  const a = allianceOf(state, 'player');
  if (!a || a.members[0] !== 'player') return { ok: false, reason: 'Only the leader writes the page of an alliance' };
  if (!text.name.trim()) return { ok: false, reason: 'Give the alliance a name' };
  const tag = cleanTag(text.tag);
  if (tag.length < 2) return { ok: false, reason: 'A tag needs at least two letters' };
  const others = Object.values(state.alliances).filter((x) => x !== a);
  if (others.some((x) => x.tag === tag)) return { ok: false, reason: `Another alliance already uses the tag ${tag}` };
  if (others.some((x) => x.name.toLowerCase() === text.name.trim().toLowerCase())) return { ok: false, reason: 'Another alliance already has that name' };
  return { ok: true };
}

export function checkPost(state: GameState, to: Owner | null): Check {
  const a = allianceOf(state, 'player');
  if (!a || a.members[0] !== 'player') return { ok: false, reason: 'Only the leader fills the posts of an alliance' };
  if (to && !a.members.includes(to)) return { ok: false, reason: 'They are not in your alliance' };
  if (to && !mayHoldPost(a, to)) return { ok: false, reason: 'Clans beaten into the alliance hold no post' };
  return { ok: true };
}

/** Clans that lead fill empty posts: the biggest free member is Second, the strongest Marshal, the longest-standing Envoy. */
export function fillPosts(state: GameState, a: Alliance): void {
  if (a.members[0] === 'player' || POST_IDS.every((p) => a.posts[p])) return;
  const best: Record<PostId, (o: Owner) => number> = {
    second: (o) => standing(state, o).population,
    marshal: (o) => standing(state, o).might,
    envoy: (o) => -(a.joined[o] ?? 0),
  };
  for (const p of POST_IDS) {
    if (a.posts[p]) continue;
    const free = a.members.filter((o) => mayHoldPost(a, o) && !postOf(a, o)).map((o) => ({ o, n: best[p](o) }));
    if (!free.length) return;
    givePost(state, a, p, free.reduce((x, y) => (y.n > x.n ? y : x)).o);
  }
}

/** Sends the alliance to war with a side, or calls it home. */
export function setWar(state: GameState, a: Alliance, side: Side | undefined): void {
  a.targetAt = state.time;
  if (side === a.target) return;
  record(state, a, side ? { kind: 'war', side, name: ownerName(state, side) } : { kind: 'peace', side: a.target, name: ownerName(state, a.target!) });
  a.target = side;
}

export function playerJoins(state: GameState, a: Alliance, joined: Owner, events: GameEvent[]): void {
  const left = joined === 'player' ? undefined : allianceOf(state, joined);
  joinAlliance(state, a, joined);
  // Whoever is left behind blames the player for it.
  for (const o of left?.members ?? []) if (o !== 'player' && o !== 'barbarian') adjustAttitude(state.tribes[o], 'player', -SWAY_COST);
  settleFeelings(state, a, joined);
  fillPosts(state, a);
  say(state, events, joined === 'player' ? `You joined ${a.name}.` : `${ownerName(state, joined)} joined ${a.name}.`);
}

/** Leaving, or sending a member away, costs trust with everyone left behind. */
export function partWays(state: GameState, owner: Owner, events: GameEvent[]): void {
  const a = allianceOf(state, owner);
  if (!a) return;
  const hurt: Owner[] = owner === 'player' ? [...a.members] : [owner];
  leaveAlliance(state, owner, owner === 'player' ? 'left' : 'sentAway');
  for (const o of hurt) if (o !== 'player' && o !== 'barbarian') adjustAttitude(state.tribes[o], 'player', -25);
  say(state, events, owner === 'player' ? `You left ${a.name}.` : `You sent ${ownerName(state, owner)} away from ${a.name}.`);
}

// ---------- the clans' own choices ----------

/** The side an alliance fights next: whoever is close to ruling the land, else the weak neighbour with the most villages in reach. */
export function chooseTarget(state: GameState, a: Alliance): Side | undefined {
  const { sides } = sideStandings(state);
  const top = sides[0];
  // Nobody plans a war on the player while the clans still leave them alone.
  const settling = !state.observer && state.time < DIFFICULTIES[state.difficulty].peaceHours;
  const near = villagesNear(state, a.members.flatMap((o) => villagesOf(state, o)), AI_WAR_RANGE);
  const inReach = new Map<Side, number>();
  for (const v of near) if (v.owner !== 'barbarian' && !a.members.includes(v.owner) && !(settling && onSide(state, sideOf(state, v.owner), 'player'))) inReach.set(sideOf(state, v.owner), (inReach.get(sideOf(state, v.owner)) ?? 0) + 1);
  if (top && top.side !== a.id && top.share >= 0.5 && inReach.has(top.side)) return top.side;
  const mine = sidePeople(state, a.id);
  let best: Side | undefined;
  let bestScore = 0;
  for (const [side, n] of inReach) {
    const score = Math.sqrt(n) / (0.25 + sidePeople(state, side) / Math.max(1, mine));
    if (score > bestScore) [best, bestScore] = [side, score];
  }
  return best;
}

const stagger = (id: string): number => Number(id.slice(1));

/** Every hour some clans look for allies or give in to a stronger side, and alliances pick their wars. Mutates state. */
export function allianceTurn(state: GameState, events: GameEvent[]): void {
  const hour = Math.round(state.time);
  for (const a of Object.values(state.alliances)) {
    for (const o of a.members) if (o !== 'player' && o !== 'barbarian' && state.tribes[o].fallen !== undefined) leaveAlliance(state, o, 'fell');
    if (!state.alliances[a.id]) continue;
    fillPosts(state, a);
    if (a.target && !membersOf(state, a.target).some((o) => villagesOf(state, o).length)) a.target = undefined;
    if (a.members[0] !== 'player' && (hour + stagger(a.id)) % TARGET_EVERY === 0 && hour >= SUBMIT_START && unite(state, a, events)) continue;
    // The player's choice of war stands, as leader or Marshal; a clan in the other seat only fills the gap when there is none.
    const chief = a.members[0];
    const { marshal } = a.posts;
    if (chief === 'player' && !marshal) continue;
    if (a.target && (chief === 'player' || marshal === 'player' || hour - (a.targetAt ?? 0) < TARGET_EVERY)) continue;
    const next = chooseTarget(state, a);
    const was = a.target;
    setWar(state, a, next);
    if (next !== was) {
      if (next && (a.members.includes('player') || onSide(state, next, 'player'))) {
        say(state, events, `${a.name} goes to war with ${ownerName(state, next)}.`, onSide(state, next, 'player') ? 'warning' : 'diplomacy');
      }
    }
  }
  for (const [k, id] of state.tribeOrder.entries()) {
    if (state.tribes[id].fallen !== undefined) continue;
    const from = seeksFrom(state, k);
    if (hour >= from && (hour - from) % ALLIANCE_EVERY === 0 && !allianceOf(state, id)) seekAllies(state, id, events);
    if ((hour + stagger(id)) % ALLIANCE_EVERY) continue;
    // Beaten clans give in to the strongest side that is after them. The player asks for it themselves.
    if (hour >= SUBMIT_START) {
      const by = planOf(state.tribes[id]).attackedBy;
      const foes = new Set((Object.keys(by) as Owner[]).filter((o) => o !== 'barbarian' && villagesOf(state, o).length).map((o) => sideOf(state, o)));
      const lord = [...foes].filter((s) => !onSide(state, s, 'player') && submissionAnswer(state, id, s).ok).sort((x, y) => sidePeople(state, y) - sidePeople(state, x))[0];
      if (lord) {
        submit(state, id, lord, events);
      }
    }
  }
}

/** The hour the k-th clan starts to look for allies, spread evenly over the first days and differently in every land. */
const seeksFrom = (state: GameState, k: number): number => Math.floor(ALLIANCE_SETTLES * ((k * 0.618034 + (state.seed % 997) * 0.7548777) % 1));

/** The land wakes with its first alliances: the clans that seek company soonest have already found it. Mutates state. */
export function firstAlliances(state: GameState, events: GameEvent[]): void {
  for (const [k, id] of state.tribeOrder.entries()) if (seeksFrom(state, k) < ALLIANCE_EVERY && !allianceOf(state, id)) seekAllies(state, id, events);
  for (const a of Object.values(state.alliances)) fillPosts(state, a);
}

/**
 * Two alliances become one when their free members fit under the limit: the smaller joins the bigger.
 * An alliance looks for the nearest partner that is not its enemy; the strongest side is left to the others to stop.
 */
function unite(state: GameState, a: Alliance, events: GameEvent[]): boolean {
  if (a.members.includes('player')) return false;
  const free = (x: Alliance) => x.members.length - x.submitted.length;
  const lead = sideStandings(state).sides[0]?.side;
  let best: Alliance | null = null;
  let bestD = ALLIANCE_RANGE;
  for (const b of Object.values(state.alliances)) {
    if (b === a || b.members.includes('player') || a.id === lead || b.id === lead) continue;
    if (a.target === b.id || b.target === a.id || free(a) + free(b) > memberLimit(state)) continue;
    const d = reach(state, a.members[0], b.members);
    if (d < bestD) [best, bestD] = [b, d];
  }
  if (!best) return false;
  const [big, small] = sidePeople(state, a.id) >= sidePeople(state, best.id) ? [a, best] : [best, a];
  const yielded = new Set(small.submitted);
  retarget(state, small.id, big.id);
  for (const o of [...small.members]) {
    joinAlliance(state, big, o, yielded.has(o), small.name);
    settleFeelings(state, big, o);
  }
  say(state, events, `${small.name} became part of ${big.name}.`);
  return true;
}

function seekAllies(state: GameState, id: TribeId, events: GameEvent[]): void {
  const tribe = state.tribes[id];
  const by = planOf(tribe).attackedBy;
  const friendly = (o: Owner) => o !== 'player' && o !== 'barbarian' && state.time - (by[o] ?? -Infinity) > SUBMIT_MEMORY / 3 && attitude(tribe, o) > -40 && attitude(state.tribes[o], id) > -40;
  let best: Alliance | null = null;
  let bestD = ALLIANCE_RANGE;
  for (const a of Object.values(state.alliances)) {
    if (a.members[0] === 'player' || freePlaces(state, a) <= 0 || !friendly(a.members[0])) continue;
    const d = reach(state, id, a.members);
    if (d < bestD) [best, bestD] = [a, d];
  }
  if (best) {
    joinAlliance(state, best, id);
    settleFeelings(state, best, id);
    say(state, events, `${tribe.name} joined ${best.name}.`);
    return;
  }
  const other = livingRivals(state)
    .filter((o) => o !== id && !allianceOf(state, o) && friendly(o))
    .map((o) => ({ o, d: reach(state, id, [o]) }))
    .filter((x) => x.d <= ALLIANCE_RANGE / 2)
    .sort((x, y) => x.d - y.d)[0];
  if (!other) return;
  const a = foundAlliance(state, id, allianceName(state, id));
  joinAlliance(state, a, other.o);
  settleFeelings(state, a, other.o);
  say(state, events, `${tribe.name} and ${state.tribes[other.o].name} founded ${a.name}.`);
}
