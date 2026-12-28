import type { UnitCounts } from '../data/units';
import { rule } from './core';
import type { BattleReport, ClanPhase, VillageRole } from './types';

/* What the clans are up to, in words. */

export const PHASE_NAME: Record<ClanPhase, string> = { opening: 'Opening', farming: 'Farming', buildup: 'Building up', expansion: 'Expanding' };
export const ROLE_NAME: Record<VillageRole, string> = { offense: 'Offense', defense: 'Defense', hybrid: 'Mixed' };

/** "Joint strike, army 2 of 3". */
export const waveLabel = (w: NonNullable<BattleReport['wave']>): string => (w.noble ? `Noble train, army ${w.n} of ${w.of}` : `Joint strike, army ${w.n} of ${w.of}`);

/** The part of an army that attacks, and the part that defends. */
export const offenseOf = (troops: UnitCounts): UnitCounts => rule('offenseOf', troops);
export const defenseOf = (troops: UnitCounts): UnitCounts => rule('defenseOf', troops);
