/** One step of the guide: what to do, how, and what it pays. Whether it is done is for the engine to say. */
export interface QuestText {
  id: string;
  title: string;
  /** What to do and why, in a sentence or two. */
  hint: string;
  /** Where in the game to look. */
  where: 'village' | 'map' | 'reports' | 'warlord' | 'tribes';
  /** Of each resource. */
  reward: number;
}

export const QUEST_TEXTS: readonly QuestText[] = [
  {
    id: 'firstField',
    title: 'Break ground',
    hint: 'Click the woodcutter, clay pit, iron mine or farm around the village and upgrade it. Fields bring in resources all the time.',
    where: 'village',
    reward: 150,
  },
  {
    id: 'allFields',
    title: 'Something of everything',
    hint: 'Bring all four fields (wood, clay, iron, grain) to level 2. Two builders work at once.',
    where: 'village',
    reward: 200,
  },
  {
    id: 'hall3',
    title: 'Raise the Main Building',
    hint: 'Upgrade the Main Building to level 3. It speeds up every build and unlocks the Barracks.',
    where: 'village',
    reward: 250,
  },
  {
    id: 'barracks',
    title: 'A place to muster',
    hint: 'Build the Barracks. It trains your infantry.',
    where: 'village',
    reward: 300,
  },
  {
    id: 'warband',
    title: 'First warband',
    hint: 'Train 40 fighting troops at the Barracks. Axemen carry loot home; Spearmen and Swordsmen guard the village.',
    where: 'village',
    reward: 300,
  },
  {
    id: 'firstRaid',
    title: 'First blood',
    hint: 'Open the map, pick a weak (Tier I) barbarian village near home and win a raid against it. The forecast shows your odds.',
    where: 'map',
    reward: 400,
  },
  {
    id: 'scout',
    title: 'Eyes and ears',
    hint: 'Barracks level 2 trains Scouts. Send 6 or more to a barbarian village: survivors reveal its hidden traits.',
    where: 'map',
    reward: 350,
  },
  {
    id: 'exploit',
    title: 'Strike where it is weak',
    hint: 'Pick a battle plan that exploits a trait your scouts found (the planner marks it ✓), and win.',
    where: 'map',
    reward: 500,
  },
  {
    id: 'warlord',
    title: 'The Hero rides',
    hint: 'Spend your Hero’s points, then tick “Hero leads” when you send an army. Oases full of beasts are good practice.',
    where: 'warlord',
    reward: 500,
  },
  {
    id: 'oasis',
    title: 'Hold the wilds',
    hint: 'With Main Building 5, clear an oasis within 7 tiles and claim it on the map: one resource grows by a quarter.',
    where: 'map',
    reward: 600,
  },
  {
    id: 'lodge',
    title: 'Seat of learning',
    hint: 'Build the Academy (Main Building 5, Barracks 3). It trains Nobles and gives you room for a second village.',
    where: 'village',
    reward: 800,
  },
  {
    id: 'secondVillage',
    title: 'A second hearth',
    hint: 'Bring a Noble along in a won assault: each lowers loyalty by 20–35. At 0 the village is yours.',
    where: 'map',
    reward: 1000,
  },
  {
    id: 'relics',
    title: 'The relic hunt',
    hint: 'Five shrines keep the relics. Scout one. The side that holds four of them for a day wins the land.',
    where: 'map',
    reward: 1000,
  },
];
