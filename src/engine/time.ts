import { SHRINE_GROWTH, SHRINE_GROWTH_EVERY, SHRINE_REGEN } from '../data/relics';
import { mapResources } from '../data/resources';
import { emptyUnits, TRAINING_BUILDINGS, UNIT_IDS, UNITS } from '../data/units';
import { describeUnits, nextUnitHours, totalUnits, trainFor } from './army';
import { aiTurn } from './ai';
import { nextWaveAt, sendDueWaves } from './aiWar';
import { barbarianTurn, spotIncoming } from './barbarians';
import { regenLoyalty } from './conquest';
import { completeConstruction, nextBuildAt } from './construction';
import { checkVictory } from './realm';
import { regrowBeasts } from './oasis';
import { healWarlord } from './warlord';
import { aliveTribes, diplomacyTurn } from './diplomacy';
import { resolveArrival } from './movement';
import { createRng, type Rng } from './rng';
import { recordWorld } from './worldStats';
import { reportClass, type GameEvent, type GameState, type Report, type Village } from './types';
import { netProduction, storageCaps } from './village';
import { completeResearch, nextResearchAt } from './research';
import { updateChronicle } from './chronicle';

export const MAX_LOG = 200;
export const MAX_REPORTS = 300;
/** An observer sees every battle in the land, so keeps more. */
export const OBSERVER_MAX_REPORTS = 600;
/** Of those, at most this many raids on camps, and as many scoutings. */
export const OBSERVER_MAX_MINOR = 150;
/** Share of a barbarian village's normal garrison that comes back each game hour (at least 1 of each type). */
export const BARBARIAN_REGEN = 0.15;
/** At most this share of the home army deserts in one hour of famine. */
export const MAX_DESERTION = 0.1;
/** Two moments closer than this (in game hours, about 4 ms) are the same moment. */
export const EPS = 1e-9;

/** The moment the next timed thing happens anywhere in the world: a build, research, a joint strike setting out or an arrival. */
export function nextEventAt(state: GameState): number {
  let t = Math.min(nextResearchAt(state), nextWaveAt(state));
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    if (v.queue.length) t = Math.min(t, nextBuildAt(v));
  }
  for (const m of state.movements) if (m.arriveAt < t) t = m.arriveAt;
  return t;
}

/** The next thing the player would want to see happen: their builds, research and armies, and the hour's turn. */
export function nextPlayerEventAt(state: GameState): number {
  let t = Math.floor(state.time + EPS) + 1;
  const job = state.research.player?.job;
  if (job) t = Math.min(t, job.finishAt);
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    if (v.owner === 'player' && v.queue.length) t = Math.min(t, nextBuildAt(v));
  }
  for (const m of state.movements) {
    if (m.arriveAt >= t) continue;
    if (state.villages[m.homeId]?.owner === 'player' || state.villages[m.toId]?.owner === 'player') t = m.arriveAt;
  }
  return t;
}

/**
 * Brings a village's resources and training up to `time`: both grow continuously between events.
 * Every change to what a village makes (a finished build, a battle, a capture) settles it first, so
 * the rate used here held for the whole span. Grain stops at zero; famine is dealt with each hour.
 */
export function settle(state: GameState, v: Village, time: number, events: GameEvent[]): void {
  let left = time - v.settledAt;
  if (left <= 0) return;
  const trains = v.owner !== 'barbarian' && TRAINING_BUILDINGS.some((b) => v.training[b].length > 0);
  const out = v.owner === 'player' ? events : [];
  // Split the span where a unit steps out: from then on it eats, so the result is the same
  // whether time passes in one long step or many short ones.
  for (let guard = 0; left > 0 && guard < 10_000; guard++) {
    let h = left;
    if (trains) for (const b of TRAINING_BUILDINGS) h = Math.min(h, nextUnitHours(state, v, b));
    h = Math.max(0, h);
    if (!v.oasis && h > 0) {
      const net = netProduction(state, v);
      const caps = storageCaps(v);
      v.resources = mapResources(v.resources, (have, k) => Math.max(0, Math.min(Math.max(caps[k], have), have + net[k] * h)));
    }
    if (v.owner !== 'barbarian') trainFor(state, v, h, out);
    v.settledAt += h;
    left -= h;
    if (!trains) break;
  }
  v.settledAt = time;
}

export function settleAll(state: GameState, events: GameEvent[]): void {
  for (const id of state.villageOrder) settle(state, state.villages[id], state.time, events);
}

/** A decided game stands still; an observed world, and a game played on after victory, go on. */
export const timeStands = (state: GameState): boolean => !!state.outcome && !state.observer && !state.playOn;

/**
 * Lets time pass up to the game hour `to`. Mutates the given (already copied) state. Moves from one
 * timed event to the next: builds and research finish, armies arrive and fight. On every whole hour
 * the world takes its turn (rivals, diplomacy, recovery, famine, victory, the chronicle).
 */
export function advance(state: GameState, to: number): void {
  const events: GameEvent[] = [];
  const rng = createRng(state.rngState);
  while (state.time < to - EPS && !timeStands(state)) {
    const nextHour = Math.floor(state.time + EPS) + 1;
    const t = Math.min(to, nextHour, nextEventAt(state));
    state.time = Math.max(state.time, t);
    resolveDue(state, rng, events);
    if (Math.abs(state.time - nextHour) < EPS && !timeStands(state)) {
      state.time = nextHour;
      hourTick(state, rng, events);
    }
  }
  if (!timeStands(state)) state.time = Math.max(state.time, to);
  settleAll(state, events);
  state.rngState = rng.state;
  finishEvents(state, events);
}

function finishEvents(state: GameState, events: GameEvent[]): void {
  events.sort((a, b) => a.at - b.at);
  state.log = [...state.log, ...events].slice(-MAX_LOG);
  state.reports = state.observer ? trimWorldReports(state.reports) : state.reports.slice(-MAX_REPORTS);
}

/** Clans raid camps and scout all day long: those reports have limits of their own, so they never push out the wars. */
export function trimWorldReports(reports: Report[]): Report[] {
  const left = { farming: OBSERVER_MAX_MINOR, scouting: OBSERVER_MAX_MINOR, war: OBSERVER_MAX_REPORTS - 2 * OBSERVER_MAX_MINOR };
  const kept: Report[] = [];
  for (let i = reports.length - 1; i >= 0; i--) if (left[reportClass(reports[i])]-- > 0) kept.push(reports[i]);
  return kept.reverse();
}

/** Everything due at the current moment: finished builds and research, then arrivals in order. */
function resolveDue(state: GameState, rng: Rng, events: GameEvent[]): void {
  const now = state.time;
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    if (!v.queue.length || nextBuildAt(v) > now + EPS) continue;
    settle(state, v, now, events);
    completeConstruction(v, now, v.owner === 'player' ? events : []);
  }
  completeResearch(state, events);
  if (nextWaveAt(state) <= now + EPS) sendDueWaves(state);
  const arriving = state.movements
    .filter((m) => m.arriveAt <= now + EPS)
    .sort((a, b) => a.arriveAt - b.arriveAt || Number(a.id.slice(1)) - Number(b.id.slice(1)));
  if (!arriving.length) return;
  const gone = new Set(arriving.map((m) => m.id));
  state.movements = state.movements.filter((m) => !gone.has(m.id));
  for (const m of arriving) {
    for (const vid of [m.homeId, m.toId]) if (state.villages[vid]) settle(state, state.villages[vid], now, events);
    resolveArrival(state, m, rng, events);
  }
  checkFallen(state, events);
}

/**
 * The world's turn, once every game hour: famine, barbarians and rivals, diplomacy, recovery,
 * victory, the chronicle, and the Watchtower's look-out. Mutates state.
 */
export function hourTick(state: GameState, rng: Rng, events: GameEvent[]): void {
  const hour = Math.round(state.time);
  settleAll(state, events);
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    if (v.owner !== 'barbarian' && v.resources.grain <= 0) {
      const net = netProduction(state, v);
      if (net.grain < 0) desert(v, -net.grain, state.time, v.owner === 'player' ? events : []);
    }
  }
  barbarianTurn(state, rng);
  aiTurn(state);
  diplomacyTurn(state, events);
  regenLoyalty(state);
  regrowBeasts(state);
  healWarlord(state);
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    if (v.barbarian) {
      if (v.relic && hour % SHRINE_GROWTH_EVERY === 0) {
        for (const u of UNIT_IDS) v.barbarian.garrison[u] = Math.round(v.barbarian.garrison[u] * SHRINE_GROWTH);
      }
      recoverGarrison(v);
    }
    v.exchangeUsed = 0;
  }
  checkVictory(state, events);
  // The chronicle and achievements are the player's; an observed world has no player.
  if (!state.observer) updateChronicle(state, hour, events);
  else recordWorld(state, hour);
  spotIncoming(state, events);
}

/**
 * Famine: home troops desert until upkeep is covered, but no more than MAX_DESERTION of them per hour.
 * The hungriest units leave first.
 */
function desert(v: Village, deficit: number, at: number, events: GameEvent[]): void {
  const deserted = emptyUnits();
  let budget = Math.max(1, Math.floor(totalUnits(v.troops) * MAX_DESERTION));
  const order = [...UNIT_IDS].sort((a, b) => UNITS[b].upkeep - UNITS[a].upkeep);
  for (const id of order) {
    while (deficit > 0 && budget > 0 && v.troops[id] > 0) {
      v.troops[id] -= 1;
      deserted[id] += 1;
      deficit -= UNITS[id].upkeep;
      budget -= 1;
    }
  }
  events.push({
    at,
    kind: 'warning',
    villageId: v.id,
    text: totalUnits(deserted) > 0 ? `Famine in ${v.name}! ${describeUnits(deserted)} deserted.` : `${v.name} is starving: grain stores are empty.`,
  });
}

/** Tribes without villages are gone; a player without villages has lost. */
export function checkFallen(state: GameState, events: GameEvent[]): void {
  const landed = new Set(state.villageOrder.map((id) => state.villages[id].owner));
  for (const t of aliveTribes(state)) {
    if (landed.has(t.id)) continue;
    t.fallen = state.time;
    state.pacts = state.pacts.filter((p) => p.a !== t.id && p.b !== t.id);
    events.push({ at: state.time, kind: 'conquest', text: `${t.name} is no more: their last village has fallen.` });
  }
  if (!state.observer && state.outcome?.kind !== 'defeat' && !landed.has('player')) {
    state.outcome = { kind: 'defeat', at: state.time };
    state.playOn = undefined;
    events.push({ at: state.time, kind: 'warning', text: 'Your last village has fallen. Your tribe is scattered.' });
  }
}

function recoverGarrison(v: Village): void {
  const base = v.barbarian!.garrison;
  const rate = v.relic ? SHRINE_REGEN : BARBARIAN_REGEN;
  for (const id of UNIT_IDS) {
    if (v.troops[id] < base[id]) {
      v.troops[id] = Math.min(base[id], v.troops[id] + Math.max(1, Math.ceil(base[id] * rate)));
    }
  }
}
