import { afterAll, beforeAll, expect, it } from 'vitest';
import { END_GAME_LATEST, END_GAME_RELICS, END_GAME_SHARE } from '../data/endgame';
import { readAnew } from '../engine/core';
import { raceNews } from '../engine/news';
import { raceOf } from '../engine/realm';
import { useEndGame } from './endgame';
import { useGame } from './gameStore';

/* As the game does it: the engine keeps the world between the steps. */
beforeAll(() => readAnew(false));
afterAll(() => readAnew(true));

it.each([
  [1, 'normal'],
  [2, 'hard'],
] as const)('opens a watched world as its end game begins, with the winner still open (seed %i, %s)', async (seed, difficulty) => {
  useGame.setState({ game: null });
  await useEndGame.getState().start({ seed, difficulty, size: 'small' });
  const game = useGame.getState().game!;
  expect(useGame.getState().error).toBeNull();
  expect(useEndGame.getState().progress).toBeNull();
  expect(game.observer).toBe(true);
  expect(game.outcome).toBeUndefined();
  expect(game.time).toBeLessThan(END_GAME_LATEST);
  const { land, relics } = raceOf(game);
  expect(land.share >= END_GAME_SHARE || relics.count >= END_GAME_RELICS).toBe(true);
  expect(raceNews(game).at(-1)!.parts[0]).toEqual({ clan: land.side });
  expect(game.reports.length).toBeGreaterThan(0);
  expect(game.worldHistory!.length).toBeGreaterThan(20);
});

it('stops when cancelled, and opens nothing', async () => {
  useGame.setState({ game: null });
  const playing = useEndGame.getState().start({ seed: 1, difficulty: 'normal', size: 'small' });
  setTimeout(() => useEndGame.getState().cancel(), 60);
  await playing;
  expect(useGame.getState().game).toBeNull();
  expect(useEndGame.getState().progress).toBeNull();
});
