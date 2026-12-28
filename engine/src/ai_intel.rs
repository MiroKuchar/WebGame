//! What rival clans know. A clan judges another clan's village only by what its Scouts and battles showed, so it can
//! be fooled; barbarian camps it judges by their size and by earlier raids, without scouting.
use crate::data::*;
use crate::guests::garrison_of;
use crate::intel::Defenders;
use crate::kit::*;
use crate::state::*;
use crate::village::{gross_production, storage_capacity};
use crate::worldgen::barbarian_tier;
use std::sync::LazyLock;

/// Sightings are forgotten after this many game hours.
const SIGHTING_KEPT: f64 = 72.0;
/// A camp that cost more than it brought is left alone this long.
const FARM_REST: f64 = 24.0;
/// Camps differ from their tier's usual garrison by up to 30%: allow for a strong one until it has been met.
const UNKNOWN_CAMP_MARGIN: f64 = 1.25;

impl ClanPlan {
    fn new() -> ClanPlan {
        ClanPlan {
            phase: Phase::Opening,
            planned_at: -1000.0,
            roles: Map::default(),
            sightings: Map::default(),
            farms: Map::default(),
            operation: None,
            loans: vec![],
            turned_down: None,
            attacked_by: Map::default(),
        }
    }
    /// Game hours since this owner last attacked the clan.
    pub fn since_attack(&self, by: Owner, now: f64) -> f64 {
        self.attacked_by.get(&by).map_or(f64::INFINITY, |at| now - at)
    }
}
static NO_PLAN: LazyLock<ClanPlan> = LazyLock::new(ClanPlan::new);
/// A clan's plan as it stands (an empty one before it made any).
pub fn plan_of(s: &State, clan: Owner) -> &ClanPlan {
    s.tribes.get(&clan).and_then(|t| t.ai.as_ref()).unwrap_or(&NO_PLAN)
}
/// A clan's plan, made on first use.
pub fn plan_mut(s: &mut State, clan: Owner) -> &mut ClanPlan {
    s.tribe_mut(clan).ai.get_or_insert_with(ClanPlan::new)
}

/// What an army cost to train.
fn army_worth(u: &Units) -> f64 {
    u.0.iter().zip(&UNITS).filter(|(n, _)| **n > 0.0).map(|(n, d)| n * d.cost.sum()).sum()
}
pub fn is_fresh(seen: &Sighting, now: f64) -> bool {
    seen.failed_at.is_none() && now - seen.at <= SIGHTING_FRESH
}

/// A clan's Scouts came home (or did not: nothing seen).
pub fn record_clan_scouting(s: &mut State, owner: Owner, target: Vid, seen: Option<&Snapshot>) {
    if !s.tribes.contains_key(&owner) {
        return;
    }
    let at = s.time;
    let sightings = &mut plan_mut(s, owner).sightings;
    let Some(seen) = seen else {
        let none = Sighting { at, troops: Units::NONE, wall: 0, loyalty: 100.0, resources: None, buildings: None, failed_at: None };
        sightings.entry(target).or_insert(none).failed_at = Some(at);
        return;
    };
    // A rough count is taken at its worst.
    let news = Sighting { at: seen.at, troops: seen.troops_max, wall: seen.wall, loyalty: seen.loyalty, resources: seen.resources, buildings: seen.buildings, failed_at: None };
    sightings.insert(target, news);
}
/// Both sides of a battle learn from it. Runs after losses, loot and damage are settled.
pub fn record_clan_battle(s: &mut State, attacker: Owner, target: Vid, defender: Owner, met: &Units, loot: &Res, losses: &Units) {
    let time = s.time;
    if attacker != BARBARIAN && s.tribes.contains_key(&defender) {
        plan_mut(s, defender).attacked_by.insert(attacker, time);
    }
    let v = &s[target];
    if v.oasis.is_some() || !s.tribes.contains_key(&attacker) {
        return;
    }
    let (left, troops, wall, loyalty, resources) = (v.resources, garrison_of(v), v.buildings[Building::Wall], v.loyalty, v.resources);
    let plan = plan_mut(s, attacker);
    if defender == BARBARIAN {
        let old = plan.farms.get(&target).and_then(|f| f.garrison).unwrap_or(Units::NONE);
        let garrison = Units(std::array::from_fn(|i| met.0[i].max(old.0[i])));
        let rest_until = (army_worth(losses) > loot.sum()).then_some(time + FARM_REST);
        plan.farms.insert(target, Farm { hit_at: time, left: left.sum(), garrison: Some(garrison), rest_until });
    }
    let buildings = plan.sightings.get(&target).and_then(|old| old.buildings);
    plan.sightings.insert(target, Sighting { at: time, troops, wall, loyalty, resources: Some(resources), buildings, failed_at: None });
}
/// A village changed hands: whatever clans believed about it no longer holds.
pub fn forget_village(s: &mut State, id: Vid) {
    for plan in s.tribes.values_mut().filter_map(|t| t.ai.as_mut()) {
        plan.sightings.shift_remove(&id);
        plan.farms.shift_remove(&id);
        if let Some(down) = &mut plan.turned_down {
            down.shift_remove(&id);
        }
        plan.roles.shift_remove(&id);
        plan.loans.retain(|l| l.from_id != id && l.to_id != id);
    }
}
pub fn prune_sightings(plan: &mut ClanPlan, now: f64) {
    if let Some(down) = &mut plan.turned_down {
        down.retain(|_, at| now - *at <= SIGHTING_FRESH);
    }
    plan.sightings.retain(|_, seen| now - seen.at.max(seen.failed_at.unwrap_or(0.0)) <= SIGHTING_KEPT);
}

fn tier_of(camp: &Village) -> &'static CampTier {
    barbarian_tier(camp.barbarian.as_ref().map_or(1, |b| b.tier))
}
/// The garrison a clan expects at a barbarian village: the biggest it has met there, or what such a camp usually has.
pub fn camp_garrison(plan: &ClanPlan, camp: &Village) -> Units {
    // Everyone hears how strong the guard of a relic shrine is.
    if let (Some(_), Some(b)) = (camp.relic, &camp.barbarian) {
        return b.garrison;
    }
    plan.farms.get(&camp.id).and_then(|f| f.garrison).unwrap_or_else(|| tier_of(camp).garrison.map(|n| (n * UNKNOWN_CAMP_MARGIN).ceil()))
}
pub fn camp_wall(camp: &Village) -> i32 {
    if camp.relic.is_some() { camp.buildings[Building::Wall] } else { tier_of(camp).wall }
}
/// What a camp should hold when raiders get there: what the last raid left, and what its fields made since.
pub fn camp_stores(plan: &ClanPlan, camp: &Village, at: f64) -> f64 {
    let cap = storage_capacity(tier_of(camp).storage) * 4.0;
    plan.farms.get(&camp.id).map_or(cap * 0.4, |farm| cap.min(farm.left + gross_production(camp).sum() * (at - farm.hit_at).max(0.0)))
}
/// The defenders, wall and stores a clan reckons with at a village; nothing when it must scout first.
pub fn believed(plan: &ClanPlan, target: &Village, now: f64) -> Option<Defenders> {
    if target.owner == BARBARIAN {
        let each = camp_stores(plan, target, now) / 4.0;
        return Some(Defenders { troops: camp_garrison(plan, target), wall: camp_wall(target), resources: Res([each; 4]) });
    }
    let seen = plan.sightings.get(&target.id).filter(|seen| is_fresh(seen, now))?;
    Some(Defenders { troops: seen.troops, wall: seen.wall, resources: seen.resources.unwrap_or(Res([storage_capacity(4) * 0.4; 4])) })
}
