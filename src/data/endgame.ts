import { RELICS_TO_WIN } from './relics';

/** Observers can walk in when the end game begins. These are no rules of the engine: they only say when that is. */

/** A side holds this share of all settled villages... */
export const END_GAME_SHARE = 0.5;
/** ...or this many relics, one short of winning. */
export const END_GAME_RELICS = RELICS_TO_WIN - 1;
/** A world that has not come that far by this game hour is opened as it is. */
export const END_GAME_LATEST = 960;
