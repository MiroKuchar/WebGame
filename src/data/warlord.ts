export const STAT_IDS = ['might', 'guard', 'cunning'] as const;
export type StatId = (typeof STAT_IDS)[number];

export const STATS: Record<StatId, { name: string; icon: string; description: string }> = {
  might: { name: 'Might', icon: '⚔️', description: '+1% attack for the army the Hero leads, per point.' },
  guard: { name: 'Guard', icon: '🛡️', description: '+1% defense for the village the Hero is in, per point.' },
  cunning: { name: 'Cunning', icon: '🦊', description: '+3% loot for the army the Hero leads, per point.' },
};

export const TALENT_IDS = ['ambusher', 'warcaller', 'trickster', 'quartermaster', 'beastmaster', 'ironhide'] as const;
export type TalentId = (typeof TALENT_IDS)[number];

export interface TalentDef {
  id: TalentId;
  name: string;
  icon: string;
  description: string;
}

export const TALENTS: Record<TalentId, TalentDef> = {
  ambusher: { id: 'ambusher', name: 'Ambusher', icon: '🪤', description: 'Armies the Hero leads strike first: defenders −15% in the opening.' },
  warcaller: { id: 'warcaller', name: 'Warcaller', icon: '📯', description: 'The Hero’s horn holds the line: armies the Hero leads lose 8% fewer troops.' },
  trickster: { id: 'trickster', name: 'Trickster', icon: '💨', description: 'Smoke blinds the archers: defending archers −30% in the opening, −10% after.' },
  quartermaster: { id: 'quartermaster', name: 'Quartermaster', icon: '🎒', description: 'Armies the Hero leads arrive 1 turn sooner (never under 1).' },
  beastmaster: { id: 'beastmaster', name: 'Beastmaster', icon: '🐾', description: '+40% attack against beasts at the oases.' },
  ironhide: { id: 'ironhide', name: 'Ironhide', icon: '🪨', description: 'The Hero takes half the wounds and heals twice as fast.' },
};

/** Levels at which the Warlord learns a new talent. */
export const TALENT_LEVELS = [3, 6, 9, 12, 15];

/** Experience needed to go from `level` to the next. */
export const xpToNext = (level: number): number => Math.round(40 * Math.pow(level, 1.5));
export const POINTS_PER_LEVEL = 2;
export const START_POINTS = 3;
/** Below this health the Hero cannot lead an army. */
export const MIN_HEALTH_TO_LEAD = 30;
export const HEAL_PER_TURN = 8;
/** The Hero rides: alone the Hero covers this many tiles a turn. */
export const WARLORD_SPEED = 7;
