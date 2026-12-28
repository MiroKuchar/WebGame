import { act } from './core';
import type { ActionResult, GameAction, GameState } from './types';

/** The one way to change a world: does what the player asks, or lets time pass. The given state stays as it was. */
export const applyAction = (state: GameState, action: GameAction): ActionResult => act(state, action);
