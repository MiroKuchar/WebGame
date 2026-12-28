import type { PostId } from '../data/allianceTexts';
import type { CultureId } from '../data/cultures';
import type { RelicId } from '../data/relics';
import type { BuildingId } from '../data/buildings';
import type { ResourceKey, Resources } from '../data/resources';
import type { BattlePlan, DoctrineId } from '../data/tactics';
import type { TraitId } from '../data/traits';
import type { Difficulty, Personality } from '../data/tribes';
import type { StatId, TalentId } from '../data/warlord';
import type { TrainingBuilding, UnitCounts, UnitId } from '../data/units';
import type { AchievementId } from '../data/achievements';
import type { WorldSpeed } from '../data/speed';
import type { SAVE_VERSION } from '../data/rules';

/** May the player do this, and if not, why. */
export type Check = { ok: true } | { ok: false; reason: string };

export type VillageId = string;
export type TribeId = `t${number}`;
export type Owner = 'player' | 'barbarian' | TribeId;
export type AllianceId = `a${number}`;
/** Who wins or loses together: an alliance, or a clan (or the player) that stands alone. */
export type Side = Owner | AllianceId;

export interface Alliance {
  id: AllianceId;
  name: string;
  color: string;
  /** Two to four letters, shown before the name. */
  tag: string;
  /** What the leader wrote on the alliance's page; both may be empty. */
  motto: string;
  about: string;
  /** The first leads; the others in order of joining. */
  members: Owner[];
  /** Who holds which post. */
  posts: Partial<Record<PostId, Owner>>;
  /** Game hour each member came in. */
  joined: Partial<Record<Owner, number>>;
  /** What happened to the alliance, oldest first. */
  history: AllianceEvent[];
  /** Members that were beaten into it. They do not count towards the member limit. */
  submitted: Owner[];
  foundedAt: number;
  /** The side its members go to war with. */
  target?: Side;
  targetAt?: number;
}

export interface AllianceEvent {
  at: number;
  kind: 'founded' | 'joined' | 'submitted' | 'merged' | 'left' | 'sentAway' | 'fell' | 'leads' | 'post' | 'war' | 'peace';
  /** The member it is about. */
  who?: Owner;
  post?: PostId;
  /** The side a war is with. */
  side?: Side;
  /** That side's name, or the merged alliance's, as it was then. */
  name?: string;
}

/** A rival tribe run by the computer. */
export interface Tribe {
  id: TribeId;
  name: string;
  chieftain: string;
  color: string;
  personality: Personality;
  culture: CultureId;
  /** Feelings towards the player and the other tribes, -100..100. */
  attitude: Partial<Record<Owner, number>>;
  /** Game hour of the player's last pact offer (offers have a cooldown). */
  lastProposal?: number;
  alliance?: AllianceId;
  /** Game hour it last refused to enter an alliance with the player. */
  refusedAt?: number;
  /** Game hour the tribe lost its last village and found no place to start again. */
  fallen?: number;
  /** How often it lost everything and started again, and when it last did. */
  restarts?: number;
  restartedAt?: number;
  /** What the clan knows and intends. Made when it first takes its turn. */
  ai?: ClanPlan;
}

/** How far along a clan is, the way strong players pace a game. It only moves forward. */
export type ClanPhase = 'opening' | 'farming' | 'buildup' | 'expansion';
/** What a clan village is for. */
export type VillageRole = 'offense' | 'defense' | 'hybrid';

/** What a clan last saw of another clan's (or the player's) village, from Scouts or a battle. */
export interface ClanSighting {
  at: number;
  troops: UnitCounts;
  wall: number;
  loyalty: number;
  resources?: Resources;
  buildings?: Partial<Record<BuildingId, number>>;
  /** No Scout came back at this hour: next time more go. */
  failedAt?: number;
}

/** What a clan remembers of a barbarian camp it farms. */
export interface FarmRecord {
  /** Last raid that reached it (or is about to). */
  hitAt: number;
  /** Stores left behind by that raid. */
  left: number;
  /** The biggest garrison met there. */
  garrison?: UnitCounts;
  /** A raid cost more than it brought: leave the camp alone until this hour. */
  restUntil?: number;
}

/** One army of a joint strike. */
export interface OperationWave {
  villageId: VillageId;
  kind: 'clear' | 'noble';
  troops: UnitCounts;
  plan: BattlePlan;
  departAt: number;
  landAt: number;
  sent?: boolean;
  /** An ally's army that could not come. */
  missed?: boolean;
}

/** Several armies timed to land together: clearing waves first, Nobles last. */
export interface Operation {
  targetId: VillageId;
  /** Who held the target when it was planned; if it changes hands, the operation is off. */
  targetOwner: Owner;
  landAt: number;
  waves: OperationWave[];
}

/** Defenders lent to a threatened village of the same clan. They go home when the danger has passed. */
export interface Loan {
  fromId: VillageId;
  toId: VillageId;
  troops: UnitCounts;
  until: number;
}

export interface ClanPlan {
  phase: ClanPhase;
  plannedAt: number;
  roles: Record<VillageId, VillageRole>;
  sightings: Record<VillageId, ClanSighting>;
  farms: Record<VillageId, FarmRecord>;
  operation?: Operation;
  loans: Loan[];
  /** When the clan last found each village too strong for it. */
  turnedDown?: Record<VillageId, number>;
  /** When each owner last attacked this clan. */
  attackedBy: Partial<Record<Owner, number>>;
}

/** A non-aggression pact: neither side may attack the other until it ends. */
export interface Pact {
  a: Owner;
  b: Owner;
  until: number;
}

export type ConstructionTarget =
  | { type: 'field'; kind: ResourceKey }
  | { type: 'building'; id: BuildingId };

export interface QueueItem {
  target: ConstructionTarget;
  toLevel: number;
  /** Game hours of work. */
  totalHours: number;
  /** Set when builders start on it: the game hour it is done. */
  finishAt?: number;
  /** What was paid, so a cancel can refund it. */
  paid: Resources;
}

export interface TrainItem {
  unitId: UnitId;
  remaining: number;
  /** How many the batch had (for the message when it is done). */
  count?: number;
}

export interface Village {
  id: VillageId;
  name: string;
  owner: Owner;
  x: number;
  y: number;
  /** Stock is kept as integers. */
  resources: Resources;
  /** Level of the village's one field per resource. */
  fields: Record<ResourceKey, number>;
  buildings: Record<BuildingId, number>;
  queue: QueueItem[];
  /** Troops at home. Troops on the march are in GameState.movements. */
  troops: UnitCounts;
  training: Record<TrainingBuilding, TrainItem[]>;
  /** Training points carried over towards the next unit. */
  trainProgress: Record<TrainingBuilding, number>;
  /** 0–100. Nobles lower it; at 0 the village changes hands. Recovers every hour. */
  loyalty: number;
  /** Unrest after a Noble's visit: loyalty does not recover before this game hour. */
  unrestUntil?: number;
  /** Resources handed to traders this hour (Marketplace exchange). */
  exchangeUsed: number;
  /** Game hour up to which resources and training are counted (they grow continuously). */
  settledAt: number;
  /** Hidden weaknesses and strengths. Scouting (tier 3) reveals them. */
  traits: TraitId[];
  /** How the village defends itself (player villages). */
  doctrine: DoctrineId;
  /** Troops of other villages stationed here, by the village that sent (and feeds) them. */
  guests?: Record<VillageId, UnitCounts>;
  /** Villages where troops of this one are stationed. */
  abroad?: VillageId[];
  /** The hour the guardians next ride out at this village, when it lies in sight of a shrine they hold. */
  wrathAt?: number;
  /** Only for relic shrines: the relic kept here. Whoever owns the village holds it. */
  relic?: RelicId;
  /** Only for oases: wild land guarded by beasts. Its owner stays 'barbarian'; a player village may hold it. */
  oasis?: Oasis;
  /** Only for barbarian villages. */
  barbarian?: {
    tier: number;
    garrison: UnitCounts;
    /** Grows when the player attacks the camp, fades over time. Drives war parties. */
    grudge: number;
  };
}

export interface Oasis {
  /** The resource it boosts. */
  kind: ResourceKey;
  /** Production bonus for the holding village (0.25 or 0.5). */
  bonus: number;
  /** 1 (wolves, near home) to 4 (bears, far away). */
  tier: number;
  /** The beasts that normally live here; they come back when the oasis is not held. */
  beasts: UnitCounts;
  /** The player village holding it, if any. */
  holder: VillageId | null;
  /** Game hour the beasts were last wiped out (they stay away for a while). */
  clearedAt?: number;
}

/** The player's champion. */
export interface Warlord {
  name: string;
  level: number;
  /** Experience towards the next level. */
  xp: number;
  /** Stat points not yet spent. */
  points: number;
  stats: Record<StatId, number>;
  /** 0–100. Wounds come from battles; recovers at home. */
  health: number;
  /** The village the Warlord lives in (and returns to). */
  homeId: VillageId;
  /** Marching with an army (that movement has warlord: true). */
  away: boolean;
  talents: TalentId[];
}

export type Terrain = 'plains' | 'forest' | 'hills' | 'lake' | 'mountain';

export interface World {
  width: number;
  height: number;
  /** One char per tile, row-major: p f h l m. */
  terrain: string;
  /** One char per tile: '1' explored, '0' not. */
  explored: string;
  /** Radius of the relic land in the middle (not in lands made before it existed). */
  heart?: number;
}

export type BattleMission = 'raid' | 'assault';
/** Missions troops can be sent on. 'reinforce' moves troops into another of your villages for good; 'support' stations them there, or with an ally. */
export type ArmyMission = 'scout' | BattleMission | 'reinforce' | 'support';

export interface Movement {
  id: string;
  kind: ArmyMission | 'return' | 'trade';
  /** Merchants busy with this movement (trade and their return trip). */
  merchants?: number;
  /** Battle plan for raids and assaults. */
  plan?: BattlePlan;
  /** The player has seen this army coming (watchtower). */
  spotted?: boolean;
  /** The Warlord marches with this army. */
  warlord?: boolean;
  /** Part of a joint strike. */
  wave?: WaveTag;
  /** The village that owns these troops (they come back here). */
  homeId: VillageId;
  fromId: VillageId;
  toId: VillageId;
  troops: UnitCounts;
  /** Loot or trade goods being carried. */
  loot: Resources;
  /** Game hours. */
  departAt: number;
  arriveAt: number;
}

/** Which army of a joint strike this is. */
export interface WaveTag {
  n: number;
  of: number;
  noble: boolean;
}

export type BattleResult =
  | 'undefended'
  | 'defendersRouted'
  | 'defendersWiped'
  | 'attackerRetreated'
  | 'attackerRouted'
  | 'stalemate';

export interface BattleRound {
  phase: 'opening' | 'clash';
  attackPower: number;
  defensePower: number;
  /** Share of each army still standing after the round. */
  attackerAlive: number;
  defenderAlive: number;
}

export interface TriggeredTrait {
  trait: TraitId;
  result: 'exploited' | 'punished';
}

export interface BattleReport {
  kind: 'battle';
  id: string;
  at: number;
  mission: BattleMission;
  plan: BattlePlan;
  doctrine: DoctrineId;
  result: BattleResult;
  rounds: BattleRound[];
  triggered: TriggeredTrait[];
  /** Traits the player learned from this battle. */
  discovered: TraitId[];
  /** Attack strength multiplier from morale (1 = none). */
  morale: number;
  /** Loyalty before and after, when Nobles took part. */
  loyalty?: { before: number; after: number };
  /** The village changed hands. */
  captured: boolean;
  /** What happened to the Warlord, if they fought. */
  warlord?: { side: 'attacker' | 'defender'; xp: number; wound: number; levelsGained: number; escaped: boolean };
  /** Damage done by rams (wall) and catapults (a building) after a won assault. */
  siege?: { wall?: { before: number; after: number }; building?: { id: BuildingId; before: number; after: number } };
  /** Part of the loot that came from slain beasts. */
  spoils?: number;
  /** The attack was one army of a joint strike. */
  wave?: WaveTag;
  attackerVillageId: VillageId;
  defenderVillageId: VillageId;
  attackerOwner: Owner;
  defenderOwner: Owner;
  attackerTroops: UnitCounts;
  attackerLosses: UnitCounts;
  defenderTroops: UnitCounts;
  defenderLosses: UnitCounts;
  wallLevel: number;
  attackPower: number;
  defensePower: number;
  /** -0.1..0.1 */
  luck: number;
  attackerWon: boolean;
  loot: Resources;
  read: boolean;
}

/** What one look at a village showed. */
export interface IntelSnapshot {
  at: number;
  /** 1: troop ranges + wall. 2: exact troops, resources, buildings. 3: also all traits. */
  tier: 1 | 2 | 3;
  loyalty: number;
  unrestUntil?: number;
  troopsMin: UnitCounts;
  troopsMax: UnitCounts;
  wall: number;
  resources?: Resources;
  buildings?: Partial<Record<BuildingId, number>>;
  traits?: TraitId[];
}

export interface ScoutReport {
  kind: 'scout';
  id: string;
  at: number;
  attackerVillageId: VillageId;
  targetVillageId: VillageId;
  sent: number;
  lost: number;
  /** null when no scout came back (or when foreign Scouts saw a player's village: what they saw is theirs). */
  seen: IntelSnapshot | null;
  /** Another clan's Scouts at a village of the player. */
  foreign?: boolean;
  read: boolean;
}

export type Report = BattleReport | ScoutReport;

/** Wars, the everyday raids on barbarian camps, and scouting. */
export const reportClass = (r: Report): 'war' | 'farming' | 'scouting' =>
  r.kind === 'scout' ? 'scouting' : r.mission === 'raid' && (r.defenderOwner === 'barbarian' || r.attackerOwner === 'barbarian') ? 'farming' : 'war';

/** What the player knows about a village. */
export interface Intel {
  /** Latest troop knowledge (from scouting or from a battle). */
  troops?: { at: number; min: UnitCounts; max: UnitCounts };
  wall?: { at: number; level: number };
  loyalty?: { at: number; value: number; unrestUntil?: number };
  resources?: { at: number; amount: Resources };
  buildings?: { at: number; levels: Partial<Record<BuildingId, number>> };
  /** Traits known so far. */
  traits: TraitId[];
  /** True once a tier-3 scouting revealed every trait. */
  traitsComplete: boolean;
}

export type GameEventKind =
  | 'construction'
  | 'training'
  | 'army'
  | 'battle'
  | 'scout'
  | 'conquest'
  | 'trade'
  | 'diplomacy'
  | 'info'
  | 'research'
  | 'achievement'
  | 'warning';

export interface GameEvent {
  /** Game hour. */
  at: number;
  kind: GameEventKind;
  villageId?: VillageId;
  reportId?: string;
  text: string;
}

export interface GameState {
  version: typeof SAVE_VERSION;
  /** Identifies this game across its saves. */
  gameId: string;
  /** Ironman: one save that is written after every action; no loading of older states. */
  ironman: boolean;
  /** Observer mode: a world of AI clans only, watched rather than played (never saved, no player villages). */
  observer?: boolean;
  /** Observer worlds: battle tallies per owner, kept beyond the report cap. */
  clanTotals?: Partial<Record<Owner, ClanTotals>>;
  /** Observer worlds: each clan's history, a point every few hours. */
  clanHistory?: Partial<Record<TribeId, ClanPoint[]>>;
  /** Observer worlds: the land as a whole, a point every few hours. */
  worldHistory?: WorldPoint[];
  seed: number;
  rngState: number;
  /** Game hours since the world began (fractional). */
  time: number;
  /** Fixed when the world begins. */
  speed: WorldSpeed;
  /** Real time (ms since 1970) the game was last saved at, to catch up time spent away. */
  realAt?: number;
  /** The player paused the world (never in Ironman). */
  paused?: boolean;
  /** Counter for movement and report ids. */
  nextId: number;
  world: World;
  villages: Record<VillageId, Village>;
  /** Every village (player and barbarian) in a fixed order, for deterministic iteration. */
  villageOrder: VillageId[];
  movements: Movement[];
  /** Newest last. */
  reports: Report[];
  /** The player's knowledge of other villages. */
  intel: Record<VillageId, Intel>;
  /** Newest last. Trimmed to MAX_LOG entries. */
  log: GameEvent[];
  difficulty: Difficulty;
  tribes: Record<TribeId, Tribe>;
  tribeOrder: TribeId[];
  pacts: Pact[];
  warlord: Warlord;
  /** The player's people. */
  culture: CultureId;
  /** Who holds enough relics to win, and since when. */
  relicRace?: { side: Side; since: number };
  /** The side that holds enough villages to rule, and since when. */
  dominion?: { side: Side; since: number };
  alliances: Record<AllianceId, Alliance>;
  playerAlliance?: AllianceId;
  /** Owners who started again and may not be attacked before this game hour. */
  safeUntil?: Partial<Record<Owner, number>>;
  /** Guided goals for new players. */
  quests: QuestState;
  /** Set when the game is over. `by` is the winner when the player lost to a tribe. */
  outcome?: { kind: GameOutcome; at: number; by?: Side };
  /** The player chose to keep playing after a victory. */
  playOn?: boolean;
  /** Smithy research of the player ('player') and of each tribe. */
  research: Partial<Record<Owner, ResearchState>>;
  /** The player's chronicle: history, totals and achievements. */
  stats: Stats;
}

export interface ResearchState {
  levels: Partial<Record<UnitId, number>>;
  /** The one research under way. Paid from `villageId`. */
  job?: { unit: UnitId; toLevel: number; finishAt: number; totalHours: number; villageId: VillageId; cost: Resources };
}

/** One point of the player's history, taken every few hours. */
export interface StatPoint {
  at: number;
  people: number;
  army: number;
  villages: number;
  /** Resources produced per hour, all villages. */
  production: number;
}

export interface StatTotals {
  /** Resources carried home from raids and lairs. */
  loot: number;
  /** Enemy soldiers and beasts killed in your battles. */
  slain: number;
  /** Your soldiers lost in battle. */
  lost: number;
  attacksWon: number;
  attacksLost: number;
  /** Attacks on your villages that were beaten off. */
  defended: number;
  captured: number;
  lairsCleared: number;
  scouted: number;
  researched: number;
}

/** One owner's battles, counted as they happen (observer worlds). */
export interface ClanTotals {
  attacksWon: number;
  attacksLost: number;
  defensesHeld: number;
  defensesLost: number;
  lootTaken: number;
  lootLost: number;
  slain: number;
  lost: number;
  captured: number;
  villagesLost: number;
}

/** A clan at one moment (observer worlds). */
export interface ClanPoint {
  at: number;
  people: number;
  army: number;
  villages: number;
  /** Net production per hour, all villages. */
  production: Resources;
  stores: Resources;
  /** Smithy research levels, all units. */
  research: number;
}

/** The land at one moment (observer worlds). */
export interface WorldPoint {
  at: number;
  people: number;
  army: number;
  production: Resources;
  stores: Resources;
  /** Battles and loot since the previous point. */
  battles: number;
  loot: number;
  captures: number;
}

export interface Stats {
  history: StatPoint[];
  totals: StatTotals;
  /** The game hour each achievement was earned. */
  achievements: Partial<Record<AchievementId, number>>;
}

export type GameOutcome = 'defeat' | 'relicLoss' | 'relicWin' | 'dominion' | 'dominionLoss';

export interface QuestState {
  /** Index of the current goal in the quest list. */
  current: number;
  /** The player turned the guide off. */
  hidden: boolean;
}

export type GameAction =
  | { type: 'upgradeField'; villageId: VillageId; kind: ResourceKey }
  | { type: 'upgradeBuilding'; villageId: VillageId; buildingId: BuildingId }
  | { type: 'cancelQueueItem'; villageId: VillageId; index: number }
  | { type: 'train'; villageId: VillageId; unitId: UnitId; count: number }
  | { type: 'cancelTraining'; villageId: VillageId; building: TrainingBuilding; index: number }
  | { type: 'recallTroops'; homeId: VillageId; hostId: VillageId }
  | { type: 'sendArmy'; fromId: VillageId; toId: VillageId; troops: UnitCounts; mission: ArmyMission; plan?: BattlePlan; warlord?: boolean }
  | { type: 'sendResources'; fromId: VillageId; toId: VillageId; resources: Resources }
  | { type: 'exchange'; villageId: VillageId; give: ResourceKey; get: ResourceKey; amount: number }
  | { type: 'setDoctrine'; villageId: VillageId; doctrine: DoctrineId }
  | { type: 'markReportRead'; reportId: string }
  | { type: 'markAllReportsRead' }
  | { type: 'renameVillage'; villageId: VillageId; name: string }
  | { type: 'proposePact'; tribeId: TribeId }
  | { type: 'breakPact'; tribeId: TribeId }
  | { type: 'foundAlliance'; name: string }
  | { type: 'inviteClan'; tribeId: TribeId }
  | { type: 'joinAlliance'; allianceId: AllianceId }
  | { type: 'leaveAlliance' }
  | { type: 'editAlliance'; name: string; tag: string; motto: string; about: string }
  | { type: 'givePost'; post: PostId; to: Owner | null }
  | { type: 'expelClan'; tribeId: TribeId }
  | { type: 'demandSubmission'; tribeId: TribeId }
  /** The leader names the alliance's enemy (null for peace). */
  | { type: 'setWarTarget'; side: Side | null }
  | { type: 'sendTribute'; villageId: VillageId; tribeId: TribeId; resources: Resources }
  | { type: 'spendPoint'; stat: StatId }
  | { type: 'learnTalent'; talent: TalentId }
  | { type: 'claimOasis'; villageId: VillageId; oasisId: VillageId }
  | { type: 'releaseOasis'; oasisId: VillageId }
  | { type: 'research'; villageId: VillageId; unitId: UnitId }
  | { type: 'cancelResearch' }
  | { type: 'claimQuest' }
  | { type: 'toggleQuests' }
  | { type: 'playOn' }
  /** Lets time pass up to a game hour. */
  | { type: 'advance'; to: number }
  | { type: 'setPaused'; paused: boolean };

export type ActionResult = { ok: true; state: GameState } | { ok: false; error: string };
