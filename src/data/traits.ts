export const TRAIT_IDS = [
  'rottenPalisade',
  'weakFlankGate',
  'revellingGarrison',
  'lowStores',
  'exposedArchers',
  'rashCommander',
  'moat',
  'veterans',
  'watchful',
  'bristlingSpears',
] as const;
export type TraitId = (typeof TRAIT_IDS)[number];

export interface TraitDef {
  id: TraitId;
  name: string;
  icon: string;
  kind: 'weakness' | 'strength';
  /** What the trait is, in the world. */
  description: string;
  /** What it does in battle (shown once the trait is known). */
  effect: string;
}

export const TRAITS: Record<TraitId, TraitDef> = {
  rottenPalisade: {
    id: 'rottenPalisade',
    name: 'Rotten Wall',
    icon: 'rot',
    kind: 'weakness',
    description: 'The wall timbers are rotting.',
    effect: 'Under Siege the Rams bring the rotten wall down: it is ignored and the panicked defenders fight at −15%.',
  },
  weakFlankGate: {
    id: 'weakFlankGate',
    name: 'Weak Flank Gate',
    icon: 'gate',
    kind: 'weakness',
    description: 'A side gate is poorly guarded.',
    effect: 'A Flank attack gains +25% attack.',
  },
  revellingGarrison: {
    id: 'revellingGarrison',
    name: 'Revelling Garrison',
    icon: 'mug',
    kind: 'weakness',
    description: 'The defenders drink late into the night.',
    effect: 'In a Night Raid, defenders fight at −35%.',
  },
  lowStores: {
    id: 'lowStores',
    name: 'Low Stores',
    icon: 'grain',
    kind: 'weakness',
    description: 'Food is running short.',
    effect: 'Under Siege, defenders fight at −30%.',
  },
  exposedArchers: {
    id: 'exposedArchers',
    name: 'Exposed Archers',
    icon: 'target',
    kind: 'weakness',
    description: 'The archers stand in the open.',
    effect: 'A Charge opening halves the defense of defending archers in the opening, and −15% after.',
  },
  rashCommander: {
    id: 'rashCommander',
    name: 'Rash Commander',
    icon: 'rage',
    kind: 'weakness',
    description: 'The chief is quick to anger.',
    effect: 'A Feint & Lure draws the defenders out: the wall is ignored and they fight at −15%.',
  },
  moat: {
    id: 'moat',
    name: 'Moat',
    icon: 'water',
    kind: 'strength',
    description: 'A water-filled ditch circles the walls.',
    effect: 'Frontal attacks and Night Raids face +30% defense.',
  },
  veterans: {
    id: 'veterans',
    name: 'Veterans',
    icon: 'medal',
    kind: 'strength',
    description: 'The garrison has seen many battles.',
    effect: '+15% defense, and a Feint & Lure fails (−15% attack in the opening).',
  },
  watchful: {
    id: 'watchful',
    name: 'Watchful',
    icon: 'eye',
    kind: 'strength',
    description: 'Sentries never sleep.',
    effect: 'Flank attacks and Night Raids are spotted: −20% attack (−25% at night).',
  },
  bristlingSpears: {
    id: 'bristlingSpears',
    name: 'Bristling Spears',
    icon: 'spears',
    kind: 'strength',
    description: 'A hedge of spears guards the approach.',
    effect: 'A Charge opening backfires: cavalry attacks at −40% in the opening.',
  },
};

export const WEAKNESSES = TRAIT_IDS.filter((t) => TRAITS[t].kind === 'weakness');
export const STRENGTHS = TRAIT_IDS.filter((t) => TRAITS[t].kind === 'strength');
