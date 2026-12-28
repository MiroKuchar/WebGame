import { GUARDED_LOYALTY, GUARD_EVERY, GUARD_GROWTH, GUARD_GROWTH_EVERY, GUARD_GROWTH_MAX, GUARD_RANGE, SHRINE_GARRISON, SHRINE_HOST } from '../data/relics';
import { zeroResources } from '../data/resources';
import { defaultPlan } from '../data/tactics';
import { emptyUnits, UNIT_IDS, type UnitCounts } from '../data/units';
import { armySpeed } from './army';
import { whenText } from './calendar';
import { settledVillages, shrinesOf, villagesNear } from './lookup';
import type { GameEvent, GameState, Village } from './types';
import { distance, marchHours } from './world';

/*
 * The guardians of the relic land. Nobody starts there; whoever takes a village near a shrine they still hold
 * is attacked once a day, by a host too strong for one village and meant for a whole alliance to beat.
 */

/** Lands made before the relic land existed keep their old peace. */
export const hasRelicLand = (state: GameState): boolean => state.world.heart !== undefined;

export const middleOf = (state: Pick<GameState, 'world'>): { x: number; y: number } => ({ x: Math.floor(state.world.width / 2), y: Math.floor(state.world.height / 2) });

/** Guardians gather more strength every few hours, up to a limit. */
export const guardStrength = (time: number): number => Math.min(GUARD_GROWTH_MAX, Math.pow(GUARD_GROWTH, Math.floor(time / GUARD_GROWTH_EVERY)));

const grown = (base: UnitCounts, time: number): UnitCounts => {
  const out = emptyUnits();
  for (const u of UNIT_IDS) out[u] = Math.round(base[u] * guardStrength(time));
  return out;
};
/** The host that rides out, and the garrison that keeps a shrine, at this point of the game. */
export const guardHost = (time: number): UnitCounts => grown(SHRINE_HOST, time);
export const shrineGarrison = (time: number): UnitCounts => grown(SHRINE_GARRISON, time);

/** The nearest shrine still held by its guardians that watches over this place, if any. */
export function guardedBy(state: GameState, at: { x: number; y: number }): Village | undefined {
  if (!hasRelicLand(state)) return undefined;
  let best: Village | undefined;
  for (const s of shrinesOf(state)) {
    if (s.owner !== 'barbarian' || distance(s, at) > GUARD_RANGE) continue;
    if (!best || distance(s, at) < distance(best, at)) best = s;
  }
  return best;
}

/** The most loyalty a village can have: few people live around a shrine that is still guarded. */
export const loyaltyCap = (state: GameState, v: Village): number => (v.owner === 'barbarian' && !v.oasis && guardedBy(state, v) ? GUARDED_LOYALTY : 100);

/** Every hour the guardians look for settlers near their shrines, and ride out at those whose day has come. Mutates state. */
export function guardiansTurn(state: GameState, events: GameEvent[]): void {
  if (!hasRelicLand(state)) return;
  const watched = new Set<Village>();
  for (const s of shrinesOf(state)) if (s.owner === 'barbarian') for (const v of villagesNear(state, [s], GUARD_RANGE)) if (v.owner !== 'barbarian') watched.add(v);
  for (const v of settledVillages(state)) if (v.wrathAt !== undefined && !watched.has(v)) v.wrathAt = undefined;
  for (const v of watched) {
    const shrine = guardedBy(state, v)!;
    if (v.wrathAt === undefined) {
      v.wrathAt = state.time + GUARD_EVERY;
      if (v.owner === 'player') events.push({ at: state.time, kind: 'warning', villageId: v.id, text: `The guardians of ${shrine.name} have seen ${v.name}. They ride out on ${whenText(v.wrathAt)}, and every ${GUARD_EVERY} hours after that. Call your allies.` });
      continue;
    }
    if (state.time < v.wrathAt - 1e-9) continue;
    v.wrathAt = state.time + GUARD_EVERY;
    const troops = guardHost(state.time);
    state.movements.push({
      id: `m${state.nextId++}`,
      kind: 'assault',
      plan: defaultPlan('assault'),
      homeId: shrine.id,
      fromId: shrine.id,
      toId: v.id,
      troops,
      loot: zeroResources(),
      departAt: state.time,
      arriveAt: state.time + marchHours(state, distance(shrine, v), armySpeed(troops)),
    });
  }
}
