import type { UnitClass, UnitId } from './units';

/**
 * The five peoples a tribe can belong to. They all train the same units; each has two
 * small strengths. The numbers are tuned by `npm run balance` so that none is ahead overall.
 */
export const CULTURE_IDS = ['norse', 'slavs', 'magyars', 'franks', 'celts'] as const;
export type CultureId = (typeof CULTURE_IDS)[number];

export interface CultureDef {
  id: CultureId;
  name: string;
  /** "Norse" → "a Norse village". */
  adjective: string;
  icon: string;
  /** Roof colour of their villages. */
  roof: string;
  /** One line for the menu. */
  tagline: string;
  /** What the culture does, as bullet points. */
  perks: string[];
  /** Attack multiplier for units of a class. */
  classAttack: Partial<Record<UnitClass, number>>;
  /** Attack multiplier for mounted units (cavalry and mounted archers). */
  mountedAttack: number;
  /** Defense multiplier for units of a class (when defending). */
  classDefense: Partial<Record<UnitClass, number>>;
  /** Multiplies the Wall's defense bonus. */
  wallStrength: number;
  /** Cost multiplier for building the Wall. */
  wallCost: number;
  /** Multiplies what troops carry home. */
  carry: number;
  /** Extra tiles per hour for mounted units. */
  mountedSpeed: number;
  /** Multiplies construction time. */
  buildTime: number;
  /** Multiplies the loyalty their Nobles take away. */
  noblePower: number;
  /** Multiplies their scouts' strength in the scout clash. */
  scoutPower: number;
  /** How the rival AI tilts its army towards the culture's strengths. */
  aiTilt: Partial<Record<UnitId, number>>;
  /** Village names: a start and an end are joined. */
  placeStart: string[];
  placeEnd: string[];
  /** First names of chieftains and heroes. */
  people: string[];
}

const base = {
  classAttack: {},
  mountedAttack: 1,
  classDefense: {},
  wallStrength: 1,
  wallCost: 1,
  carry: 1,
  mountedSpeed: 0,
  buildTime: 1,
  noblePower: 1,
  scoutPower: 1,
  aiTilt: {},
} satisfies Partial<CultureDef>;

export const CULTURES: Record<CultureId, CultureDef> = {
  norse: {
    ...base,
    id: 'norse',
    name: 'Norse',
    adjective: 'Norse',
    icon: 'ship',
    roof: '#7a4a2c',
    tagline: 'Raiders from the fjords. They strike hard and sail home heavy.',
    perks: ['Infantry +8% attack', 'Troops carry 20% more loot'],
    classAttack: { infantry: 1.08 },
    carry: 1.2,
    aiTilt: { axe: 1.3 },
    placeStart: ['Skar', 'Hald', 'Ulf', 'Rav', 'Stor', 'Ask', 'Brim', 'Frey', 'Hvit', 'Sol', 'Eld', 'Torn', 'Kol', 'Var'],
    placeEnd: ['vik', 'by', 'heim', 'stad', 'fjord', 'holm', 'dal'],
    people: ['Halvard', 'Sigrid', 'Torstein', 'Ingrid', 'Eirik', 'Astrid', 'Leif', 'Gunnhild'],
  },
  slavs: {
    ...base,
    id: 'slavs',
    name: 'Slavs',
    adjective: 'Slavic',
    icon: 'tree',
    roof: '#5d6b3a',
    tagline: 'Fortified gords in the deep forests. Slow to fall, quick to rebuild.',
    perks: ['Wall counts 30% higher', 'Wall costs 20% less'],
    wallStrength: 1.3,
    wallCost: 0.8,
    aiTilt: {},
    placeStart: ['Veli', 'Bel', 'Zlat', 'Dobr', 'Rad', 'Mil', 'Stara', 'Nova', 'Krasn', 'Bor', 'Lip', 'Ost', 'Vys', 'Hrad'],
    placeEnd: ['grad', 'ov', 'ice', 'no', 'in', 'ava', 'ets'],
    people: ['Radomir', 'Vesna', 'Bogdan', 'Ludmila', 'Mirko', 'Dobrava', 'Stanislav', 'Zora'],
  },
  magyars: {
    ...base,
    id: 'magyars',
    name: 'Magyars',
    adjective: 'Magyar',
    icon: 'mountedArcher',
    roof: '#8a6a2a',
    tagline: 'Horse archers of the great plain. Here today, gone tomorrow.',
    perks: ['Cavalry and mounted archers +6% attack', 'Mounted units ride 1 tile an hour faster'],
    mountedAttack: 1.06,
    mountedSpeed: 1,
    aiTilt: { lightCav: 1.3, mountedArcher: 1.3 },
    placeStart: ['Kő', 'Szent', 'Fehér', 'Nagy', 'Kis', 'Vér', 'Arany', 'Sár', 'Tisza', 'Hegy', 'Eger', 'Szil', 'Bár', 'Ond'],
    placeEnd: ['vár', 'háza', 'falva', 'szeg', 'hely', 'telek'],
    people: ['Bence', 'Réka', 'Zoltán', 'Emese', 'Levente', 'Csenge', 'Botond', 'Enikő'],
  },
  franks: {
    ...base,
    id: 'franks',
    name: 'Franks',
    adjective: 'Frankish',
    icon: 'fleur',
    roof: '#3d5a80',
    tagline: 'Builders and lawgivers. Their towns grow fast and their word carries weight.',
    perks: ['Construction 10% faster', 'Nobles sway loyalty 15% more'],
    buildTime: 0.9,
    noblePower: 1.15,
    aiTilt: { heavyCav: 1.3 },
    placeStart: ['Beau', 'Mont', 'Roche', 'Belle', 'Ver', 'Clair', 'Fonte', 'Haute', 'Mar', 'Chaste', 'Neuf', 'Val', 'Sau', 'Lan'],
    placeEnd: ['mont', 'ville', 'court', 'bourg', 'fort', 'val', 'lieu'],
    people: ['Arnaud', 'Adela', 'Thierry', 'Ermengarde', 'Baudouin', 'Clotilde', 'Gautier', 'Aude'],
  },
  celts: {
    ...base,
    id: 'celts',
    name: 'Celts',
    adjective: 'Celtic',
    icon: 'knot',
    roof: '#2f6b5a',
    tagline: 'Hill clans who know every path. Nothing moves in their woods unseen.',
    perks: ['Scouts are twice as strong', 'Archers +10% defense'],
    classDefense: { ranged: 1.1 },
    scoutPower: 2,
    aiTilt: { archer: 1.15 },
    placeStart: ['Dun', 'Kil', 'Aber', 'Bally', 'Glen', 'Inver', 'Ard', 'Carn', 'Lis', 'Tor', 'Bryn', 'Pen', 'Strath', 'Ros'],
    placeEnd: ['more', 'beg', 'dare', 'ross', 'glas', 'vale', 'loch'],
    people: ['Bran', 'Aine', 'Cormac', 'Brigid', 'Fergus', 'Niamh', 'Owain', 'Rhiannon'],
  },
};
