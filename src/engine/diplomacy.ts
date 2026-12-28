import type { Resources } from '../data/resources';
import { PERSONALITIES, PLAYER_COLOR } from '../data/tribes';
import { allied, isAlliance } from './alliance';
import { ask, rule } from './core';
import type { Check, GameState, Owner, Pact, Side, Tribe, TribeId, VillageId } from './types';

export const isTribe = (owner: Owner): owner is TribeId => owner !== 'player' && owner !== 'barbarian';
export const aliveTribes = (state: GameState): Tribe[] => state.tribeOrder.map((id) => state.tribes[id]).filter((t) => t.fallen === undefined);

/** What to call an owner, or an alliance. */
export function ownerName(state: GameState, owner: Side): string {
  if (isAlliance(owner)) return state.alliances[owner]?.name ?? 'a broken alliance';
  if (owner === 'player') return 'your tribe';
  if (owner === 'barbarian') return 'barbarians';
  return state.tribes[owner]?.name ?? 'a lost tribe';
}

export function ownerColor(state: GameState, owner: Side): string {
  if (isAlliance(owner)) return state.alliances[owner]?.color ?? '#888';
  if (owner === 'player') return PLAYER_COLOR;
  if (owner === 'barbarian') return '#c99a52';
  return state.tribes[owner]?.color ?? '#888';
}

// ---------- pacts and feelings ----------

export const findPact = (state: GameState, a: Owner, b: Owner): Pact | undefined => state.pacts.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
/** Do these two keep the peace: by a pact, or as members of one alliance? */
export const hasPact = (state: GameState, a: Owner, b: Owner): boolean => allied(state, a, b) || !!findPact(state, a, b);
export const attitude = (tribe: Tribe, towards: Owner): number => tribe.attitude[towards] ?? PERSONALITIES[tribe.personality].baseAttitude;

/** Would this tribe sign a pact with the player now? */
export const pactAnswer = (state: GameState, tribe: TribeId): Check & { needed: number; have: number } => ask(state, 'pactAnswer', tribe);
export const checkTribute = (state: GameState, village: VillageId, tribe: TribeId, goods: Resources): Check => ask(state, 'checkTribute', village, tribe, goods);
/** Attitude a tribute would buy. */
export const tributeGain = (tribe: Tribe, goods: Resources): number => rule('tributeGain', tribe, goods);

// ---------- strength ----------

export interface Standing {
  owner: Owner;
  villages: number;
  population: number;
  might: number;
  score: number;
}

export const standing = (state: GameState, owner: Owner): Standing => ask(state, 'standing', owner);
/** Player and every living tribe, strongest first. */
export const rankings = (state: GameState): Standing[] => ask(state, 'rankings');
/** The owner far ahead of the rest, if any. */
export const dominantOwner = (state: GameState): Owner | null => ask(state, 'dominantOwner');
