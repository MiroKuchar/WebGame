import { seasonTravel } from '../data/seasons';
import { watchtowerWarning } from '../data/buildings';
import { defaultPlan } from '../data/tactics';
import { emptyUnits, UNIT_IDS } from '../data/units';
import { zeroResources } from '../data/resources';
import { armySpeed, totalUnits } from './army';
import type { Rng } from './rng';
import type { GameEvent, GameState } from './types';
import { ownerName } from './diplomacy';
import { playerVillages } from './village';
import { distance, travelTurns } from './world';

/** No war parties before this turn: the player gets time to settle in. */
export const WAR_PARTY_START_TURN = 15;
/** Camps further away than this never bother the player. */
export const WAR_PARTY_RANGE = 14;
/** Grudge fades by this factor each turn. */
export const GRUDGE_DECAY = 0.94;

/** Chance per turn that a camp sends a war party, given its grudge. */
export const warPartyChance = (grudge: number): number => Math.min(0.25, 0.004 + 0.05 * grudge);

/**
 * Barbarian camps strike back. Camps the player keeps attacking build a grudge and are
 * more likely to send a war party at the nearest player village. At most one new party a turn.
 * Mutates state.
 */
export function barbarianTurn(state: GameState, rng: Rng): void {
  for (const id of state.villageOrder) {
    const b = state.villages[id].barbarian;
    if (b) b.grudge *= GRUDGE_DECAY;
  }
  if (state.turn < WAR_PARTY_START_TURN) return;
  const targets = playerVillages(state);
  if (targets.length === 0) return;

  for (const id of state.villageOrder) {
    const camp = state.villages[id];
    // Relic guardians never leave their shrine.
    if (!camp.barbarian || camp.relic) continue;
    if (state.movements.some((m) => m.homeId === camp.id)) continue;
    const target = targets.reduce((best, v) => (distance(camp, v) < distance(camp, best) ? v : best));
    if (distance(camp, target) > WAR_PARTY_RANGE) continue;
    if (rng.next() >= warPartyChance(camp.barbarian.grudge)) continue;

    const troops = emptyUnits();
    const share = 0.5 + 0.3 * rng.next();
    for (const u of UNIT_IDS) if (u !== 'scout') troops[u] = Math.floor(camp.troops[u] * share);
    if (totalUnits(troops) < 2) continue;

    for (const u of UNIT_IDS) camp.troops[u] -= troops[u];
    state.movements.push({
      id: `m${state.nextId++}`,
      kind: 'raid',
      plan: defaultPlan('raid'),
      homeId: camp.id,
      fromId: camp.id,
      toId: target.id,
      troops,
      loot: zeroResources(),
      departTurn: state.turn + 1,
      arriveTurn: state.turn + 1 + travelTurns(distance(camp, target), armySpeed(troops)) + seasonTravel(state.turn + 1),
    });
    camp.barbarian.grudge *= 0.5;
    return;
  }
}

/**
 * Marks incoming attacks on player villages as spotted once they are within the
 * Watchtower's warning time, and logs a warning. Call after the turn number has advanced.
 */
export function spotIncoming(state: GameState, events: GameEvent[]): void {
  for (const m of state.movements) {
    if (m.spotted || (m.kind !== 'raid' && m.kind !== 'assault')) continue;
    const target = state.villages[m.toId];
    const from = state.villages[m.homeId];
    if (!target || target.owner !== 'player' || from?.owner === 'player') continue;
    const turnsLeft = m.arriveTurn - state.turn;
    if (turnsLeft > watchtowerWarning(target.buildings.watchtower)) continue;
    m.spotted = true;
    events.push({
      turn: state.turn,
      kind: 'warning',
      villageId: target.id,
      text: `Watchtower: ${from && from.owner !== 'barbarian' ? `an army of ${ownerName(state, from.owner)} from ${from.name}` : `a war party from ${from?.name ?? 'the wilds'}`} (${describeStrength(totalUnits(m.troops), target.buildings.watchtower)}) is coming to ${target.name}. It strikes when day ${m.arriveTurn - 1} ends.`,
    });
  }
}

/** How precisely the Watchtower can count an incoming army. */
export function describeStrength(count: number, watchtowerLevel: number): string {
  if (watchtowerLevel >= 6) return `${count} troops`;
  if (watchtowerLevel >= 3) return `about ${Math.round(count * 0.8)}–${Math.round(count * 1.25)} troops`;
  return count < 20 ? 'a small band' : count < 80 ? 'a sizeable force' : 'a horde';
}
