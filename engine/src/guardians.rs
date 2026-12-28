//! The guardians of the relic land. Nobody starts there; whoever takes a village near a shrine they still hold is
//! attacked once a day, by a host too strong for one village and meant for a whole alliance to beat.
use crate::battle::default_plan;
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::world::*;

/// Lands made before the relic land existed keep their old peace.
pub fn has_relic_land(s: &State) -> bool {
    s.world.heart.is_some()
}
/// Shrines the guardians still hold (none in a land without a relic land).
pub fn guarded_shrines(s: &State) -> impl Iterator<Item = &Village> {
    s.villages.shrines().filter(|v| v.owner == BARBARIAN && has_relic_land(s))
}
/// Guardians gather more strength every few hours, up to a limit.
pub fn guard_strength(time: f64) -> f64 {
    pow(GUARD_GROWTH, (time / GUARD_GROWTH_EVERY).floor()).min(GUARD_GROWTH_MAX)
}
/// The host that rides out at this point of the game.
pub fn guard_host(time: f64) -> Units {
    SHRINE_HOST.map(|n| round(n * guard_strength(time)))
}
/// The garrison that keeps a shrine at this point of the game.
pub fn shrine_garrison(time: f64) -> Units {
    SHRINE_GARRISON.map(|n| round(n * guard_strength(time)))
}
/// The nearest shrine still held by its guardians that watches over this place, if any.
pub fn guarded_by<'a>(s: &'a State, at: &impl Spot) -> Option<&'a Village> {
    least_by(guarded_shrines(s).filter(|v| distance(*v, at) <= GUARD_RANGE), |v| distance(*v, at))
}
/// The most loyalty a village can have: few people live around a shrine that is still guarded.
pub fn loyalty_cap(s: &State, v: &Village) -> f64 {
    if v.owner == BARBARIAN && v.oasis.is_none() && guarded_by(s, v).is_some() { GUARDED_LOYALTY } else { 100.0 }
}

/// Every hour the guardians look for settlers near their shrines, and ride out at those whose day has come.
pub fn guardians_turn(s: &mut State, events: &mut Events) {
    if !has_relic_land(s) {
        return;
    }
    let shrines: Vec<Vid> = guarded_shrines(s).map(|v| v.id).collect();
    let near = shrines.iter().flat_map(|id| s.villages.near(&[*id], GUARD_RANGE));
    let watched: Set<Vid> = near.filter(|v| s[*v].owner != BARBARIAN).collect();
    for id in s.villages.settled().to_vec() {
        if !watched.contains(&id) {
            s[id].wrath_at = None;
        }
    }
    for id in watched {
        let Some(shrine) = guarded_by(s, &s[id]).map(|v| v.id) else { continue };
        let next = s.time + GUARD_EVERY;
        match s[id].wrath_at {
            None => {
                s[id].wrath_at = Some(next);
                if s[id].owner == PLAYER {
                    let text = format!(
                        "The guardians of {} have seen {}. They ride out on {}, and every {GUARD_EVERY} hours after that. Call your allies.",
                        s[shrine].name,
                        s[id].name,
                        when_text(next)
                    );
                    events.push(GameEvent::new(s.time, EventKind::Warning, text).of(id));
                }
                continue;
            }
            Some(at) if s.time < at - 1e-9 => continue,
            Some(_) => s[id].wrath_at = Some(next),
        }
        let troops = guard_host(s.time);
        let arrive_at = s.time + march_hours(s, distance(&s[shrine], &s[id]), troops.speed(0.0), 0.0);
        let m = Movement { plan: Some(default_plan(March::Assault)), ..Movement::new(s.next('m'), March::Assault, shrine, shrine, id, troops, s.time, arrive_at) };
        s.movements.push(m);
    }
}
