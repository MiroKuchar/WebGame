import { GUARD_GROWTH_EVERY, SHRINE_REGEN } from '../data/relics';
import { RESOURCE_KEYS } from '../data/resources';
import { factorOf } from '../data/speed';
import { emptyUnits, TRAINABLE_IDS, TRAINING_BUILDINGS, UNIT_IDS, UNITS } from '../data/units';
import { describeUnits, totalUnits, trainFor, trainingRate } from './army';
import { CLAN_SLOTS, clansTurn } from './ai';
import { allianceTurn } from './aiAlliance';
import { nextWaveAt, sendDueWaves } from './aiWar';
import { barbarianTurn, spotIncoming, spottedAt } from './barbarians';
import { regenLoyalty } from './conquest';
import { guardiansTurn, guardStrength } from './guardians';
import { dismissStrangers } from './guests';
import { startAgain } from './restart';
import { leaveAlliance } from './alliance';
import { whenText } from './calendar';
import { completeConstruction, nextBuildAt } from './construction';
import { allBuildsChanged, arrivalsBy, buildsChanged, marchesFrom, marchesTo, nextArrivalAt, nextBuildDoneAt, onTheRoad, villagesBuiltBy } from './lookup';
import { checkVictory } from './realm';
import { regrowBeasts } from './oasis';
import { healWarlord } from './warlord';
import { aliveTribes, diplomacyTurn } from './diplomacy';
import { resolveArrival } from './movement';
import { settledVillages, takeMovement, villagesOf, withLookup } from './lookup';
import { createRng, type Rng } from './rng';
import { recordWorld } from './worldStats';
import { reportClass, type GameEvent, type GameState, type Owner, type Report, type Village } from './types';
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

/** The next finished research or joint strike setting out. Only a clan's turn (or the player) adds one, so this holds in between. */
const nextTimer = (state: GameState): number => Math.min(nextResearchAt(state), nextWaveAt(state));

/** The moment the next timed thing happens anywhere in the world, the timers aside: a build, an arrival, an army in sight. */
function nextEventAt(state: GameState): number {
  let t = Math.min(nextBuildDoneAt(state), nextArrivalAt(state));
  // Only the player's Watchtowers look out.
  for (const v of villagesOf(state, 'player')) for (const m of marchesTo(state, v.id)) t = Math.min(t, spottedAt(state, m));
  return t;
}

/** The next thing the player would want to see happen: their builds, research and armies, and the hour's turn. */
export function nextPlayerEventAt(state: GameState): number {
  let t = Math.floor(state.time + EPS) + 1;
  const job = state.research.player?.job;
  if (job) t = Math.min(t, job.finishAt);
  for (const v of villagesOf(state, 'player')) if (v.queue.length) t = Math.min(t, nextBuildAt(v));
  for (const v of villagesOf(state, 'player')) for (const m of [...marchesFrom(state, v.id), ...marchesTo(state, v.id)]) t = Math.min(t, m.arriveAt);
  return t;
}

/** A span shorter than this (game hours) is not split any further. */
const MIN_SPLIT = 0.02;
/** The most grain an hour one training point can add to a village's upkeep. */
const HUNGRIEST = Math.max(...TRAINABLE_IDS.map((u) => UNITS[u].upkeep / UNITS[u].trainPoints));

/**
 * Brings a village's resources and training up to `time`: both grow continuously between events.
 * Every change to what a village makes (a finished build, a battle, a capture) settles it first, so
 * the rate used here held for the whole span. Grain stops at zero; famine is dealt with each hour.
 *
 * New soldiers eat from the moment they step out, so the grain rate only ever falls within a span: the
 * store rises, then sinks. That lets the span be worked out in one go, however many step out in it.
 */
export function settle(state: GameState, v: Village, time: number, events: GameEvent[]): void {
  const h = time - v.settledAt;
  if (h <= 0) return;
  if (v.oasis) {
    v.settledAt = time;
    return;
  }
  // The season the span lies in: a settling on the stroke of a new season still pays out the old one.
  const net = netProduction(state, v, true, v.settledAt + EPS);
  const caps = storageCaps(v);
  const r = v.resources;
  let eaten = 0;
  if (v.owner !== 'barbarian' && TRAINING_BUILDINGS.some((b) => v.training[b].length > 0)) {
    const f = factorOf(state.speed, 'produce');
    // A store that fills up before the new mouths tip the balance: take the span in two.
    if (h > MIN_SPLIT && net.grain > 0 && r.grain + net.grain * h > caps.grain && net.grain < f * h * TRAINING_BUILDINGS.reduce((s, b) => s + trainingRate(state, v, b), 0) * HUNGRIEST) {
      settle(state, v, v.settledAt + h / 2, events);
      settle(state, v, time, events);
      return;
    }
    eaten = trainFor(state, v, h, v.owner === 'player' ? events : []) * f;
  }
  for (const k of RESOURCE_KEYS) r[k] = Math.max(0, Math.min(Math.max(caps[k], r[k]), r[k] + net[k] * h - (k === 'grain' ? eaten : 0)));
  v.settledAt = time;
}

function settleOwner(state: GameState, owner: Owner | undefined, events: GameEvent[]): void {
  if (owner && owner !== 'barbarian') for (const v of villagesOf(state, owner)) settle(state, v, state.time, events);
}

export function settleAll(state: GameState, events: GameEvent[]): void {
  for (const id of state.villageOrder) settle(state, state.villages[id], state.time, events);
}

/** A decided game stands still; an observed world, and a game played on after victory, go on. */
export const timeStands = (state: GameState): boolean => !!state.outcome && !state.observer && !state.playOn;

/**
 * Lets time pass up to the game hour `to`. Mutates the given (already copied) state. Moves from one
 * timed event to the next: builds and research finish, armies arrive and fight. On every whole hour
 * the world takes its turn (barbarians, diplomacy, recovery, famine, victory, the chronicle); the clans
 * take theirs spread over the hour, a few at a time, so no moment is much busier than another.
 */
export function advance(state: GameState, to: number): void {
  withLookup(state, () => run(state, to));
}

function run(state: GameState, to: number): void {
  const events: GameEvent[] = [];
  const rng = createRng(state.rngState);
  let timer = nextTimer(state);
  while (state.time < to - EPS && !timeStands(state)) {
    const next = Math.floor((state.time + EPS) * CLAN_SLOTS) + 1;
    const nextSlot = next / CLAN_SLOTS;
    state.time = Math.max(state.time, Math.min(to, nextSlot, timer, nextEventAt(state)));
    if (timer <= state.time + EPS) {
      completeResearch(state, events);
      sendDueWaves(state);
      timer = nextTimer(state);
    }
    resolveDue(state, rng, events);
    if (Math.abs(state.time - nextSlot) < EPS && !timeStands(state)) {
      state.time = nextSlot;
      const slot = next % CLAN_SLOTS;
      if (slot === 0) {
        hourTick(state, rng, events);
        allBuildsChanged(state);
      }
      if (!timeStands(state)) for (const id of clansTurn(state, slot, (o) => settleOwner(state, o, events))) for (const v of villagesOf(state, id)) buildsChanged(state, v);
      timer = nextTimer(state);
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

/** Everything else due at the current moment: finished builds, then arrivals in order. */
function resolveDue(state: GameState, rng: Rng, events: GameEvent[]): void {
  const now = state.time;
  for (const v of villagesBuiltBy(state, now + EPS)) {
    settle(state, v, now, events);
    completeConstruction(v, now, v.owner === 'player' ? events : []);
    buildsChanged(state, v);
  }
  spotIncoming(state, events);
  const arriving = arrivalsBy(state, now + EPS);
  if (!arriving.length) return;
  arriving.sort((a, b) => a.arriveAt - b.arriveAt || Number(a.id.slice(1)) - Number(b.id.slice(1)));
  for (const due of arriving) {
    // Looked up again each time: an earlier arrival may have taken this army's home, giving it a new one or none.
    const m = onTheRoad(state, due);
    if (!m) continue;
    takeMovement(state, m);
    for (const vid of [m.homeId, m.toId]) if (state.villages[vid]) settle(state, state.villages[vid], now, events);
    // A capture can change what all of both owners' villages make (relics, armies finding a new home).
    if (m.troops.noble > 0) for (const vid of [m.homeId, m.toId]) settleOwner(state, state.villages[vid]?.owner, events);
    resolveArrival(state, m, rng, events);
    // A siege may have wrecked what was being built.
    if (state.villages[m.toId]) buildsChanged(state, state.villages[m.toId]);
  }
  checkFallen(state, rng, events);
}

/**
 * The world's turn, once every game hour: famine, barbarians, diplomacy and alliances, recovery,
 * victory, the chronicle, and the Watchtower's look-out. Mutates state.
 */
export function hourTick(state: GameState, rng: Rng, events: GameEvent[]): void {
  const hour = Math.round(state.time);
  settleAll(state, events);
  for (const v of settledVillages(state)) {
    if (v.resources.grain > 0) continue;
    // In mouths, not in grain at this world's resource speed: each deserter is one mouth less.
    const short = -netProduction(state, v, true, state.time - EPS).grain / factorOf(state.speed, 'produce');
    if (short > 0) desert(v, short, state.time, v.owner === 'player' ? events : []);
  }
  barbarianTurn(state, rng);
  guardiansTurn(state, events);
  sendDueWaves(state);
  diplomacyTurn(state, events);
  allianceTurn(state, events);
  dismissStrangers(state, settledVillages(state));
  regenLoyalty(state);
  regrowBeasts(state);
  healWarlord(state);
  for (const id of state.villageOrder) {
    const v = state.villages[id];
    if (v.barbarian) {
      // Unclaimed shrines gather more guardians.
      if (v.relic && hour % GUARD_GROWTH_EVERY === 0) {
        const f = guardStrength(state.time) / guardStrength(state.time - 1);
        for (const u of UNIT_IDS) v.barbarian.garrison[u] = Math.round(v.barbarian.garrison[u] * f);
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
    while (deficit > 1e-6 && budget > 0 && v.troops[id] > 0) {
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

/**
 * Whoever loses their last village starts again somewhere else, alone and under protection for a while.
 * Only in Ironman is the player's fall the end. A clan is gone for good when the land has no room left.
 */
export function checkFallen(state: GameState, rng: Rng, events: GameEvent[]): void {
  for (const t of aliveTribes(state)) {
    if (villagesOf(state, t.id).length) continue;
    state.pacts = state.pacts.filter((p) => p.a !== t.id && p.b !== t.id);
    leaveAlliance(state, t.id, 'fell');
    delete state.research[t.id];
    t.ai = undefined;
    const v = startAgain(state, t.id, rng);
    if (!v) {
      t.fallen = state.time;
      events.push({ at: state.time, kind: 'conquest', text: `${t.name} is no more: their last village has fallen.` });
      continue;
    }
    t.restarts = (t.restarts ?? 0) + 1;
    t.restartedAt = state.time;
    events.push({ at: state.time, kind: 'conquest', text: `${t.name} lost their last village. ${t.chieftain} starts again at ${v.name}, protected until ${whenText(state.safeUntil![t.id]!)}.` });
  }
  if (state.observer || state.outcome?.kind === 'defeat' || villagesOf(state, 'player').length) return;
  const v = state.ironman ? null : startAgain(state, 'player', rng);
  if (!v) {
    state.outcome = { kind: 'defeat', at: state.time };
    state.playOn = undefined;
    events.push({ at: state.time, kind: 'warning', text: 'Your last village has fallen. Your tribe is scattered.' });
    return;
  }
  state.pacts = state.pacts.filter((p) => p.a !== 'player' && p.b !== 'player');
  leaveAlliance(state, 'player', 'fell');
  delete state.research.player;
  Object.assign(state.warlord, { homeId: v.id, away: false, health: Math.min(state.warlord.health, 50) });
  events.push({ at: state.time, kind: 'warning', villageId: v.id, text: `Your last village has fallen. The survivors start again at ${v.name}. Nobody may attack you before ${whenText(state.safeUntil!.player!)}, unless you attack someone first.` });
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
