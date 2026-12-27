import { SAVE_VERSION, type GameState, type Owner } from './types';

/** The oldest save this version can still open. */
export const OLDEST_SAVE = 10;

/** Brings an older save up to today's rules, or returns null when it is too old (or too new). */
export function migrate(game: GameState): GameState | null {
  if (game.version === SAVE_VERSION) return game;
  if (game.version < OLDEST_SAVE || game.version > SAVE_VERSION) return null;
  // Version 11 brought alliances, and victories won by a side instead of an owner.
  const race = game.relicRace as unknown as { owner?: Owner; since: number } | undefined;
  return { ...game, version: SAVE_VERSION, alliances: {}, relicRace: race?.owner ? { side: race.owner, since: game.time } : undefined };
}
