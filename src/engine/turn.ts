import { SHRINE_GROWTH, SHRINE_GROWTH_EVERY, SHRINE_REGEN } from '../data/relics';
import { mapResources } from '../data/resources';
import { emptyUnits, UNIT_IDS, UNITS } from '../data/units';
import { advanceTraining, describeUnits, totalUnits } from './army';
import { aiTurn } from './ai';
import { barbarianTurn, spotIncoming } from './barbarians';
import { regenLoyalty } from './conquest';
import { advanceConstruction } from './construction';
import { checkVictory, trainingSpeed } from './realm';
import { regrowBeasts } from './oasis';
import { healWarlord } from './warlord';
import { aliveTribes, diplomacyTurn, villagesOf } from './diplomacy';
import { resolveArrivals } from './movement';
import { createRng } from './rng';
import { recordWorld } from './worldStats';
import type { GameEvent, GameState, Village } from './types';
import { netProduction, storageCaps } from './village';
import { advanceResearch } from './research';
import { updateChronicle } from './chronicle';

export const MAX_LOG = 200;
export const MAX_REPORTS = 300;
/** An observer sees every battle in the land, so keeps more. */
export const OBSERVER_MAX_REPORTS = 600;
/** Share of a barbarian village's normal garrison that comes back each turn (at least 1 of each type). */
export const BARBARIAN_REGEN = 0.15;
/** At most this share of the home army deserts in one turn of famine. */
export const MAX_DESERTION = 0.1;

/**
 * Resolves the end of the current turn. Mutates the given (already cloned) state.
 * Phases, in order:
 *   1. construction  2. training  3. army arrivals (scouting, battles, returns)  4. fallen tribes, defeat
 *   5. barbarian war parties, rival tribes' moves, diplomacy, loyalty recovery
 *   6. production, upkeep and desertion  7. barbarian recovery  8. sight  9. (new turn) watchtower spotting
 */
export function resolveTurn(state: GameState): void {
  const events: GameEvent[] = [];
  const turn = state.turn;
  const rng = createRng(state.rngState);
  const villages = state.villageOrder.map((id) => state.villages[id]);

  const unseen: GameEvent[] = [];
  for (const v of villages) {
    if (v.owner === 'barbarian') continue;
    const log = v.owner === 'player' ? events : unseen;
    advanceConstruction(v, turn, log);
    advanceTraining(v, turn, log, (b) => trainingSpeed(state, v.owner, b));
  }

  advanceResearch(state, events);
  resolveArrivals(state, rng, events);
  checkFallen(state, events);
  if (state.outcome) {
    state.rngState = rng.state;
    state.log = [...state.log, ...events].slice(-MAX_LOG);
    return;
  }
  barbarianTurn(state, rng);
  aiTurn(state);
  diplomacyTurn(state, events);
  regenLoyalty(state);
  regrowBeasts(state);
  healWarlord(state);

  for (const v of villages) {
    produce(state, v, turn, events);
    if (v.barbarian) {
      if (v.relic && turn % SHRINE_GROWTH_EVERY === 0) {
        for (const u of UNIT_IDS) v.barbarian.garrison[u] = Math.round(v.barbarian.garrison[u] * SHRINE_GROWTH);
      }
      recoverGarrison(v);
    }
    v.exchangeUsed = 0;
  }

  checkVictory(state, events);
  // The chronicle and achievements are the player's; an observed world has no player.
  if (!state.observer) updateChronicle(state, turn, events);
  else recordWorld(state, turn);

  state.rngState = rng.state;
  state.turn = turn + 1;
  spotIncoming(state, events);
  state.log = [...state.log, ...events].slice(-MAX_LOG);
  state.reports = state.reports.slice(-(state.observer ? OBSERVER_MAX_REPORTS : MAX_REPORTS));
}

function produce(state: GameState, v: Village, turn: number, events: GameEvent[]): void {
  const net = netProduction(state, v);
  const caps = storageCaps(v);
  const starving = v.resources.grain + net.grain < 0;
  v.resources = mapResources(v.resources, (have, k) => Math.max(0, Math.min(caps[k], have + net[k])));
  if (starving && v.owner !== 'barbarian') desert(v, -net.grain, turn, v.owner === 'player' ? events : []);
}

/**
 * Famine: home troops desert until upkeep is covered, but no more than MAX_DESERTION of them per turn.
 * The hungriest units leave first.
 */
function desert(v: Village, deficit: number, turn: number, events: GameEvent[]): void {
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
    turn,
    kind: 'warning',
    villageId: v.id,
    text:
      totalUnits(deserted) > 0
        ? `Famine in ${v.name}! ${describeUnits(deserted)} deserted.`
        : `${v.name} is starving: grain stores are empty.`,
  });
}

/** Tribes without villages are gone; a player without villages has lost. */
function checkFallen(state: GameState, events: GameEvent[]): void {
  for (const t of aliveTribes(state)) {
    if (villagesOf(state, t.id).length > 0) continue;
    t.fallen = state.turn;
    state.pacts = state.pacts.filter((p) => p.a !== t.id && p.b !== t.id);
    events.push({ turn: state.turn, kind: 'conquest', text: `${t.name} is no more: their last village has fallen.` });
  }
  if (!state.observer && villagesOf(state, 'player').length === 0) {
    state.outcome = { kind: 'defeat', turn: state.turn };
    state.playOn = undefined;
    events.push({ turn: state.turn, kind: 'warning', text: 'Your last village has fallen. Your tribe is scattered.' });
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
