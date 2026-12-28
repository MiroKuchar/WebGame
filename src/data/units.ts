import type { Resources } from './resources';

export const UNIT_IDS = [
  'spear',
  'sword',
  'axe',
  'archer',
  'scout',
  'lightCav',
  'mountedArcher',
  'heavyCav',
  'ram',
  'catapult',
  'noble',
  'wolf',
  'boar',
  'bear',
  'warden',
  'knight',
] as const;
export type UnitId = (typeof UNIT_IDS)[number];
export type UnitCounts = Record<UnitId, number>;

/**
 * What a unit is, for plans and traits. Attack comes in three kinds: infantry (infantry, siege, beasts),
 * cavalry and ranged. Every unit has a defense value against each kind.
 */
export type UnitClass = 'infantry' | 'ranged' | 'cavalry' | 'siege' | 'scout' | 'beast';
export type AttackKind = 'inf' | 'cav' | 'arch';
export const attackKind = (cls: UnitClass): AttackKind => (cls === 'cavalry' ? 'cav' : cls === 'ranged' ? 'arch' : 'inf');

export const TRAINING_BUILDINGS = ['barracks', 'stable', 'workshop', 'lodge'] as const;
export type TrainingBuilding = (typeof TRAINING_BUILDINGS)[number];

export interface UnitDef {
  id: UnitId;
  name: string;
  /** Plural for reports ("3 Spearmen"). */
  plural: string;
  icon: string;
  description: string;
  class: UnitClass;
  /** Rides a horse: counts as mounted for flanking, pursuit and riding speed. */
  mounted?: boolean;
  attack: number;
  /** Defense against infantry attack. */
  defInf: number;
  /** Defense against cavalry attack. */
  defCav: number;
  /** Defense against archer attack. */
  defArch: number;
  /** Map tiles per game hour (at 1× marching). */
  speed: number;
  /** Resources carried home from a won battle. */
  carry: number;
  /** Grain eaten per game hour: ten foot soldiers eat one. */
  upkeep: number;
  cost: Resources;
  /** Training points one unit needs. The building produces points every game hour. */
  trainPoints: number;
  building: TrainingBuilding;
  /** Level of the training building needed. */
  buildingLevel: number;
  /** Beasts of the oases and guardians of the shrines. Nobody can train them. */
  wild?: boolean;
  /** Resources a slain beast is worth (hides, tusks, meat). */
  bounty?: number;
}

type Stats = Pick<UnitDef, 'attack' | 'defInf' | 'defCav' | 'defArch' | 'speed' | 'carry' | 'upkeep' | 'trainPoints' | 'buildingLevel'>;

const unit = (
  id: UnitId,
  name: string,
  plural: string,
  icon: string,
  cls: UnitClass,
  building: TrainingBuilding,
  cost: [number, number, number, number],
  s: Stats,
  description: string,
  mounted = false,
): UnitDef => ({
  id,
  name,
  plural,
  icon,
  class: cls,
  building,
  cost: { timber: cost[0], clay: cost[1], ore: cost[2], grain: cost[3] },
  description,
  ...(mounted ? { mounted } : {}),
  ...s,
});

const beast = (id: UnitId, name: string, plural: string, icon: string, description: string, attack: number, defInf: number, defCav: number, bounty: number): UnitDef => ({
  id,
  name,
  plural,
  icon,
  description,
  class: 'beast',
  attack,
  defInf,
  defCav,
  defArch: defInf,
  speed: 8,
  carry: 0,
  upkeep: 0,
  cost: { timber: 0, clay: 0, ore: 0, grain: 0 },
  trainPoints: 0,
  building: 'barracks',
  buildingLevel: Infinity,
  wild: true,
  bounty,
});

const guardian = (id: UnitId, name: string, plural: string, icon: string, cls: UnitClass, description: string, s: Pick<Stats, 'attack' | 'defInf' | 'defCav' | 'defArch' | 'speed'>, mounted = false): UnitDef => ({
  ...beast(id, name, plural, icon, description, 0, 0, 0, 0),
  class: cls,
  ...(mounted ? { mounted } : {}),
  ...s,
});

export const UNITS: Record<UnitId, UnitDef> = {
  spear: unit('spear', 'Spearman', 'Spearmen', 'spear', 'infantry', 'barracks', [20, 14, 6, 8],
    { attack: 10, defInf: 25, defCav: 50, defArch: 30, speed: 3, carry: 25, upkeep: 0.1, trainPoints: 4, buildingLevel: 1 },
    'Cheap defender. The wall of spears riders fear most.'),
  sword: unit('sword', 'Swordsman', 'Swordsmen', 'sword', 'infantry', 'barracks', [14, 12, 24, 8],
    { attack: 20, defInf: 50, defCav: 20, defArch: 45, speed: 2, carry: 15, upkeep: 0.1, trainPoints: 5, buildingLevel: 1 },
    'Defender with shield and sword. Holds against infantry and arrows, slow on the march.'),
  axe: unit('axe', 'Axeman', 'Axemen', 'axe', 'infantry', 'barracks', [22, 12, 18, 8],
    { attack: 45, defInf: 10, defCav: 5, defArch: 10, speed: 3, carry: 30, upkeep: 0.1, trainPoints: 5, buildingLevel: 2 },
    'The infantry attacker. Hits hard and carries loot, but defends poorly.'),
  archer: unit('archer', 'Archer', 'Archers', 'archer', 'ranged', 'barracks', [26, 10, 16, 8],
    { attack: 20, defInf: 45, defCav: 35, defArch: 10, speed: 3, carry: 15, upkeep: 0.1, trainPoints: 5, buildingLevel: 3 },
    'Shoots from the walls: a strong defender against infantry and riders, weak against other archers.'),
  scout: unit('scout', 'Scout', 'Scouts', 'scout', 'scout', 'barracks', [10, 12, 6, 6],
    { attack: 0, defInf: 2, defCav: 1, defArch: 2, speed: 9, carry: 0, upkeep: 0.1, trainPoints: 3, buildingLevel: 2 },
    'Sent alone, reveals a target. More survivors reveal more, up to hidden traits.'),
  lightCav: unit('lightCav', 'Light Cavalry', 'Light Cavalry', 'lightCav', 'cavalry', 'stable', [40, 30, 44, 16],
    { attack: 75, defInf: 20, defCav: 25, defArch: 20, speed: 7, carry: 70, upkeep: 0.2, trainPoints: 12, buildingLevel: 1 },
    'Fast raider with the biggest saddlebags. Eats more grain.', true),
  mountedArcher: unit('mountedArcher', 'Mounted Archer', 'Mounted Archers', 'mountedArcher', 'ranged', 'stable', [48, 28, 40, 16],
    { attack: 70, defInf: 25, defCav: 20, defArch: 35, speed: 6, carry: 45, upkeep: 0.2, trainPoints: 13, buildingLevel: 3 },
    'Shoots from the saddle. Its arrows are best against walls of swords.', true),
  heavyCav: unit('heavyCav', 'Heavy Cavalry', 'Heavy Cavalry', 'heavyCav', 'cavalry', 'stable', [52, 44, 84, 24],
    { attack: 100, defInf: 90, defCav: 40, defArch: 80, speed: 5, carry: 50, upkeep: 0.3, trainPoints: 20, buildingLevel: 5 },
    'Armoured knights: strong in attack and in defense, but costly and hungry.', true),
  ram: unit('ram', 'Ram', 'Rams', 'ram', 'siege', 'workshop', [60, 36, 32, 12],
    { attack: 4, defInf: 15, defCav: 25, defArch: 15, speed: 2, carry: 0, upkeep: 0.2, trainPoints: 16, buildingLevel: 1 },
    'Batters the wall during the battle. After a won assault the wall stays damaged.'),
  catapult: unit('catapult', 'Catapult', 'Catapults', 'catapult', 'siege', 'workshop', [60, 76, 28, 16],
    { attack: 60, defInf: 60, defCav: 30, defArch: 60, speed: 2, carry: 0, upkeep: 0.3, trainPoints: 20, buildingLevel: 3 },
    'After a won assault, wrecks a building of your choice.'),
  noble: unit('noble', 'Noble', 'Nobles', 'noble', 'infantry', 'lodge', [1100, 1300, 1300, 900],
    { attack: 20, defInf: 40, defCav: 30, defArch: 40, speed: 2, carry: 0, upkeep: 4, trainPoints: 300, buildingLevel: 1 },
    'In a won assault, each surviving Noble lowers loyalty by 20–35. At 0 the village joins you.'),
  wolf: beast('wolf', 'Wolf', 'Wolves', 'wolf', 'Hunts in packs around the oases.', 20, 25, 20, 4),
  boar: beast('boar', 'Boar', 'Boars', 'boar', 'Thick-skinned and stubborn.', 30, 45, 35, 7),
  bear: beast('bear', 'Bear', 'Bears', 'bear', 'The lord of the deep woods.', 60, 90, 70, 16),
  warden: guardian('warden', 'Warden', 'Wardens', 'warden', 'infantry', 'Sworn to a relic shrine for life. One Warden holds the gate against ten men.',
    { attack: 130, defInf: 250, defCav: 220, defArch: 230, speed: 4 }),
  knight: guardian('knight', 'Relic Knight', 'Relic Knights', 'knight', 'cavalry', 'Rides out at anyone who settles in sight of a shrine. Four Light Cavalry in one saddle.',
    { attack: 300, defInf: 120, defCav: 110, defArch: 110, speed: 6 }, true),
};

export const emptyUnits = (): UnitCounts => ({ spear: 0, sword: 0, axe: 0, archer: 0, scout: 0, lightCav: 0, mountedArcher: 0, heavyCav: 0, ram: 0, catapult: 0, noble: 0, wolf: 0, boar: 0, bear: 0, warden: 0, knight: 0 });

/** Units a tribe can train (not beasts or guardians). */
export const TRAINABLE_IDS = UNIT_IDS.filter((id) => !UNITS[id].wild);

/** Units that fight (not scouts, Nobles or beasts). */
export const FIGHTER_IDS = TRAINABLE_IDS.filter((id) => id !== 'scout' && id !== 'noble');

export const unitLabel = (id: UnitId, n: number): string => `${n} ${n === 1 ? UNITS[id].name : UNITS[id].plural}`;

/** Training points a building produces per game hour at a given level (at 1× training). */
export const trainingPointsPerHour = (level: number): number => (level <= 0 ? 0 : Math.round(100 * Math.pow(1.12, level - 1)));
