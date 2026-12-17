import { whenText } from './calendar';
import { RESOURCE_KEYS, hasResources, mapResources, type Resources } from '../data/resources';
import { BETRAYAL, GRIEVANCE, PACT_COOLDOWN, PACT_HOURS, PERSONALITIES, PLAYER_COLOR } from '../data/tribes';
import { UNIT_IDS, UNITS } from '../data/units';
import { ownedTroops } from './army';
import type { GameEvent, GameState, Owner, Pact, Tribe, TribeId, Village } from './types';
import { population, storageCaps } from './village';

export type Check = { ok: true } | { ok: false; reason: string };

export const isTribe = (owner: Owner): owner is TribeId => owner !== 'player' && owner !== 'barbarian';

export const villagesOf = (state: GameState, owner: Owner): Village[] =>
  state.villageOrder.map((id) => state.villages[id]).filter((v) => v.owner === owner);

export const aliveTribes = (state: GameState): Tribe[] =>
  state.tribeOrder.map((id) => state.tribes[id]).filter((t) => t.fallen === undefined);

export function ownerName(state: GameState, owner: Owner): string {
  if (owner === 'player') return 'your tribe';
  if (owner === 'barbarian') return 'barbarians';
  return state.tribes[owner]?.name ?? 'a lost tribe';
}

export function ownerColor(state: GameState, owner: Owner): string {
  if (owner === 'player') return PLAYER_COLOR;
  if (owner === 'barbarian') return '#c99a52';
  return state.tribes[owner]?.color ?? '#888';
}

// ---------- pacts ----------

const pactBetween = (p: Pact, a: Owner, b: Owner) => (p.a === a && p.b === b) || (p.a === b && p.b === a);

export const findPact = (state: GameState, a: Owner, b: Owner): Pact | undefined => state.pacts.find((p) => pactBetween(p, a, b));

export const hasPact = (state: GameState, a: Owner, b: Owner): boolean => !!findPact(state, a, b);

function makePact(state: GameState, a: Owner, b: Owner): void {
  state.pacts = state.pacts.filter((p) => !pactBetween(p, a, b));
  state.pacts.push({ a, b, until: state.time + PACT_HOURS });
}

// ---------- attitude ----------

export const attitude = (tribe: Tribe, towards: Owner): number => tribe.attitude[towards] ?? PERSONALITIES[tribe.personality].baseAttitude;

export function adjustAttitude(tribe: Tribe, towards: Owner, delta: number): void {
  tribe.attitude[towards] = Math.max(-100, Math.min(100, attitude(tribe, towards) + delta));
}

/** A tribe that was attacked remembers it. */
export function recordGrievance(state: GameState, attacker: Owner, defender: Owner, kind: keyof typeof GRIEVANCE): void {
  if (!isTribe(defender) || attacker === 'barbarian') return;
  const tribe = state.tribes[defender];
  if (tribe) adjustAttitude(tribe, attacker, -GRIEVANCE[kind]);
}

// ---------- strength ----------

/** Fighting value of an army, for rankings and for judging who is dangerous. */
export const might = (u: Village['troops']): number =>
  UNIT_IDS.reduce((s, id) => s + u[id] * ((UNITS[id].attack + UNITS[id].defInf + UNITS[id].defCav) / 3), 0);

export interface Standing {
  owner: Owner;
  villages: number;
  population: number;
  might: number;
  score: number;
}

export function standing(state: GameState, owner: Owner): Standing {
  const vs = villagesOf(state, owner);
  const pop = vs.reduce((s, v) => s + population(v), 0);
  const m = vs.reduce((s, v) => s + might(ownedTroops(state, v)), 0);
  return { owner, villages: vs.length, population: pop, might: Math.round(m), score: Math.round(pop + m / 25) };
}

/** Player and every living tribe, strongest first. */
export function rankings(state: GameState): Standing[] {
  const owners: Owner[] = ['player', ...aliveTribes(state).map((t) => t.id)];
  return owners.map((o) => standing(state, o)).sort((a, b) => b.score - a.score);
}

/** The owner far ahead of the rest (score ≥ 1.3× the runner-up), if any. */
export function dominantOwner(state: GameState): Owner | null {
  // Whoever races for a relic victory is the one everybody fears.
  if (state.relicRace) return state.relicRace.owner;
  const r = rankings(state);
  if (r.length < 3) return null;
  return r[0].score >= 1.3 * r[1].score && r[0].score > 0 ? r[0].owner : null;
}

// ---------- player diplomacy ----------

/** Would this tribe sign a pact with the player now? */
export function pactAnswer(state: GameState, tribeId: TribeId): Check & { needed: number; have: number } {
  const tribe = state.tribes[tribeId];
  const def = tribe ? PERSONALITIES[tribe.personality] : PERSONALITIES.builder;
  const leading = dominantOwner(state) === 'player';
  const needed = def.pactThreshold + (leading ? 25 : 0);
  const have = tribe ? Math.round(attitude(tribe, 'player')) : 0;
  const fail = (reason: string) => ({ ok: false as const, reason, needed, have });
  if (!tribe || tribe.fallen !== undefined) return fail('That tribe is gone');
  if (hasPact(state, 'player', tribeId)) return fail('You already have a pact');
  if (tribe.lastProposal !== undefined && state.time - tribe.lastProposal < PACT_COOLDOWN) {
    return fail(`They will hear a new offer on ${whenText(tribe.lastProposal + PACT_COOLDOWN)}`);
  }
  if (have < needed) {
    return fail(`${tribe.chieftain} does not trust you enough (attitude ${have}, needs ${needed}${leading ? ': you are the strongest tribe, and they fear you' : ''})`);
  }
  return { ok: true, needed, have };
}

export function proposePact(state: GameState, tribeId: TribeId, events: GameEvent[]): void {
  const answer = pactAnswer(state, tribeId);
  if (!answer.ok) throw new Error(answer.reason);
  const tribe = state.tribes[tribeId];
  tribe.lastProposal = state.time;
  makePact(state, 'player', tribeId);
  adjustAttitude(tribe, 'player', 5);
  events.push({ at: state.time, kind: 'diplomacy', text: `${tribe.name} swore a pact with you until ${whenText(state.time + PACT_HOURS)}.` });
}

export function checkBreakPact(state: GameState, tribeId: TribeId): Check {
  return hasPact(state, 'player', tribeId) ? { ok: true } : { ok: false, reason: 'You have no pact with that tribe' };
}

/** The player tears up a pact. The victim is furious and the others trust the player less. */
export function breakPact(state: GameState, tribeId: TribeId, events: GameEvent[]): void {
  state.pacts = state.pacts.filter((p) => !pactBetween(p, 'player', tribeId));
  for (const t of aliveTribes(state)) adjustAttitude(t, 'player', -(t.id === tribeId ? BETRAYAL.victim : BETRAYAL.others));
  events.push({ at: state.time, kind: 'diplomacy', text: `You broke your pact with ${state.tribes[tribeId].name}. Word of it spreads.` });
}

export const tributeTotal = (r: Resources): number => RESOURCE_KEYS.reduce((s, k) => s + r[k], 0);

/** Attitude a tribute would buy. */
export const tributeGain = (tribe: Tribe, r: Resources): number => (tributeTotal(r) / 100) * PERSONALITIES[tribe.personality].tributeValue;

export function checkTribute(state: GameState, villageId: string, tribeId: TribeId, r: Resources): Check {
  const v = state.villages[villageId];
  const tribe = state.tribes[tribeId];
  if (!v || v.owner !== 'player') return { ok: false, reason: 'Unknown village' };
  if (!tribe || tribe.fallen !== undefined) return { ok: false, reason: 'That tribe is gone' };
  if (!RESOURCE_KEYS.every((k) => Number.isInteger(r[k]) && r[k] >= 0)) return { ok: false, reason: 'Invalid amounts' };
  if (tributeTotal(r) < 100) return { ok: false, reason: 'A tribute must be worth at least 100 resources' };
  if (!hasResources(v.resources, r)) return { ok: false, reason: 'Not enough resources' };
  return { ok: true };
}

/** Gifts go straight to the tribe's first village (what does not fit there is wasted, but still counts). */
export function payTribute(state: GameState, villageId: string, tribeId: TribeId, r: Resources, events: GameEvent[]): void {
  const check = checkTribute(state, villageId, tribeId, r);
  if (!check.ok) throw new Error(check.reason);
  const v = state.villages[villageId];
  const tribe = state.tribes[tribeId];
  v.resources = mapResources(v.resources, (have, k) => have - r[k]);
  const seat = villagesOf(state, tribeId)[0];
  if (seat) {
    const caps = storageCaps(seat);
    seat.resources = mapResources(seat.resources, (have, k) => Math.min(caps[k], have + r[k]));
  }
  const gain = tributeGain(tribe, r);
  adjustAttitude(tribe, 'player', gain);
  events.push({
    at: state.time,
    kind: 'diplomacy',
    villageId,
    text: `${tribe.name} accepted your tribute of ${tributeTotal(r)} resources (attitude +${Math.round(gain)}).`,
  });
}

// ---------- the tribes' own diplomacy ----------

/** Turns between two looks at the balance of power. */
export const COALITION_INTERVAL = 10;
export const COALITION_START = 20;

/**
 * Every game hour: attitudes drift back towards each tribe's nature and old pacts run out.
 * Every few turns the tribes look at who is far ahead and band together against them.
 */
export function diplomacyTurn(state: GameState, events: GameEvent[]): void {
  const tribes = aliveTribes(state);
  for (const t of tribes) {
    const base = PERSONALITIES[t.personality].baseAttitude;
    for (const key of Object.keys(t.attitude) as Owner[]) {
      const a = t.attitude[key]!;
      t.attitude[key] = a + Math.sign(base - a) * Math.min(1, Math.abs(base - a));
    }
  }

  const ended = state.pacts.filter((p) => p.until <= state.time);
  state.pacts = state.pacts.filter((p) => p.until > state.time);
  for (const p of ended) {
    if (p.a === 'player' || p.b === 'player') {
      const other = p.a === 'player' ? p.b : p.a;
      events.push({ at: state.time, kind: 'diplomacy', text: `Your pact with ${ownerName(state, other)} has ended.` });
    }
  }

  if (state.time < COALITION_START || state.time % COALITION_INTERVAL !== 0) return;
  const leader = dominantOwner(state);
  if (!leader) return;
  const others = tribes.filter((t) => t.id !== leader);
  for (const t of others) adjustAttitude(t, leader, -10);
  if (leader !== 'player') for (const t of others) adjustAttitude(t, 'player', 5);
  for (let i = 0; i < others.length; i++) {
    for (let j = i + 1; j < others.length; j++) {
      const [a, b] = [others[i], others[j]];
      if (hasPact(state, a.id, b.id) || attitude(a, b.id) < -10 || attitude(b, a.id) < -10) continue;
      makePact(state, a.id, b.id);
      events.push({
        at: state.time,
        kind: leader === 'player' ? 'warning' : 'diplomacy',
        text: `${a.name} and ${b.name} swore a pact against ${leader === 'player' ? 'you' : ownerName(state, leader)}.`,
      });
    }
  }
}
