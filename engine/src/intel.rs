//! What Scouts see, what the player knows about other villages, and the guesses made from it.
use crate::data::*;
use crate::guardians::loyalty_cap;
use crate::guests::garrison_of;
use crate::kit::*;
use crate::state::*;
use crate::village::{gross_production, population, storage_capacity};
use crate::world::*;
use crate::worldgen::barbarian_tier;
use std::rc::Rc;

pub fn tier_for_survivors(n: f64) -> i32 {
    SCOUT_TIER_SURVIVORS.iter().filter(|need| n >= **need).count() as i32
}
/// What scouts of a tier see at a village right now. Tier-1 ranges are noisy but always contain the truth.
pub fn observe(v: &Village, tier: i32, at: f64, rng: &mut Rng) -> Snapshot {
    let present = garrison_of(v);
    let (mut min, mut max) = (present, present);
    if tier < 2 {
        for (i, n) in present.0.iter().enumerate() {
            min.0[i] = (n * (0.55 + 0.3 * rng.next())).floor();
            max.0[i] = (n * (1.15 + 0.3 * rng.next())).ceil();
        }
    }
    Snapshot {
        at,
        tier,
        loyalty: v.loyalty,
        unrest_until: v.unrest_until,
        troops_min: min,
        troops_max: max,
        wall: v.buildings[Building::Wall],
        resources: (tier >= 2).then_some(v.resources),
        buildings: (tier >= 2).then_some(v.buildings),
        traits: (tier >= 3).then(|| v.traits.clone()),
    }
}
/// Merges a snapshot into what the player knows.
pub fn record_snapshot(s: &mut State, id: Vid, seen: &Snapshot) {
    let intel = Rc::make_mut(s.intel.entry(id).or_default());
    let at = seen.at;
    intel.troops = Some(SeenTroops { at, min: seen.troops_min, max: seen.troops_max });
    intel.wall = Some(SeenWall { at, level: seen.wall });
    intel.loyalty = Some(SeenLoyalty { at, value: seen.loyalty, unrest_until: seen.unrest_until });
    if let Some(amount) = seen.resources {
        intel.resources = Some(SeenStores { at, amount });
    }
    if let Some(levels) = seen.buildings {
        intel.buildings = Some(SeenBuildings { at, levels });
    }
    if let Some(traits) = &seen.traits {
        intel.traits = traits.clone();
        intel.traits_complete = true;
    }
}
/// After a battle the player knows the exact defenders, the wall and any trait that showed itself. Returns newly learned traits.
pub fn record_battle_intel(s: &mut State, id: Vid, defenders: &Units, wall: i32, shown: &[Trait], loyalty: f64, unrest_until: Option<f64>) -> Vec<Trait> {
    let at = s.time;
    let intel = Rc::make_mut(s.intel.entry(id).or_default());
    intel.troops = Some(SeenTroops { at, min: *defenders, max: *defenders });
    intel.wall = Some(SeenWall { at, level: wall });
    intel.loyalty = Some(SeenLoyalty { at, value: loyalty, unrest_until });
    let learned: Vec<Trait> = shown.iter().copied().filter(|t| !intel.traits.contains(t)).collect();
    intel.traits.extend(&learned);
    learned
}

// ---------- estimates for forecasts ----------

ids!(Quality: Rumor = "rumor", Ranges = "ranges", Exact = "exact");

/// One plausible version of the defenders.
#[derive(Clone, Copy, serde::Serialize, serde::Deserialize)]
pub struct Defenders {
    pub troops: Units,
    pub wall: i32,
    pub resources: Res,
}
/// Where the defenders of a forecast come from.
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Belief {
    /// They are taken to be just these.
    Fixed(Defenders),
    /// Drawn anew for each battle from what the player knows.
    Guess(Box<Guess>),
}
#[derive(serde::Serialize, serde::Deserialize)]
pub struct Guess {
    /// The camp's size, or what a clan's village compares to.
    tier: i32,
    troops: Option<SeenTroops>,
    exact: bool,
    age: f64,
    wall: Option<i32>,
    stores: Option<Res>,
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Estimate {
    pub quality: Quality,
    /// Game hours since the troops were last seen.
    pub age: f64,
    pub known_traits: Vec<Trait>,
    /// There may be traits the player has not found yet.
    pub traits_hidden: bool,
    pub belief: Belief,
}
impl Guess {
    pub fn sample(&self, rng: &mut Rng) -> Defenders {
        let spec = barbarian_tier(self.tier);
        let mut troops = Units::NONE;
        for i in 0..troops.0.len() {
            let normal = spec.garrison.0[i];
            troops.0[i] = if let Some(seen) = &self.troops {
                let base = rng.between(seen.min.0[i], seen.max.0[i] + if self.exact { 0.0 } else { 0.999 });
                // Staleness: losses are made good over time (towards the camp's normal size) and numbers drift.
                let regrow = (normal - base).max(0.0) * (self.age * 0.15).min(1.0) * rng.next();
                let drift = if self.age > 0.0 { rng.between(1.0 - 0.03 * self.age, 1.0 + 0.05 * self.age) } else { 1.0 };
                round((base + regrow) * drift.max(0.5)).max(0.0)
            } else {
                round(normal * rng.between(0.3, 1.6))
            };
        }
        let wall = self.wall.unwrap_or_else(|| (spec.wall + rng.int(-1.0, 1.0) as i32).max(0));
        let resources = self.stores.unwrap_or_else(|| Res([storage_capacity(spec.storage) * rng.between(0.2, 0.8); 4]));
        Defenders { troops, wall, resources }
    }
}
/// What the defenders of a village might be, from the player's intel. Without any, it is guessed from the camp's
/// visible size. Old intel gets wider.
pub fn estimate_defenders(s: &State, id: Vid) -> Estimate {
    let v = &s[id];
    if v.oasis.is_some() {
        // Beasts roam in the open: anyone nearby can count them.
        let belief = Belief::Fixed(Defenders { troops: v.troops, wall: 0, resources: Res::NONE });
        return Estimate { quality: Quality::Exact, age: 0.0, known_traits: vec![], traits_hidden: false, belief };
    }
    let unknown = Rc::default();
    let intel: &Rc<Intel> = s.intel.get(&id).unwrap_or(&unknown);
    // Without a camp tier, judge a clan's village by its size.
    let pop = population(v);
    let tier = v.barbarian.as_ref().map_or(
        if pop < 40.0 {
            1
        } else if pop < 120.0 {
            2
        } else if pop < 300.0 {
            3
        } else {
            4
        },
        |b| b.tier,
    );
    let age = intel.troops.as_ref().map_or(0.0, |t| s.time - t.at);
    let exact = intel.troops.as_ref().is_some_and(|t| t.min == t.max);
    let stores = intel.resources.as_ref().map(|seen| {
        let made = gross_production(v).map(|x| x * (s.time - seen.at));
        seen.amount.plus(&made)
    });
    Estimate {
        quality: if intel.troops.is_none() {
            Quality::Rumor
        } else if exact {
            Quality::Exact
        } else {
            Quality::Ranges
        },
        age,
        known_traits: intel.traits.clone(),
        traits_hidden: !intel.traits_complete,
        belief: Belief::Guess(Box::new(Guess { tier, troops: intel.troops.clone(), exact, age, wall: intel.wall.as_ref().map(|w| w.level), stores })),
    }
}
/// Best guess of a village's loyalty: last seen value plus recovery since. With `travel`, for when an army sent now arrives.
pub fn estimate_loyalty(s: &State, id: Vid, travel: f64) -> f64 {
    let cap = loyalty_cap(s, &s[id]);
    let Some(seen) = s.intel.get(&id).and_then(|i| i.loyalty.as_ref()) else { return cap };
    // Loyalty recovers on every whole game hour, except during unrest after a Noble's visit. An army arriving on
    // the hour fights before that hour's recovery.
    let now = (s.time + 1e-9).floor();
    let first = ((seen.at + 1e-9).floor() + 1.0).max((seen.unrest_until.unwrap_or(0.0) - 1e-9).ceil());
    let past = (now - first + 1.0).max(0.0);
    let future = if travel > 0.0 { ((s.time + travel - 1e-9).ceil() - (now + 1.0).max(first)).max(0.0) } else { 0.0 };
    cap.min(seen.value + LOYALTY_REGEN * (past + future))
}
pub fn describe_quality(quality: Quality, age: f64) -> String {
    let when = if age < 1.0 / 60.0 { "just now".into() } else { format!("{} ago", hours_text(age)) };
    match quality {
        Quality::Rumor => "Rumors only: no scout has seen this place.".into(),
        Quality::Exact => format!("Exact count, seen {when}."),
        Quality::Ranges => format!("Rough count, seen {when}."),
    }
}
