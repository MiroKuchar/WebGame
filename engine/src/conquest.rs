//! Loyalty, morale, and villages that change hands.
use crate::ai_intel::forget_village;
use crate::data::*;
use crate::guardians::{guarded_shrines, loyalty_cap, shrine_garrison};
use crate::guests::part_guests;
use crate::hero::warlord_flees;
use crate::kit::*;
use crate::oasis::release_oases_of;
use crate::state::*;
use crate::village::population;
use crate::world::*;
use crate::worldgen::{barbarian_tier, roll_traits};

pub fn noble_loyalty_hit(rng: &mut Rng, nobles: f64, power: f64) -> f64 {
    let hit: f64 = (0..nobles as usize).map(|_| rng.int(ENVOY_HIT_MIN, ENVOY_HIT_MAX)).sum();
    round(hit * power)
}
/// Loyalty recovers a little every hour, except during unrest.
pub fn regen_loyalty(s: &mut State) {
    let time = s.time;
    let shrines: Vec<(i32, i32)> = guarded_shrines(s).map(Spot::spot).collect();
    for v in s.villages.iter_mut() {
        if v.unrest_until.is_some_and(|until| time < until) {
            continue;
        }
        v.unrest_until = None;
        let guarded = v.owner == BARBARIAN && v.oasis.is_none() && shrines.iter().any(|at| distance(at, v) <= GUARD_RANGE);
        v.loyalty = (v.loyalty + LOYALTY_REGEN).min(if guarded { GUARDED_LOYALTY } else { 100.0 });
    }
}

/// People of an owner's whole realm, or of a single barbarian village.
pub fn realm_population(s: &State, owner: Owner, village: &Village) -> f64 {
    if owner == BARBARIAN { population(village) } else { s.villages_of(owner).iter().map(|v| population(&s[*v])).sum() }
}
/// An attacker much bigger than its victim fights at reduced strength. Barbarians have no such protection.
pub fn morale(attacker_pop: f64, defender_pop: f64, defender: Owner) -> f64 {
    if defender == BARBARIAN || attacker_pop <= 0.0 { 1.0 } else { (0.3 + (0.7 * defender_pop) / attacker_pop).clamp(0.3, 1.0) }
}
/// The morale of an army from `home` against a village.
pub fn morale_between(s: &State, attacker: Owner, home: &Village, target: &Village) -> f64 {
    if target.owner == BARBARIAN {
        return 1.0;
    }
    morale(realm_population(s, attacker, home), realm_population(s, target.owner, target), target.owner)
}

fn nearest_of(s: &State, owner: Owner, to: Vid) -> Option<Vid> {
    least_by(s.villages_of(owner).iter().copied().filter(|o| *o != to), |o| distance(&s[*o], &s[to]))
}
/// A village changes hands. It stops being a camp, the surviving attackers become its garrison and its queues are
/// cleared. Armies it had out find a new home in the old owner's nearest village (a camp's war parties disband).
pub fn capture_village(s: &mut State, id: Vid, new_owner: Owner, garrison: &Units, rng: &mut Rng, events: &mut Events) {
    let old_owner = s[id].owner;
    let refuge = if old_owner == BARBARIAN { None } else { nearest_of(s, old_owner, id) };
    if old_owner != BARBARIAN {
        part_guests(s, id, refuge);
    }
    let v = &mut s[id];
    let was_camp = v.barbarian.take().is_some();
    v.owner = new_owner;
    v.loyalty = LOYALTY_AFTER_CAPTURE;
    v.unrest_until = None;
    v.wrath_at = None;
    v.doctrine = Doctrine::Hold;
    v.queue.clear();
    v.training = Yards::default();
    v.train_progress = Yards::default();
    v.troops = *garrison;
    v.troops[Unit::Noble] = 0.0;
    // The player's own villages have no hidden traits; a village in rival hands gets new ones to find.
    v.traits = if new_owner == PLAYER { vec![] } else { roll_traits(rng, 2, &v.troops) };
    s.villages.owners_changed();

    for place in s.movements.places_from(id) {
        match refuge {
            Some(refuge) => s.movements.rehome(place, |m| {
                m.home_id = refuge;
                if m.to_id == id {
                    m.to_id = refuge;
                }
            }),
            None => drop(s.movements.take(place)),
        }
    }
    s.intel.shift_remove(&id);
    forget_village(s, id);
    release_oases_of(s, id);
    if old_owner == PLAYER {
        warlord_flees(s, id, events);
    }
    let v = &s[id];
    let event = |kind, text| GameEvent::new(s.time, kind, text);
    if new_owner == PLAYER {
        let camp = if was_camp { " Its fields and buildings are yours." } else { "" };
        events.push(event(EventKind::Conquest, format!("{} has sworn loyalty to your tribe!{camp}", v.name)).of(id));
    } else if old_owner == PLAYER {
        events.push(event(EventKind::Warning, format!("{} has fallen to {}!", v.name, taker(s, new_owner))).of(id));
    } else if s.world.is_explored(v.x, v.y) {
        events.push(event(EventKind::Conquest, format!("Word reaches you: {} took {}.", taker(s, new_owner), v.name)));
    }
}
fn taker(s: &State, owner: Owner) -> &str {
    if owner == BARBARIAN { "the wilds" } else { s.tribes.get(&owner).map_or("a tribe", |t| &t.name) }
}
/// The guardians drove a village's people out: it goes back to the wild, or a shrine back to its guardians.
pub fn back_to_the_wild(s: &mut State, id: Vid, rng: &mut Rng, events: &mut Events) {
    capture_village(s, id, BARBARIAN, &Units::NONE, rng, events);
    let (loyalty, shrine) = (loyalty_cap(s, &s[id]), s[id].relic.is_some());
    let tier = if shrine { 4 } else { 3 };
    let garrison = if shrine { shrine_garrison(s.time) } else { barbarian_tier(3).garrison };
    let v = &mut s[id];
    v.loyalty = loyalty;
    v.troops = garrison.map(|n| (n / 2.0).ceil());
    v.barbarian = Some(Camp { tier, garrison, grudge: 0.0 });
    v.traits = roll_traits(rng, tier, &garrison);
}
