import type { UnitCounts } from '../data/units';
import type { LeaderBonus } from './battle';
import { ask, rule } from './core';
import type { Check, GameState, Village, VillageId, Warlord } from './types';

/** Health the Hero gets back each game hour. */
export const healPerHour = (w: Warlord): number => rule('healPerHour', w);
/** Can the Hero lead an army out of this village now? */
export const canLead = (state: GameState, village: VillageId): Check => ask(state, 'canLead', village);
/** What the Hero adds to an army they lead: stats and talents. */
export const leaderBonus = (w: Warlord, target: Village): LeaderBonus => rule('leaderBonus', w, target);
/** Defense multiplier the Hero gives the village they are in. */
export const guardBonus = (state: GameState, v: Village): number => ask(state, 'guardBonus', v.id);
/** Talents the Hero may still pick. */
export const talentsPending = (w: Warlord): number => rule('talentsPending', w);
/** Experience for the enemies slain. */
export const xpForKills = (losses: UnitCounts): number => rule('xpForKills', losses);
