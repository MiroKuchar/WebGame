import { levelForPeople, levelName } from '../../data/villageLevels';
import { population } from '../../engine/village';
import type { Village } from '../../engine/types';
import { OASIS_NAME, TIER_NAME } from './mapDraw';

/** A village's size level: 1–6 by its people, or 1–4 by the strength of a barbarian camp. */
export const villageLevel = (v: Village): number => (v.owner === 'barbarian' ? (v.barbarian?.tier ?? 1) : levelForPeople(population(v)));

/** What kind of place it is, in words: "Town", "Barbarian stronghold", "Relic shrine". Anyone can see this from afar. */
export function villageKind(v: Village): string {
  if (v.relic) return 'Relic shrine';
  if (v.oasis) return OASIS_NAME[v.oasis.tier];
  return v.owner === 'barbarian' ? TIER_NAME[villageLevel(v)] : levelName(villageLevel(v));
}
