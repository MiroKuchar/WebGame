import { useMemo } from 'react';
import type { BattlePlan } from '../../data/tactics';
import type { UnitCounts } from '../../data/units';
import { totalUnits } from '../../engine/army';
import { predictBattle } from '../../engine/combat/predict';
import type { DefenderEstimate } from '../../engine/intel';
import type { LeaderBonus } from '../../engine/combat/modifiers';
import type { BattleMission } from '../../engine/types';
import type { RealmMods } from '../../engine/realm';

/** Live forecast for the battle planner. Recomputed only when troops, plan or intel change. */
export function usePrediction(
  mission: BattleMission,
  troops: UnitCounts,
  plan: BattlePlan,
  estimate: DefenderEstimate,
  loyalty = 100,
  leader?: LeaderBonus,
  realm?: RealmMods,
  hidden = 0,
) {
  return useMemo(
    () =>
      totalUnits(troops) === 0
        ? null
        : predictBattle({ mission, attacker: troops, plan, defenders: estimate, traits: estimate.knownTraits, loyalty, leader, realm, hidden }),
    [mission, troops, plan, estimate, loyalty, leader, realm, hidden],
  );
}
