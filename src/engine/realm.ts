import { DOMINION_HOLD_HOURS } from '../data/alliances';
import type { CultureId } from '../data/cultures';
import { RELIC_HOLD_HOURS, RELIC_IDS, type RelicId } from '../data/relics';
import type { UnitClass, UnitId } from '../data/units';
import { membersOf, sideOf, sideStandings } from './alliance';
import { ask, rule } from './core';
import type { GameState, Owner, Side, Village } from './types';
import { relicHolder, relicsOf } from './world';

/** What cultures and relics add to a battle between an attacking owner and a defending village. */
export interface RealmMods {
  att: number;
  def: number;
  /** Attack multiplier per unit class. */
  attClass: Partial<Record<UnitClass, number>>;
  /** Attack multiplier for mounted units. */
  attMounted: number;
  /** Defense multiplier per unit class (the defender's culture). */
  defClass: Partial<Record<UnitClass, number>>;
  /** Multiplies the effective wall level. */
  wallFactor: number;
  /** Multiplies the loyalty the attacker's Nobles take away. */
  envoy: number;
  /** Multiplies what the attackers carry home. */
  carry: number;
  /** Smithy research: attack per attacking unit, defense per defending unit. */
  attUnit: Partial<Record<UnitId, number>>;
  defUnit: Partial<Record<UnitId, number>>;
}

/** What both sides' cultures, relics and research add to a battle. */
export const realmMods = (state: GameState, attacker: Owner, defender: Village): RealmMods => ask(state, 'realmMods', attacker, defender.owner);
/** What the two sides' cultures alone add to a battle. */
export const cultureMods = (attacker: CultureId | null, defender: CultureId | null): RealmMods => rule('cultureMods', attacker, defender);

/** Relics a side holds together. */
export const sideRelics = (state: GameState, side: Side): RelicId[] => membersOf(state, side).flatMap((o) => relicsOf(state, o));
/** The side that holds enough relics to win, if any. */
export const relicLeader = (state: GameState): Side | null => ask(state, 'relicLeader');

/** The side with the most settled villages, and the one with the most relics (none while all are guarded). */
export function raceOf(state: GameState): { land: { side: Side; share: number }; relics: { side: Side | null; count: number } } {
  const { side, share } = sideStandings(state).sides[0];
  const held = new Map<Side, number>();
  for (const id of RELIC_IDS) {
    const shrine = relicHolder(state, id);
    if (shrine) held.set(sideOf(state, shrine.owner), (held.get(sideOf(state, shrine.owner)) ?? 0) + 1);
  }
  const [relicSide, count] = [...held].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return { land: { side, share }, relics: { side: relicSide, count } };
}

/** Game hours until the relics, or the villages, that a side holds win it the game. null: nobody is about to. */
export const relicCountdown = (state: GameState): number | null => (state.relicRace ? Math.max(0, RELIC_HOLD_HOURS - (state.time - state.relicRace.since)) : null);
export const dominionCountdown = (state: GameState): number | null => (state.dominion ? Math.max(0, DOMINION_HOLD_HOURS - (state.time - state.dominion.since)) : null);
