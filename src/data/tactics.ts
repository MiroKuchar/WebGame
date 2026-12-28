import type { BuildingId } from './buildings';

export const APPROACH_IDS = ['frontal', 'flank', 'night', 'siege'] as const;
export type ApproachId = (typeof APPROACH_IDS)[number];

export const OPENING_IDS = ['advance', 'volley', 'charge', 'feint', 'shield'] as const;
export type OpeningId = (typeof OPENING_IDS)[number];

export const RETREAT_OPTIONS = [0.25, 0.5, 0.75, 1] as const;
export type RetreatAt = (typeof RETREAT_OPTIONS)[number];

export const DOCTRINE_IDS = ['hold', 'sally', 'evacuate', 'hide'] as const;
export type DoctrineId = (typeof DOCTRINE_IDS)[number];

export interface BattlePlan {
  approach: ApproachId;
  opening: OpeningId;
  /** Pull back once this share of the army is lost (1 = never). */
  retreatAt: RetreatAt;
  /** What surviving catapults aim at after a won assault. Default: a random building. */
  catapultTarget?: BuildingId | 'random';
}
/** Night raids only work with a small force. */
export const NIGHT_RAID_MAX_UNITS = 400;

export const defaultPlan = (mission: 'raid' | 'assault'): BattlePlan => ({
  approach: 'frontal',
  opening: 'advance',
  retreatAt: mission === 'raid' ? 0.5 : 1,
});

interface OptionDef {
  name: string;
  icon: string;
  description: string;
  /** Requirement text, shown next to the option. */
  needs?: string;
}

export const APPROACHES: Record<ApproachId, OptionDef> = {
  frontal: { name: 'Frontal', icon: 'frontal', description: 'Straight at the gate. No tricks, no surprises.' },
  flank: {
    name: 'Flank',
    icon: 'flank',
    description: 'Swing around the side. The wall counts half.',
    needs: 'Mounted units give ≥25% of the attack',
  },
  night: {
    name: 'Night Raid',
    icon: 'moon',
    description: 'Strike in the dark: defenders −10%, attackers −5%.',
    needs: `At most ${NIGHT_RAID_MAX_UNITS} troops`,
  },
  siege: {
    name: 'Siege',
    icon: 'tent',
    description: 'Encircle first, then storm: your Rams batter the wall twice as hard. Arrives 1 hour later (at 1× marching).',
    needs: 'At least 1 Ram',
  },
};

export const OPENINGS: Record<OpeningId, OptionDef> = {
  advance: { name: 'Steady Advance', icon: 'march', description: 'No special opening.' },
  volley: {
    name: 'Volley',
    icon: 'archer',
    description: 'Archers open fire: archer attack +50% in the opening.',
    needs: 'Archers and Mounted Archers are ≥20% of the troops',
  },
  charge: {
    name: 'Charge',
    icon: 'lightCav',
    description: 'Cavalry charges first: cavalry attack +30% in the opening.',
    needs: 'Light or Heavy Cavalry give ≥15% of the attack',
  },
  feint: {
    name: 'Feint & Lure',
    icon: 'mask',
    description: 'Fake a retreat to draw defenders out. Costs −10% attack in the opening unless it works.',
    needs: 'At least 5 Axemen or Light Cavalry',
  },
  shield: {
    name: 'Shield Advance',
    icon: 'defense',
    description: 'Advance behind shields: −40% losses but −15% attack in the opening.',
    needs: 'Spearmen and Swordsmen are ≥20% of the troops',
  },
};

export const DOCTRINES: Record<DoctrineId, OptionDef> = {
  hold: { name: 'Hold the Walls', icon: 'wall', description: 'Defend from behind the Wall. The default.' },
  sally: {
    name: 'Sally Out',
    icon: 'attack',
    description: 'Meet attackers in the field: no wall, but defenders +25% in the opening.',
  },
  evacuate: {
    name: 'Evacuate Stores',
    icon: 'crate',
    description: 'Hide resources: raiders can carry off only 40%. Defenders fight at −15%.',
  },
  hide: {
    name: 'Hide Troops',
    icon: 'tree',
    description: 'Troops slip into the woods and do not fight. They are safe, but the village is looted.',
  },
};
