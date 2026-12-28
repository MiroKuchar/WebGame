import { ask } from './core';
import type { GameState } from './types';

/** The next thing the player would want to see happen: their builds, research and armies, and the hour's turn. */
export const nextPlayerEventAt = (state: GameState): number => ask(state, 'nextPlayerEventAt');
