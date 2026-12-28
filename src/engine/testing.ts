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
  s.alliances = {};
  s.playerAlliance = undefined;
  // Alone, the player would rule the land after a day.
  s.playOn = true;
  return s;
}

/** Test helper: the action that moves the clock one game hour on. */
export const nextHour = (s: GameState) => ({ type: 'advance' as const, to: Math.floor(s.time + 1e-6) + 1 });

/** Test helper: game hours to cover a distance at a speed (tiles per game hour), in spring at 1× marching. */
export const travelHours = (dist: number, speed: number): number => dist / speed;

/** Test helper: jumps the clock to a game hour, as if every village had been settled there. Mutates state. */
export function setTime(s: GameState, time: number): GameState {
  s.time = time;
  for (const id of s.villageOrder) s.villages[id].settledAt = time;
  return s;
}
