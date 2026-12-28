//! Whoever loses everything starts again: a new village somewhere else, under protection for a while.
use crate::data::*;
use crate::guardians::has_relic_land;
use crate::kit::*;
use crate::state::*;
use crate::world::*;
use crate::worldgen::{middle_of, place_name, rival_capital};
use std::rc::Rc;

/// How far a new village keeps from settled ones. It settles for less when the land is full.
const ROOM: [f64; 5] = [12.0, 9.0, 7.0, 5.0, 4.0];
const TRIES: usize = 400;

/// A free place for a clan that starts again: open land, far from the relic land and from neighbours.
fn free_place(s: &State, rng: &mut Rng) -> Option<(i32, i32)> {
    let w = &s.world;
    let middle = middle_of(w);
    let keep_out = if has_relic_land(s) { w.heart.unwrap_or(0) as f64 + START_MARGIN } else { 0.0 };
    ROOM.iter().find_map(|room| {
        (0..TRIES).find_map(|_| {
            let at = (rng.int(3.0, (w.width - 4) as f64) as i32, rng.int(3.0, (w.height - 4) as f64) as i32);
            let free =
                w.passable(at.0, at.1) && distance(&at, &middle) >= keep_out && s.villages.iter().all(|v| distance(v, &at) >= if v.owner == BARBARIAN { 2.5 } else { *room });
            free.then_some(at)
        })
    })
}
/// Founds the new village, or returns nothing when the land has no room.
pub fn start_again(s: &mut State, owner: Owner, rng: &mut Rng) -> Option<Vid> {
    let at = free_place(s, rng)?;
    let culture = if owner == PLAYER { s.culture } else { s.tribe(owner).culture };
    let mut used: Set<Rc<str>> = s.villages.iter().map(|v| v.name.clone()).collect();
    let name = place_name(rng, culture, &mut used);
    let mut v = rival_capital(rng, &s.next('n').to_string(), &name, owner, at, s.difficulty);
    // Later starts are a little further along, so they are not hopelessly behind.
    let more = (s.time / 60.0).floor().min(8.0) as i32;
    v.fields.0.iter_mut().for_each(|level| *level += more);
    v.buildings[Building::Hall] += more / 2;
    v.buildings[Building::Warehouse] += more;
    v.buildings[Building::Granary] += more;
    v.settled_at = s.time;
    if owner == PLAYER {
        v.traits.clear();
        s.world.reveal(at.0, at.1, VILLAGE_SIGHT);
    }
    let id = v.id;
    s.village_order.push(id);
    s.villages.add(v);
    s.safe_until.get_or_insert_default().insert(owner, s.time + SAFE_HOURS);
    Some(id)
}
pub fn safe_until(s: &State, owner: Owner) -> Option<f64> {
    s.safe_until.as_ref()?.get(&owner).copied()
}
/// Nobody may attack this owner now: they have only just started again.
pub fn is_safe(s: &State, owner: Owner) -> bool {
    safe_until(s, owner).is_some_and(|until| until > s.time)
}
