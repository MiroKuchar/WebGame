import { create } from 'zustand';
import { END_GAME_LATEST, END_GAME_RELICS, END_GAME_SHARE } from '../data/endgame';
import { applyAction } from '../engine/actions';
import { raceOf } from '../engine/realm';
import type { GameState } from '../engine/types';
import { observedWorld, useGame, type ObserverSettings } from './gameStore';

/** A side is about to win: it holds half of the land, or is one relic short. */
export function endGameBegun(state: GameState): boolean {
  const { land, relics } = raceOf(state);
  return !!state.outcome || state.time >= END_GAME_LATEST || land.share >= END_GAME_SHARE || relics.count >= END_GAME_RELICS;
}

/** Game hours played between two looks at the race: the end game is caught early on. */
const STEP_HOURS = 6;

interface EndGame {
  /** The world being played towards its end game; null when none is. */
  progress: { at: number; share: number; relics: number } | null;
  /** Plays a new world of AI clans until its end game begins, then opens it to watch. */
  start(settings: ObserverSettings): Promise<void>;
  cancel(): void;
}

let run = 0;

export const useEndGame = create<EndGame>((set) => ({
  progress: null,

  async start(settings) {
    const mine = ++run;
    set({ progress: { at: 0, share: 0, relics: 0 } });
    try {
      // Let the progress window appear first.
      await pause();
      if (mine !== run) return;
      // The world stays in here until it is ready, so that no screen draws all the hours before.
      let state = observedWorld(settings);
      while (!endGameBegun(state)) {
        const r = applyAction(state, { type: 'advance', to: state.time + STEP_HOURS });
        if (!r.ok) throw new Error(r.error);
        state = r.state;
        const { land, relics } = raceOf(state);
        set({ progress: { at: state.time, share: land.share, relics: relics.count } });
        await pause();
        if (mine !== run) return;
      }
      useGame.getState().openObserved(state);
    } catch (e) {
      if (mine === run) useGame.setState({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (mine === run) set({ progress: null });
    }
  },

  cancel() {
    run++;
    set({ progress: null });
  },
}));

const pause = () => new Promise((r) => setTimeout(r, 0));
