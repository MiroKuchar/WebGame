import type { GameState } from './types';

/** Test helper: removes the rival tribes and their villages, to test the player's mechanics alone. Mutates state. */
export function withoutRivals(s: GameState): GameState {
  for (const id of [...s.villageOrder]) {
    if (s.villages[id].owner !== 'player' && s.villages[id].owner !== 'barbarian') delete s.villages[id];
  }
  s.villageOrder = s.villageOrder.filter((id) => s.villages[id]);
  s.tribes = {};
  s.tribeOrder = [];
  s.pacts = [];
  return s;
}
