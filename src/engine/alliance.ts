import { POST_IDS, type PostId } from '../data/allianceTexts';
import { ask, rule } from './core';
import type { Alliance, AllianceId, Check, GameState, Owner, Side, TribeId } from './types';

/* A side is an owner that stands alone, or an alliance: whoever wins, wins as a side. */

export const isAlliance = (side: Side): side is AllianceId => /^a\d+$/.test(side);

export function allianceOf(state: GameState, owner: Owner): Alliance | undefined {
  if (owner === 'barbarian') return undefined;
  const id = owner === 'player' ? state.playerAlliance : state.tribes[owner]?.alliance;
  return id ? state.alliances[id] : undefined;
}

export const sideOf = (state: GameState, owner: Owner): Side => allianceOf(state, owner)?.id ?? owner;
export const allied = (state: GameState, a: Owner, b: Owner): boolean => a !== b && !!allianceOf(state, a) && allianceOf(state, a) === allianceOf(state, b);
/** The owners that make up a side. */
export const membersOf = (state: GameState, side: Side): readonly Owner[] => (isAlliance(side) ? (state.alliances[side]?.members ?? []) : [side]);
export const onSide = (state: GameState, side: Side | undefined, owner: Owner): boolean => !!side && owner !== 'barbarian' && sideOf(state, owner) === side;

// ---------- members ----------

/** May this member hold a post? Leaders lead; the sworn hold none. */
export const mayHoldPost = (a: Alliance, o: Owner): boolean => a.members.indexOf(o) > 0 && !a.submitted.includes(o);
export const postOf = (a: Alliance, o: Owner): PostId | undefined => POST_IDS.find((p) => a.posts[p] === o);
/** How many may join one alliance freely. Clans that submitted do not count towards it. */
export const memberLimit = (state: GameState): number => ask(state, 'memberLimit');
export const freePlaces = (state: GameState, a: Alliance): number => memberLimit(state) - (a.members.length - a.submitted.length);

// ---------- may the player do this? ----------

export const checkFound = (state: GameState, name: string): Check => ask(state, 'checkFound', name);
export const checkInvite = (state: GameState, tribe: TribeId): Check => ask(state, 'checkInvite', tribe);
export const checkJoin = (state: GameState, id: AllianceId): Check => ask(state, 'checkJoin', id);
export const checkTarget = (state: GameState, side: Side | null): Check => ask(state, 'checkTarget', side);
export const checkEdit = (state: GameState, text: { name: string; tag: string }): Check => ask(state, 'checkEdit', text.name, text.tag);
/** Would this clan submit to that side now? */
export const submissionAnswer = (state: GameState, tribe: TribeId, side: Side): Check => ask(state, 'submissionAnswer', tribe, side);
/** How many times the people of its own side a clan must face to give in, at this point of the game. */
export const submitRatio = (state: GameState): number => ask(state, 'submitRatio');

// ---------- who rules the land ----------

export interface SideStanding {
  side: Side;
  villages: number;
  /** Of all settled villages, 0–1. */
  share: number;
}

/** Settled villages by side, the largest first. Barbarian villages, untaken shrines and oases do not count. */
export const sideStandings = (state: GameState): { total: number; sides: SideStanding[] } => ask(state, 'sideStandings');
/** Villages a side needs, of this many settled ones. */
export const villagesToRule = (total: number): number => rule('villagesToRule', total);
