import { QUEST_TEXTS, type QuestText } from '../data/quests';
import { ask } from './core';
import type { GameState } from './types';

/** The goal the guide is at, if any are left. */
export const currentQuest = (state: GameState): QuestText | undefined => QUEST_TEXTS[state.quests.current];
/** Has the player done what this goal asks for? */
export const questDone = (state: GameState, quest: QuestText): boolean => ask(state, 'questDone', QUEST_TEXTS.indexOf(quest));
