import {
  EXCHANGE_PER_LEVEL,
  expansionSlots,
  hallSpeedFactor,
  merchantsFor,
  storageCapacity,
  cellarCapacity,
  wallBonus,
  watchtowerWarning,
} from '../data/buildings';
import { fieldOutput } from '../data/fields';
import { RESOURCE_INFO } from '../data/resources';
import { trainingPointsPerHour } from '../data/units';
import { researchCap } from '../data/research';
import { oasisSlots } from '../engine/oasis';
import type { ConstructionTarget } from '../engine/types';

/** What a field or building does at a given level. */
export function effectAt(target: ConstructionTarget, level: number): string {
  if (target.type === 'field') {
    return `${fieldOutput(target.kind, level)} ${RESOURCE_INFO[target.kind].name.toLowerCase()} per hour`;
  }
  switch (target.id) {
    case 'hall':
      return `Building ${Math.round((1 - hallSpeedFactor(level)) * 100)}% faster · ${level >= 10 ? 3 : 2} builders · ${oasisSlots(level)} oasis slot${oasisSlots(level) === 1 ? '' : 's'}`;
    case 'warehouse':
      return `Stores ${storageCapacity(level)} wood, clay and iron`;
    case 'granary':
      return `Stores ${storageCapacity(level)} grain`;
    case 'wall':
      return level === 0 ? 'No wall' : `Defenders +${Math.round((wallBonus(level) - 1) * 100)}%`;
    case 'watchtower':
      return level === 0 ? 'No warning: attacks arrive unseen' : `Spots attacks ${watchtowerWarning(level)} day${watchtowerWarning(level) > 1 ? 's' : ''} ahead`;
    case 'barracks':
    case 'stable':
    case 'workshop':
      return level === 0 ? 'Not built' : `${trainingPointsPerHour(level)} training points per hour`;
    case 'market':
      return level === 0 ? 'No merchants' : `${merchantsFor(level)} merchants · trade up to ${level * EXCHANGE_PER_LEVEL} an hour`;
    case 'cellar':
      return level === 0 ? 'Nothing hidden' : `Hides ${cellarCapacity(level)} of each resource from raiders`;
    case 'smithy':
      return level === 0 ? 'Not built' : `Research up to level ${researchCap(level)} · ${Math.round((1 - Math.pow(0.96, level - 1)) * 100)}% faster`;
    case 'lodge':
      return level === 0 ? 'Not built' : `${expansionSlots(level)} Noble slot${expansionSlots(level) > 1 ? 's' : ''} · ${trainingPointsPerHour(level)} training points per hour`;
  }
}

