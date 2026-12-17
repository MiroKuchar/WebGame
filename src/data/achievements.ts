/** Achievements: milestones of the player's tribe. Checked at the end of every day. */
export const ACHIEVEMENT_IDS = [
  'breakGround',
  'builder',
  'greatHall',
  'stoneWall',
  'warband',
  'host',
  'firstBlood',
  'raider',
  'plunderer',
  'slayer',
  'holdTheLine',
  'bulwark',
  'eyes',
  'hunter',
  'newBanner',
  'fiveBanners',
  'smith',
  'masterSmith',
  'pact',
  'relic',
  'hero',
  'winter',
] as const;
export type AchievementId = (typeof ACHIEVEMENT_IDS)[number];

export interface AchievementDef {
  id: AchievementId;
  name: string;
  icon: string;
  description: string;
}

const a = (id: AchievementId, name: string, icon: string, description: string): AchievementDef => ({ id, name, icon, description });

export const ACHIEVEMENTS: Record<AchievementId, AchievementDef> = {
  breakGround: a('breakGround', 'Breaking Ground', 'sprout', 'Raise any field to level 5.'),
  builder: a('builder', 'Builder', 'hall', 'Raise a Main Building to level 10.'),
  greatHall: a('greatHall', 'Great Hall', 'throne', 'Raise a Main Building to level 20.'),
  stoneWall: a('stoneWall', 'Stone Wall', 'wall', 'Raise a Wall to level 15.'),
  warband: a('warband', 'Warband', 'spears', 'Have 100 soldiers.'),
  host: a('host', 'Host', 'banner', 'Have 1,000 soldiers.'),
  firstBlood: a('firstBlood', 'First Blood', 'attack', 'Win your first attack.'),
  raider: a('raider', 'Raider', 'crate', 'Carry home 10,000 resources.'),
  plunderer: a('plunderer', 'Plunderer', 'trophy', 'Carry home 100,000 resources.'),
  slayer: a('slayer', 'Slayer', 'target', 'Kill 1,000 enemies in battle.'),
  holdTheLine: a('holdTheLine', 'Hold the Line', 'defense', 'Beat off an attack on one of your villages.'),
  bulwark: a('bulwark', 'Bulwark', 'gate', 'Beat off 10 attacks.'),
  eyes: a('eyes', 'Eyes Everywhere', 'eye', 'Scout 10 villages.'),
  hunter: a('hunter', 'Hunter', 'wolf', 'Clear 5 beast lairs.'),
  newBanner: a('newBanner', 'A New Banner', 'noble', 'Capture a village.'),
  fiveBanners: a('fiveBanners', 'Five Banners', 'crown', 'Hold 5 villages at once.'),
  smith: a('smith', 'Smith', 'smithy', 'Finish a research in the Smithy.'),
  masterSmith: a('masterSmith', 'Master Smith', 'research', 'Research any soldier to level 3.'),
  pact: a('pact', 'Handshake', 'seal', 'Sign a pact with a clan.'),
  relic: a('relic', 'Relic Keeper', 'relic', 'Hold a relic shrine.'),
  hero: a('hero', 'Living Legend', 'hero', 'Raise your Hero to level 10.'),
  winter: a('winter', 'Through the Winter', 'winter', 'Live through your first winter.'),
};
