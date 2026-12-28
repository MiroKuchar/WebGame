//! A clan's long view: how far along it is and what each village is for. Strong players open with their economy, live
//! off farming, then turn villages into specialists and expand behind a full attack army.
use crate::ai_intel::*;
use crate::army::owned_troops;
use crate::data::*;
use crate::diplomacy::has_pact;
use crate::kit::*;
use crate::state::*;
use crate::village::population;

/// A clan looks at its plan again every this many game hours.
pub const PLAN_EVERY: f64 = 6.0;
/// Share of a village's gross grain kept free: food for new buildings and a cushion for winter.
pub const GRAIN_RESERVE: f64 = 0.08;
/// An attack army this complete may strike.
pub const NUKE_READY: f64 = 0.7;
/// No attack army is planned smaller than this (grain upkeep, about 400 troops), however poor the land.
const NUKE_MIN: f64 = 60.0;
const OFFENSE_UNITS: [Unit; 6] = [Unit::Axe, Unit::LightCav, Unit::MountedArcher, Unit::HeavyCav, Unit::Ram, Unit::Catapult];
const DEFENSE_UNITS: [Unit; 3] = [Unit::Spear, Unit::Sword, Unit::Archer];

/// The attack army a village aims for, as a share of all the troops its land can feed.
fn nuke_share(role: Role) -> f64 {
    match role {
        Role::Offense => 0.75,
        Role::Hybrid => 0.4,
        Role::Defense => 0.0,
    }
}
impl ClanPlan {
    pub fn role(&self, v: Vid) -> Role {
        self.roles.get(&v).copied().unwrap_or(Role::Hybrid)
    }
}
pub fn average_field(v: &Village) -> f64 {
    v.fields.0.iter().sum::<i32>() as f64 / 4.0
}
/// Grain left for troops when the village keeps its reserve: the size of army its land can feed.
pub fn army_capacity(s: &State, v: &Village) -> f64 {
    let bonus = if v.owner.is_clan() { s.difficulty().production } else { 1.0 };
    let gross = FIELD_OUTPUT[3][v.fields[Resource::Grain].clamp(0, MAX_FIELD_LEVEL) as usize] * bonus;
    (gross * (1.0 - GRAIN_RESERVE) - population(v)).max(0.0)
}
/// The attack troops among these, and the defenders.
pub fn offense_of(u: &Units) -> Units {
    Units::of(&OFFENSE_UNITS.map(|x| (x, u[x])))
}
pub fn defense_of(u: &Units) -> Units {
    Units::of(&DEFENSE_UNITS.map(|x| (x, u[x])))
}
/// How complete a village's attack army is with these troops (1 = as big as planned).
pub fn nuke_readiness(s: &State, v: &Village, role: Role, troops: &Units) -> f64 {
    let share = nuke_share(role);
    if share == 0.0 { 0.0 } else { offense_of(troops).upkeep() / NUKE_MIN.max(share * army_capacity(s, v)) }
}
/// Defensive villages a clan of this nature wants among n. The first stays a bit of both until there is a second.
pub fn defensive_count(villages: usize, def: &PersonalityDef) -> usize {
    if villages < 2 { 0 } else { ((villages + 1) as f64 / (def.offense_per_defense + 1.0)).floor() as usize }
}

/// How far each village of a clan is from the nearest possible enemy.
fn room(s: &State, clan: Owner) -> Vec<f64> {
    let mine: Vec<(i32, i32)> = s.villages_of(clan).iter().map(|v| (s[*v].x, s[*v].y)).collect();
    let mut least = vec![i64::MAX; mine.len()];
    for o in std::iter::once(PLAYER).chain(s.tribe_order.iter().copied()).filter(|o| *o != clan && !has_pact(s, clan, *o)) {
        for v in s.villages_of(o) {
            let (x, y) = (s[*v].x, s[*v].y);
            for (d, at) in least.iter_mut().zip(&mine) {
                let (dx, dy) = ((at.0 - x) as i64, (at.1 - y) as i64);
                *d = (*d).min(dx * dx + dy * dy);
            }
        }
    }
    least.into_iter().map(|d| if d == i64::MAX { f64::INFINITY } else { (d as f64).sqrt() }).collect()
}
/// Gives every village a job, the most exposed ones to defend. A village keeps the job it has, so its army is not wasted.
fn assign_roles(s: &State, clan: Owner, def: &PersonalityDef) -> Map<Vid, Role> {
    let vs = s.villages_of(clan);
    if let [only] = vs {
        return Map::from_iter([(*only, Role::Hybrid)]);
    }
    let old = &plan_of(s, clan).roles;
    let wanted = defensive_count(vs.len(), def);
    let mut ranked: Vec<(Vid, bool, f64)> = vs.iter().zip(room(s, clan)).map(|(v, room)| (*v, old.get(v) == Some(&Role::Defense), room)).collect();
    ranked.sort_by(|a, b| b.1.cmp(&a.1).then(by(a.2, b.2)));
    ranked.into_iter().enumerate().map(|(i, (v, ..))| (v, if i < wanted { Role::Defense } else { Role::Offense })).collect()
}
fn next_phase(s: &State, clan: Owner) -> Phase {
    let plan = plan_of(s, clan);
    let vs = || s.villages_of(clan).iter().map(|v| &s[*v]);
    let best = vs().map(average_field).fold(0.0, f64::max);
    let top = |b: Building| vs().map(|v| v.buildings[b]).max().unwrap_or(0);
    if top(Building::Lodge) >= 1 && vs().any(|v| nuke_readiness(s, v, plan.role(v.id), &owned_troops(s, v)) >= NUKE_READY) {
        Phase::Expansion
    } else if top(Building::Smithy) >= 1 && top(Building::Stable) >= 1 && best >= 10.0 {
        Phase::Buildup
    } else if top(Building::Barracks) >= 2 && best >= 6.0 {
        Phase::Farming
    } else {
        Phase::Opening
    }
}
/// Looks at the clan's phase and its villages' jobs again. A clan never falls back to an earlier phase.
pub fn review_plan(s: &mut State, clan: Owner, def: &PersonalityDef) {
    let time = s.time;
    let plan = plan_of(s, clan);
    let known = s.villages_of(clan).iter().all(|v| plan.roles.contains_key(v));
    if known && time - plan.planned_at < PLAN_EVERY {
        return;
    }
    let roles = assign_roles(s, clan, def);
    let plan = plan_mut(s, clan);
    // The first look sets the hour of the later ones: each clan its own, so they don't all plan at once.
    plan.planned_at = if plan.planned_at < 0.0 { time - clan.n() as f64 % PLAN_EVERY } else { time };
    plan.roles = roles;
    let next = next_phase(s, clan);
    let plan = plan_mut(s, clan);
    plan.phase = plan.phase.max(next);
    prune_sightings(plan, time);
}
