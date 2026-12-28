//! The whole world, in the shape of the save file.
use crate::data::*;
use crate::kit::*;
use serde::{Deserialize, Serialize};
use std::ops::{Index, IndexMut};
use std::rc::Rc;

pub type Fields = Table<Resource, i32, 4>;
pub type Buildings = Table<Building, i32, 12>;
pub type Yards<T> = Table<Yard, T, 4>;

fn is_false(b: &bool) -> bool {
    !b
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Alliance {
    pub id: Aid,
    pub name: String,
    pub color: String,
    /// Two to four letters, shown before the name.
    pub tag: String,
    pub motto: String,
    pub about: String,
    /// The first leads; the others in order of joining.
    pub members: Vec<Owner>,
    pub posts: Map<Post, Owner>,
    /// Game hour each member came in.
    pub joined: Map<Owner, f64>,
    /// What happened to the alliance, oldest first.
    pub history: Vec<Rc<AllianceEvent>>,
    /// Members that were beaten into it. They do not count towards the member limit.
    pub submitted: Vec<Owner>,
    pub founded_at: f64,
    /// The side its members go to war with.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<Side>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_at: Option<f64>,
}

ids!(Happening: Founded = "founded", Joined = "joined", Submitted = "submitted", Merged = "merged", Left = "left", SentAway = "sentAway", Fell = "fell", Leads = "leads", Post = "post", War = "war", Peace = "peace");
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllianceEvent {
    pub at: f64,
    pub kind: Happening,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub who: Option<Owner>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub post: Option<Post>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub side: Option<Side>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

/// A rival clan run by the engine.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tribe {
    pub id: Owner,
    pub name: String,
    pub chieftain: String,
    pub color: String,
    pub personality: Personality,
    pub culture: Culture,
    /// Feelings towards the player and the other clans, -100..100.
    pub attitude: Map<Owner, f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_proposal: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub alliance: Option<Aid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refused_at: Option<f64>,
    /// Game hour the clan lost its last village and found no place to start again.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fallen: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub restarts: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub restarted_at: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ai: Option<ClanPlan>,
}

ids!(Phase: Opening = "opening", Farming = "farming", Buildup = "buildup", Expansion = "expansion");
ids!(Role: Offense = "offense", Defense = "defense", Hybrid = "hybrid");

/// What a clan last saw of someone else's village.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sighting {
    pub at: f64,
    pub troops: Units,
    pub wall: i32,
    pub loyalty: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resources: Option<Res>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub buildings: Option<Buildings>,
    /// No Scout came back at this hour: next time more go.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failed_at: Option<f64>,
}

/// What a clan remembers of a camp it farms.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Farm {
    pub hit_at: f64,
    /// Stores left behind by that raid.
    pub left: f64,
    /// The biggest garrison met there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub garrison: Option<Units>,
    /// A raid cost more than it brought: leave the camp alone until this hour.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rest_until: Option<f64>,
}

ids!(WaveKind: Clear = "clear", Noble = "noble");
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Wave {
    pub village_id: Vid,
    pub kind: WaveKind,
    pub troops: Units,
    pub plan: BattlePlan,
    pub depart_at: f64,
    pub land_at: f64,
    #[serde(default, skip_serializing_if = "is_false")]
    pub sent: bool,
    /// An ally's army that could not come.
    #[serde(default, skip_serializing_if = "is_false")]
    pub missed: bool,
}
/// Several armies timed to land together: clearing waves first, Nobles last.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Operation {
    pub target_id: Vid,
    pub target_owner: Owner,
    pub land_at: f64,
    pub waves: Vec<Wave>,
}
/// Defenders lent to a threatened village of the same clan.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Loan {
    pub from_id: Vid,
    pub to_id: Vid,
    pub troops: Units,
    pub until: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanPlan {
    pub phase: Phase,
    pub planned_at: f64,
    pub roles: Map<Vid, Role>,
    pub sightings: Map<Vid, Sighting>,
    pub farms: Map<Vid, Farm>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub operation: Option<Operation>,
    pub loans: Vec<Loan>,
    /// When the clan last found each village too strong for it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub turned_down: Option<Map<Vid, f64>>,
    /// When each owner last attacked this clan.
    pub attacked_by: Map<Owner, f64>,
}

/// Neither side may attack the other until it ends.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pact {
    pub a: Owner,
    pub b: Owner,
    pub until: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Target {
    Field { kind: Resource },
    Building { id: Building },
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueItem {
    pub target: Target,
    pub to_level: i32,
    pub total_hours: f64,
    /// Set when builders start on it: the game hour it is done.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finish_at: Option<f64>,
    pub paid: Res,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainItem {
    pub unit_id: Unit,
    pub remaining: f64,
    /// How many the batch had (for the message when it is done).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Village {
    pub id: Vid,
    pub name: Rc<str>,
    pub owner: Owner,
    pub x: i32,
    pub y: i32,
    pub resources: Res,
    pub fields: Fields,
    pub buildings: Buildings,
    pub queue: Vec<QueueItem>,
    /// Troops at home.
    pub troops: Units,
    pub training: Yards<Vec<TrainItem>>,
    pub train_progress: Yards<f64>,
    /// 0–100. Nobles lower it; at 0 the village changes hands.
    pub loyalty: f64,
    /// Unrest after a Noble's visit: loyalty does not recover before this game hour.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unrest_until: Option<f64>,
    /// Resources handed to traders this hour.
    pub exchange_used: f64,
    /// Game hour up to which resources and training are counted.
    pub settled_at: f64,
    pub traits: Vec<Trait>,
    pub doctrine: Doctrine,
    /// Troops of other villages stationed here, by the village that sent (and feeds) them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub guests: Option<Map<Vid, Units>>,
    /// Villages where troops of this one are stationed.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub abroad: Option<Vec<Vid>>,
    /// The hour the guardians next ride out at this village.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wrath_at: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relic: Option<Relic>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub oasis: Option<Oasis>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub barbarian: Option<Camp>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Camp {
    pub tier: i32,
    pub garrison: Units,
    /// Grows when the player attacks the camp, fades over time.
    pub grudge: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Oasis {
    pub kind: Resource,
    pub bonus: f64,
    pub tier: i32,
    pub beasts: Units,
    pub holder: Option<Vid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cleared_at: Option<f64>,
}

/// The player's Hero.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Warlord {
    pub name: String,
    pub level: i32,
    pub xp: f64,
    pub points: i32,
    pub stats: Table<Stat, f64, 3>,
    pub health: f64,
    pub home_id: Vid,
    pub away: bool,
    pub talents: Vec<Talent>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct World {
    pub width: i32,
    pub height: i32,
    /// One letter per tile, row by row: p f h l m.
    pub terrain: Rc<str>,
    pub explored: Rc<str>,
    /// Radius of the relic land in the middle.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub heart: Option<i32>,
}

ids!(March: Scout = "scout", Raid = "raid", Assault = "assault", Reinforce = "reinforce", Support = "support", Return = "return", Trade = "trade");

/// What Catapults aim at: a building, or whatever they hit.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Aim(pub Option<Building>);
impl Serialize for Aim {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(self.0.map_or("random", Id::id))
    }
}
impl<'de> Deserialize<'de> for Aim {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        de_str(d, |s| if s == "random" { Some(Aim(None)) } else { Building::named(s).map(|b| Aim(Some(b))) })
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattlePlan {
    pub approach: Approach,
    pub opening: Opening,
    /// Pull back once this share of the army is lost (1 = never).
    pub retreat_at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub catapult_target: Option<Aim>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Movement {
    pub id: Key,
    pub kind: March,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub merchants: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan: Option<BattlePlan>,
    /// The player has seen this army coming.
    #[serde(default, skip_serializing_if = "is_false")]
    pub spotted: bool,
    /// The Hero marches with this army.
    #[serde(default, skip_serializing_if = "is_false")]
    pub warlord: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wave: Option<WaveTag>,
    /// The village that owns these troops.
    pub home_id: Vid,
    pub from_id: Vid,
    pub to_id: Vid,
    pub troops: Units,
    pub loot: Res,
    pub depart_at: f64,
    pub arrive_at: f64,
}
/// Which army of a joint strike this is.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WaveTag {
    pub n: i32,
    pub of: i32,
    pub noble: bool,
}

ids!(BattleResult: Undefended = "undefended", DefendersRouted = "defendersRouted", DefendersWiped = "defendersWiped", AttackerRetreated = "attackerRetreated", AttackerRouted = "attackerRouted", Stalemate = "stalemate");
ids!(RoundPhase: Opening = "opening", Clash = "clash");
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleRound {
    pub phase: RoundPhase,
    pub attack_power: f64,
    pub defense_power: f64,
    pub attacker_alive: f64,
    pub defender_alive: f64,
}
ids!(Outcome: Exploited = "exploited", Punished = "punished");
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Triggered {
    pub r#trait: Trait,
    pub result: Outcome,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub before: f64,
    pub after: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildingChange {
    pub id: Building,
    pub before: f64,
    pub after: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiegeDamage {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wall: Option<Change>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub building: Option<BuildingChange>,
}
ids!(Fighter: Attacker = "attacker", Defender = "defender");
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroDeeds {
    pub side: Fighter,
    pub xp: f64,
    pub wound: f64,
    pub levels_gained: i32,
    pub escaped: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleReport {
    pub id: Key,
    pub at: f64,
    pub mission: March,
    pub plan: BattlePlan,
    pub doctrine: Doctrine,
    pub result: BattleResult,
    pub rounds: Vec<BattleRound>,
    pub triggered: Vec<Triggered>,
    /// Traits the player learned from this battle.
    pub discovered: Vec<Trait>,
    pub morale: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loyalty: Option<Change>,
    pub captured: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warlord: Option<HeroDeeds>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub siege: Option<SiegeDamage>,
    /// Part of the loot that came from slain beasts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spoils: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wave: Option<WaveTag>,
    pub attacker_village_id: Vid,
    pub defender_village_id: Vid,
    pub attacker_owner: Owner,
    pub defender_owner: Owner,
    pub attacker_troops: Units,
    pub attacker_losses: Units,
    pub defender_troops: Units,
    pub defender_losses: Units,
    pub wall_level: i32,
    pub attack_power: f64,
    pub defense_power: f64,
    pub luck: f64,
    pub attacker_won: bool,
    pub loot: Res,
    pub read: bool,
}
/// What one look at a village showed.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub at: f64,
    /// 1: ranges and wall. 2: exact troops, stores, buildings. 3: also all traits.
    pub tier: i32,
    pub loyalty: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unrest_until: Option<f64>,
    pub troops_min: Units,
    pub troops_max: Units,
    pub wall: i32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resources: Option<Res>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub buildings: Option<Buildings>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub traits: Option<Vec<Trait>>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScoutReport {
    pub id: Key,
    pub at: f64,
    pub attacker_village_id: Vid,
    pub target_village_id: Vid,
    pub sent: f64,
    pub lost: f64,
    pub seen: Option<Snapshot>,
    /// Another clan's Scouts at a village of the player.
    #[serde(default, skip_serializing_if = "is_false")]
    pub foreign: bool,
    pub read: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[allow(clippy::large_enum_variant)] // always kept behind an Rc
pub enum Report {
    Battle(BattleReport),
    Scout(ScoutReport),
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ReportClass {
    War,
    Farming,
    Scouting,
}
impl Report {
    pub fn id(&self) -> Key {
        match self {
            Report::Battle(r) => r.id,
            Report::Scout(r) => r.id,
        }
    }
    pub fn at(&self) -> f64 {
        match self {
            Report::Battle(r) => r.at,
            Report::Scout(r) => r.at,
        }
    }
    pub fn is_read(&self) -> bool {
        match self {
            Report::Battle(r) => r.read,
            Report::Scout(r) => r.read,
        }
    }
    pub fn read(&mut self) -> &mut bool {
        match self {
            Report::Battle(r) => &mut r.read,
            Report::Scout(r) => &mut r.read,
        }
    }
    /// Wars, the everyday raids on camps, and scouting.
    pub fn class(&self) -> ReportClass {
        match self {
            Report::Scout(_) => ReportClass::Scouting,
            Report::Battle(r) if r.mission == March::Raid && (r.defender_owner == BARBARIAN || r.attacker_owner == BARBARIAN) => ReportClass::Farming,
            Report::Battle(_) => ReportClass::War,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenTroops {
    pub at: f64,
    pub min: Units,
    pub max: Units,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenWall {
    pub at: f64,
    pub level: i32,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenLoyalty {
    pub at: f64,
    pub value: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unrest_until: Option<f64>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenStores {
    pub at: f64,
    pub amount: Res,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeenBuildings {
    pub at: f64,
    pub levels: Buildings,
}
/// What the player knows about a village.
#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Intel {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub troops: Option<SeenTroops>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wall: Option<SeenWall>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub loyalty: Option<SeenLoyalty>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resources: Option<SeenStores>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub buildings: Option<SeenBuildings>,
    pub traits: Vec<Trait>,
    /// True once a scouting revealed every trait.
    pub traits_complete: bool,
}

ids!(EventKind: Construction = "construction", Training = "training", Army = "army", Battle = "battle", Scout = "scout", Conquest = "conquest", Trade = "trade", Diplomacy = "diplomacy", Info = "info", Research = "research", Achievement = "achievement", Warning = "warning");
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameEvent {
    pub at: f64,
    pub kind: EventKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub village_id: Option<Vid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub report_id: Option<Key>,
    pub text: String,
}
pub type Events = Vec<GameEvent>;
impl GameEvent {
    pub fn new(at: f64, kind: EventKind, text: String) -> Self {
        GameEvent { at, kind, village_id: None, report_id: None, text }
    }
    pub fn of(mut self, village: Vid) -> Self {
        self.village_id = Some(village);
        self
    }
    pub fn report(mut self, id: Key) -> Self {
        self.report_id = Some(id);
        self
    }
}

ids!(SpeedPreset: Classic = "classic", Fast = "fast", Quick = "quick", Blitz = "blitz", Custom = "custom");
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldSpeed {
    pub preset: SpeedPreset,
    pub world: f64,
    pub build: f64,
    pub train: f64,
    pub produce: f64,
    pub march: f64,
}
/// How much faster than the world clock each thing runs (1 for every preset).
impl WorldSpeed {
    pub fn build(&self) -> f64 {
        self.build / self.world
    }
    pub fn train(&self) -> f64 {
        self.train / self.world
    }
    pub fn produce(&self) -> f64 {
        self.produce / self.world
    }
    pub fn march(&self) -> f64 {
        self.march / self.world
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Race {
    pub side: Side,
    pub since: f64,
}
ids!(Ending: Defeat = "defeat", RelicLoss = "relicLoss", RelicWin = "relicWin", Dominion = "dominion", DominionLoss = "dominionLoss");
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameOutcome {
    pub kind: Ending,
    pub at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by: Option<Side>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Quests {
    pub current: usize,
    pub hidden: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchJob {
    pub unit: Unit,
    pub to_level: i32,
    pub finish_at: f64,
    pub total_hours: f64,
    pub village_id: Vid,
    pub cost: Res,
}
#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Research {
    pub levels: Map<Unit, i32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub job: Option<ResearchJob>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatPoint {
    pub at: f64,
    pub people: f64,
    pub army: f64,
    pub villages: usize,
    pub production: f64,
}
#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatTotals {
    pub loot: f64,
    pub slain: f64,
    pub lost: f64,
    pub attacks_won: f64,
    pub attacks_lost: f64,
    pub defended: f64,
    pub captured: f64,
    pub lairs_cleared: f64,
    pub scouted: f64,
    pub researched: f64,
}
#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    pub history: Vec<StatPoint>,
    pub totals: StatTotals,
    pub achievements: Map<Achievement, f64>,
}
#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanTotals {
    pub attacks_won: f64,
    pub attacks_lost: f64,
    pub defenses_held: f64,
    pub defenses_lost: f64,
    pub loot_taken: f64,
    pub loot_lost: f64,
    pub slain: f64,
    pub lost: f64,
    pub captured: f64,
    pub villages_lost: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClanPoint {
    pub at: f64,
    pub people: f64,
    pub army: f64,
    pub villages: usize,
    pub production: Res,
    pub stores: Res,
    pub research: i32,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldPoint {
    pub at: f64,
    pub people: f64,
    pub army: f64,
    pub production: Res,
    pub stores: Res,
    pub battles: f64,
    pub loot: f64,
    pub captures: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub version: i32,
    pub game_id: String,
    pub ironman: bool,
    /// A world of clans only, watched rather than played.
    #[serde(default, skip_serializing_if = "is_false")]
    pub observer: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clan_totals: Option<Map<Owner, ClanTotals>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clan_history: Option<Map<Owner, Vec<Rc<ClanPoint>>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub world_history: Option<Vec<Rc<WorldPoint>>>,
    pub seed: f64,
    pub rng_state: u32,
    /// Game hours since the world began.
    pub time: f64,
    pub speed: WorldSpeed,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub real_at: Option<f64>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub paused: bool,
    /// Counter for movements, reports and alliances.
    pub next_id: f64,
    pub world: World,
    pub villages: Land,
    /// Every village, camp, shrine and oasis in a fixed order.
    pub village_order: Vec<Vid>,
    pub movements: Road,
    /// Newest last.
    pub reports: Vec<Rc<Report>>,
    /// The player's knowledge of other villages.
    pub intel: Map<Vid, Rc<Intel>>,
    /// Newest last.
    pub log: Vec<Rc<GameEvent>>,
    pub difficulty: Difficulty,
    pub tribes: Clans,
    pub tribe_order: Vec<Owner>,
    pub pacts: Vec<Pact>,
    pub warlord: Warlord,
    /// The player's people.
    pub culture: Culture,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub relic_race: Option<Race>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dominion: Option<Race>,
    pub alliances: Map<Aid, Alliance>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub player_alliance: Option<Aid>,
    /// Owners who started again and may not be attacked before this game hour.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub safe_until: Option<Map<Owner, f64>>,
    pub quests: Quests,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub outcome: Option<GameOutcome>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub play_on: bool,
    pub research: Map<Owner, Research>,
    pub stats: Stats,
}

impl Index<Vid> for State {
    type Output = Village;
    #[inline]
    fn index(&self, id: Vid) -> &Village {
        &self.villages[id]
    }
}
impl IndexMut<Vid> for State {
    #[inline]
    fn index_mut(&mut self, id: Vid) -> &mut Village {
        &mut self.villages[id]
    }
}

impl State {
    /// The next id of a movement ("m12") or report ("r12").
    pub fn next(&mut self, letter: char) -> Key {
        self.next_id += 1.0;
        Key::new(letter, self.next_id - 1.0)
    }
    /// After reading a save: villages in the order of the land, and everything looked up afresh.
    pub fn wake(&mut self) {
        self.villages.arrange(&self.village_order);
    }
    pub fn villages_of(&self, owner: Owner) -> &[Vid] {
        self.villages.of(owner)
    }
    pub fn tribe(&self, id: Owner) -> &Tribe {
        &self.tribes[&id]
    }
    pub fn tribe_mut(&mut self, id: Owner) -> &mut Tribe {
        self.tribes.get_mut(&id).expect("a clan of this world")
    }
    pub fn difficulty(&self) -> &'static DifficultyDef {
        &DIFFICULTIES[self.difficulty.i()]
    }
}

/// The clans by id. Notes which may have changed since the screens last heard of them.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Clans {
    all: Map<Owner, Tribe>,
    #[serde(skip)]
    touched: Set<Owner>,
}
impl PartialEq for Clans {
    fn eq(&self, o: &Self) -> bool {
        self.all == o.all
    }
}
impl std::ops::Deref for Clans {
    type Target = Map<Owner, Tribe>;
    fn deref(&self) -> &Self::Target {
        &self.all
    }
}
impl FromIterator<(Owner, Tribe)> for Clans {
    fn from_iter<I: IntoIterator<Item = (Owner, Tribe)>>(all: I) -> Self {
        Clans { all: all.into_iter().collect(), touched: Set::default() }
    }
}
impl Clans {
    pub fn get_mut(&mut self, id: &Owner) -> Option<&mut Tribe> {
        self.touched.insert(*id);
        self.all.get_mut(id)
    }
    pub fn values_mut(&mut self) -> impl Iterator<Item = &mut Tribe> {
        self.touched.extend(self.all.keys());
        self.all.values_mut()
    }
    pub fn insert(&mut self, id: Owner, t: Tribe) {
        self.touched.insert(id);
        self.all.insert(id, t);
    }
    pub fn take_out(&mut self, id: Owner) -> Option<Tribe> {
        self.touched.shift_remove(&id);
        self.all.shift_remove(&id)
    }
    /// The clans that may have changed since this was last asked.
    pub fn take_touched(&mut self) -> Vec<&Tribe> {
        let touched = std::mem::take(&mut self.touched);
        self.all.values().filter(|t| touched.contains(&t.id)).collect()
    }
}

pub use crate::lookup::{Land, Road};

impl Movement {
    #[allow(clippy::too_many_arguments)]
    pub fn new(id: Key, kind: March, home_id: Vid, from_id: Vid, to_id: Vid, troops: Units, depart_at: f64, arrive_at: f64) -> Movement {
        Movement { id, kind, merchants: None, plan: None, spotted: false, warlord: false, wave: None, home_id, from_id, to_id, troops, loot: Res::NONE, depart_at, arrive_at }
    }
    /// An attack on its way to its target.
    pub fn attacks(&self) -> bool {
        matches!(self.kind, March::Raid | March::Assault)
    }
}
