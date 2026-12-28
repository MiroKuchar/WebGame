import { watchtowerWarning } from '../data/buildings';
import { defaultPlan } from '../data/tactics';
import { emptyUnits, UNIT_IDS } from '../data/units';
import { zeroResources } from '../data/resources';
import { armySpeed, totalUnits } from './army';
import { marchesFrom, marchesTo } from './lookup';
import type { Rng } from './rng';
import type { GameEvent, GameState, Movement } from './types';
import { ownerName } from './diplomacy';
import { playerVillages } from './village';
import { distance, marchHours } from './world';
import { whenText } from './calendar';

/** No war parties before this turn: the player gets time to settle in. */
export const WAR_PARTY_START_HOUR = 15;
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
  if (state.time < WAR_PARTY_START_HOUR) return;
  const targets = playerVillages(state);
  if (targets.length === 0) return;

  for (const id of state.villageOrder) {
    const camp = state.villages[id];
    // Relic guardians never leave their shrine.
    if (!camp.barbarian || camp.relic) continue;
    const target = targets.reduce((best, v) => (distance(camp, v) < distance(camp, best) ? v : best));
    if (distance(camp, target) > WAR_PARTY_RANGE || marchesFrom(state, camp.id).length > 0) continue;
    if (rng.next() >= warPartyChance(camp.barbarian.grudge)) continue;

    const troops = emptyUnits();
    const share = 0.5 + 0.3 * rng.next();
    for (const u of UNIT_IDS) if (u !== 'scout') troops[u] = Math.floor(camp.troops[u] * share);
    if (totalUnits(troops) < 10) continue;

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
      departAt: state.time,
      arriveAt: state.time + marchHours(state, distance(camp, target), armySpeed(troops)),
    });
    camp.barbarian.grudge *= 0.5;
    return;
  }
}

/** The moment the Watchtower sees this army coming at a player village, or Infinity if there is nothing (more) to see. */
export function spottedAt(state: GameState, m: Movement): number {
  if (m.spotted || (m.kind !== 'raid' && m.kind !== 'assault')) return Infinity;
  const target = state.villages[m.toId];
  if (target?.owner !== 'player' || state.villages[m.homeId]?.owner === 'player') return Infinity;
  const warning = watchtowerWarning(target.buildings.watchtower);
  return warning > 0 ? m.arriveAt - warning : Infinity;
}

/**
 * Marks incoming attacks on player villages as spotted the moment they are within the
 * Watchtower's warning time, and logs a warning.
 */
export function spotIncoming(state: GameState, events: GameEvent[]): void {
  for (const m of playerVillages(state).flatMap((v) => marchesTo(state, v.id))) {
    if (spottedAt(state, m) > state.time + 1e-9) continue;
    const target = state.villages[m.toId];
    const from = state.villages[m.homeId];
    m.spotted = true;
    events.push({
      at: state.time,
      kind: 'warning',
      villageId: target.id,
      text: `Watchtower: ${from && from.owner !== 'barbarian' ? `an army of ${ownerName(state, from.owner)} from ${from.name}` : `a war party from ${from?.name ?? 'the wilds'}`} (${describeStrength(totalUnits(m.troops), target.buildings.watchtower)}) is coming to ${target.name}. It strikes on ${whenText(m.arriveAt)}.`,
    });
  }
}

/** How precisely the Watchtower can count an incoming army. */
export function describeStrength(count: number, watchtowerLevel: number): string {
  if (watchtowerLevel >= 6) return `${count} troops`;
  if (watchtowerLevel >= 3) return `about ${Math.round(count * 0.8)}–${Math.round(count * 1.25)} troops`;
  return count < 100 ? 'a small band' : count < 400 ? 'a sizeable force' : count < 2000 ? 'a great army' : 'a horde';
}
