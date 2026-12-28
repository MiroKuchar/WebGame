//! What the screens may ask. Nothing here changes the world.
use crate::ai_alliance::*;
use crate::ai_plan::{defense_of, defensive_count, offense_of};
use crate::alliance::*;
use crate::army::*;
use crate::barbarians::describe_strength;
use crate::battle::*;
use crate::bridge::write_json;
use crate::chronicle::stat_point;
use crate::conquest::morale;
use crate::data::*;
use crate::diplomacy::*;
use crate::guardians::*;
use crate::hero::*;
use crate::intel::*;
use crate::kit::*;
use crate::market::*;
use crate::movement::{Order, check_send};
use crate::oasis::*;
use crate::predict::Prospect;
use crate::quests::quest_done;
use crate::realm::*;
use crate::research::*;
use crate::state::*;
use crate::time::next_player_event_at;
use crate::village::*;
use crate::world::{Check, Rng, said};
use crate::world_stats::ledger_row;
use serde::{Deserialize, Serialize};

/// A check on its own.
#[derive(Serialize)]
pub struct Said(#[serde(serialize_with = "said")] pub Check);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Forecast {
    mission: March,
    attacker: Units,
    plan: Option<BattlePlan>,
    defenders: Belief,
    traits: Vec<Trait>,
    doctrine: Option<Doctrine>,
    loyalty: Option<f64>,
    morale: Option<f64>,
    leader: Option<Leader>,
    realm: Option<RealmMods>,
    hidden: Option<f64>,
}
impl Forecast {
    fn prospect(&self) -> Prospect<'_> {
        Prospect {
            mission: self.mission,
            attacker: self.attacker,
            defenders: &self.defenders,
            traits: &self.traits,
            doctrine: self.doctrine.unwrap_or(Doctrine::Hold),
            loyalty: self.loyalty.unwrap_or(100.0),
            morale: self.morale.unwrap_or(1.0),
            leader: self.leader,
            realm: self.realm,
            hidden: self.hidden.unwrap_or(0.0),
        }
    }
}

type Told = Result<(), serde_json::Error>;

/// Rules that need no world: costs, times, plans and forecasts. None when it is no such question.
pub fn rule(name: &str, args: &str, out: &mut Vec<u8>) -> Option<Told> {
    macro_rules! answer {
        ($($name:literal => |$($arg:ident: $type:ty),*| $value:expr),* $(,)?) => {
            match name {
                $($name => match serde_json::from_str::<($($type,)*)>(args) {
                    Ok(($($arg,)*)) => write_json(out, &$value),
                    Err(e) => return Some(Err(e)),
                },)*
                _ => return None,
            }
        };
    }
    answer! {
        "levelCost" => |t: Target, to: i32, factor: f64| level_cost(t, to, factor),
        "levelHours" => |t: Target, to: i32, hall: i32, factor: f64| level_hours(t, to, hall, factor),
        "storageCaps" => |v: Village| storage_caps(&v),
        "population" => |v: Village| population(&v),
        "grossProduction" => |v: Village| gross_production(&v),
        "builders" => |hall: i32| builders(hall),
        "isBuilding" => |v: Village, index: usize| is_building(&v, index),
        "exchangeLeft" => |v: Village| exchange_left(&v),
        "checkExchange" => |v: Village, give: Resource, get: Resource, amount: f64| Said(check_exchange(&v, give, get, amount)),
        "merchantsNeeded" => |r: Res| merchants_needed(&r),
        "oasisSlots" => |hall: i32| oasis_slots(hall),
        "ramDamage" => |rams: f64, wall: f64, factor: f64| ram_damage(rams, wall, factor),
        "catapultDamage" => |catapults: f64, level: f64| catapult_damage(catapults, level),
        "defensePower" => |defender: Units, attacker: Units, wall: f64| defense_power(&defender, &attacker, wall),
        "takeLoot" => |stock: Res, survivors: Units, loot: f64, carry: f64, hidden: f64| take_loot(&stock, &survivors, loot, carry, hidden),
        "approachBlocker" => |a: Approach, u: Units| approach_blocker(a, &u),
        "openingBlocker" => |o: Opening, u: Units| opening_blocker(o, &u),
        "applyRealm" => |e: Effects, r: RealmMods| { let mut e = e; apply_realm(&mut e, &r); e },
        "fight" => |mission: March, attacker: Units, defender: Units, wall: i32, e: Option<Effects>, retreat_at: f64, state: u32| {
            let mut rng = Rng(state);
            (Battle::new(mission, &attacker, &defender, wall, &e.unwrap_or_else(Effects::neutral), retreat_at).fight(&mut rng, true), rng.0)
        },
        "defensiveCount" => |villages: usize, p: Personality| defensive_count(villages, &PERSONALITIES[p.i()]),
        "neutralEffects" => | | Effects::neutral(),
        "planEffects" => |plan: BattlePlan, traits: Vec<Trait>, doctrine: Doctrine| plan_effects(&plan, &traits, doctrine).told(),
        "applyLeader" => |e: Effects, b: Leader| { let mut e = e; apply_leader(&mut e, &b); e },
        "cultureMods" => |a: Option<Culture>, d: Option<Culture>| culture_mods(a.map(|c| &CULTURES[c.i()]), d.map(|c| &CULTURES[c.i()])),
        "predict" => |f: Forecast, samples: usize, seed: u32| {
            let mut p = f.prospect().predict(&f.plan.unwrap_or_else(|| default_plan(f.mission)), samples, seed);
            p.effects = p.effects.told();
            p
        },
        "advise" => |f: Forecast, retreat_at: f64, samples: usize, screen: Option<usize>| {
            let mut a = f.prospect().advise(retreat_at, samples, screen);
            a.prediction.effects = a.prediction.effects.told();
            a
        },
        "morale" => |attacker: f64, defender: f64, owner: Owner| morale(attacker, defender, owner),
        "describeQuality" => |quality: Quality, age: f64| describe_quality(quality, age),
        "describeStrength" => |count: f64, watchtower: i32| describe_strength(count, watchtower),
        "guardStrength" => |time: f64| guard_strength(time),
        "guardHost" => |time: f64| guard_host(time),
        "shrineGarrison" => |time: f64| shrine_garrison(time),
        "leaderBonus" => |w: Warlord, target: Village| leader_bonus(&w, &target),
        "healPerHour" => |w: Warlord| w.heal_per_hour(),
        "talentsPending" => |w: Warlord| w.talents_pending(),
        "xpForKills" => |losses: Units| xp_for_kills(&losses),
        "offenseOf" => |u: Units| offense_of(&u),
        "defenseOf" => |u: Units| defense_of(&u),
        "armySpeed" => |u: Units, mounted: f64| u.speed(mounted),
        "villagesToRule" => |total: f64| villages_to_rule(total),
        "tributeGain" => |t: Tribe, r: Res| tribute_gain(&t, &r),
    }
    Some(Ok(()))
}

/// Questions about the world as it is. None when it is no such question.
pub fn ask(s: &State, name: &str, args: &str, out: &mut Vec<u8>) -> Option<Told> {
    macro_rules! answer {
        ($($name:literal => |$($arg:ident: $type:ty),*| $value:expr),* $(,)?) => {
            match name {
                $($name => match serde_json::from_str::<($($type,)*)>(args) {
                    Ok(($($arg,)*)) => write_json(out, &$value),
                    Err(e) => return Some(Err(e)),
                },)*
                _ => return None,
            }
        };
    }
    #[derive(Serialize)]
    struct Sides {
        total: usize,
        sides: Vec<SideStanding>,
    }
    answer! {
        // villages
        "netProduction" => |v: Vid, at: Option<f64>| net_production(s, &s[v], at),
        "ownedTroops" => |v: Vid| owned_troops(s, &s[v]),
        "checkUpgrade" => |v: Vid, t: Target| check_upgrade(s, &s[v], t, None),
        "checkTrain" => |v: Vid, unit: Unit, count: f64| check_train(s, &s[v], unit, count),
        "trainingHoursLeft" => |v: Vid, yard: Yard| training_hours_left(s, &s[v], yard),
        "merchantsAvailable" => |v: Vid| merchants_available(s, &s[v]),
        "checkSendResources" => |from: Vid, to: Vid, r: Res| check_send_resources(s, from, to, &r),
        "checkSend" => |from: Vid, to: Vid, troops: Units, mission: March, plan: Option<BattlePlan>, warlord: bool| check_send(s, &Order { from, to, troops, mission, plan, warlord }),
        "checkResearch" => |v: Vid, unit: Unit| check_research(s, v, unit),
        "smithyLevel" => |owner: Owner| smithy_level(s, owner),
        "researchMods" => |owner: Owner| research_mods(s, owner),
        "checkClaim" => |v: Vid, oasis: Vid| Said(check_claim(s, v, oasis)),
        "checkRelease" => |oasis: Vid| Said(check_release(s, oasis)),
        "guardBonus" => |v: Vid| guard_bonus(s, &s[v]),
        "canLead" => |v: Vid| Said(can_lead(s, v)),
        "guardedBy" => |at: (i32, i32)| guarded_by(s, &at).map(|v| v.id),
        "expansionSlots" => |owner: Owner| [total_expansion_slots(s, owner), used_expansion_slots(s, owner), free_expansion_slots(s, owner)],
        "villagesNear" => |from: Vec<Vid>, range: f64| s.villages.near(&from, range),
        // scouting and battle
        "estimateDefenders" => |id: Vid| estimate_defenders(s, id),
        "estimateLoyalty" => |id: Vid, travel: f64| estimate_loyalty(s, id, travel),
        "realmMods" => |attacker: Owner, defender: Owner| realm_mods(s, attacker, defender),
        // clans and alliances
        "questDone" => |index: usize| quest_done(s, index),
        "standing" => |owner: Owner| standing(s, owner),
        "rankings" => | | rankings(s),
        "dominantOwner" => | | dominant_owner(s),
        "pactAnswer" => |id: Owner| pact_answer(s, id),
        "checkTribute" => |v: Vid, id: Owner, r: Res| Said(check_tribute(s, v, id, &r)),
        "sideStandings" => | | { let (total, sides) = side_standings(s); Sides { total, sides } },
        "relicLeader" => | | relic_leader(s),
        "memberLimit" => | | member_limit(s),
        "submitRatio" => | | submit_ratio(s),
        "submissionAnswer" => |id: Owner, side: Side| Said(submission_answer(s, id, side)),
        "checkFound" => |name: String| Said(check_found(s, &name)),
        "checkInvite" => |id: Owner| Said(check_invite(s, id)),
        "checkJoin" => |id: Aid| Said(check_join(s, id)),
        "checkTarget" => |side: Option<Side>| Said(check_target(s, side)),
        "checkEdit" => |name: String, tag: String| Said(check_edit(s, &name, &tag)),
        "statPoint" => | | stat_point(s),
        "ledgerRow" => |id: Owner| ledger_row(s, id),
        "nextPlayerEventAt" => | | next_player_event_at(s),
    }
    Some(Ok(()))
}
