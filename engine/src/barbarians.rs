//! Barbarian camps strike back at whoever keeps raiding them, and the Watchtower looks out for what is coming.
use crate::battle::default_plan;
use crate::data::*;
use crate::diplomacy::owner_name;
use crate::kit::*;
use crate::state::*;
use crate::world::*;

/// Camps further away than this never bother the player.
const WAR_PARTY_RANGE: f64 = 14.0;
/// Grudge fades by this factor each hour.
const GRUDGE_DECAY: f64 = 0.94;

/// Chance per hour that a camp sends a war party, given its grudge.
fn war_party_chance(grudge: f64) -> f64 {
    (0.004 + 0.05 * grudge).min(0.25)
}
/// Camps the player keeps attacking are more likely to send a war party at the nearest player village. At most one
/// new party an hour.
pub fn barbarian_turn(s: &mut State, rng: &mut Rng) {
    for b in s.villages.iter_mut().filter_map(|v| v.barbarian.as_mut()) {
        b.grudge *= GRUDGE_DECAY;
    }
    let targets = s.villages_of(PLAYER).to_vec();
    if s.time < WAR_PARTY_START_HOUR || targets.is_empty() {
        return;
    }
    for id in s.villages.near(&targets, WAR_PARTY_RANGE) {
        let camp = &s[id];
        // Relic guardians ride out for reasons of their own.
        let Some(grudge) = camp.barbarian.as_ref().filter(|_| camp.relic.is_none()).map(|b| b.grudge) else { continue };
        if s.movements.from(id).next().is_some() || rng.next() >= war_party_chance(grudge) {
            continue;
        }
        let share = 0.5 + 0.3 * rng.next();
        let mut troops = camp.troops.map(|n| (n * share).floor());
        troops[Unit::Scout] = 0.0;
        if troops.total() < 10.0 {
            continue;
        }
        let Some(target) = least_by(targets.iter().copied(), |v| distance(camp, &s[*v])) else { return };
        let arrive_at = s.time + march_hours(s, distance(camp, &s[target]), troops.speed(0.0), 0.0);
        let m = Movement { plan: Some(default_plan(March::Raid)), ..Movement::new(s.next('m'), March::Raid, id, id, target, troops, s.time, arrive_at) };
        s.movements.push(m);
        let camp = &mut s[id];
        camp.troops = camp.troops.minus(&troops);
        if let Some(b) = &mut camp.barbarian {
            b.grudge *= 0.5;
        }
        return;
    }
}

/// Game hours before an attack lands that a Watchtower sees it.
pub fn watchtower_warning(level: i32) -> f64 {
    if level <= 0 { 0.0 } else { (1 + level / 3) as f64 }
}
/// The moment the Watchtower sees this army coming at a player village, or never.
pub fn spotted_at(s: &State, m: &Movement) -> f64 {
    if m.spotted || !matches!(m.kind, March::Raid | March::Assault) {
        return f64::INFINITY;
    }
    let mine = |id: Vid| s.villages.get(id).is_some_and(|v| v.owner == PLAYER);
    if !mine(m.to_id) || mine(m.home_id) {
        return f64::INFINITY;
    }
    let warning = watchtower_warning(s[m.to_id].buildings[Building::Watchtower]);
    if warning > 0.0 { m.arrive_at - warning } else { f64::INFINITY }
}
/// The next moment any of the player's Watchtowers sees an army.
pub fn next_sighting(s: &State) -> f64 {
    earliest(s.villages_of(PLAYER).iter().flat_map(|v| s.movements.to(*v)).map(|m| spotted_at(s, m)))
}
/// Marks attacks on the player's villages as spotted once they are within the Watchtower's sight, and warns.
pub fn spot_incoming(s: &mut State, events: &mut Events) {
    for place in s.villages_of(PLAYER).iter().flat_map(|v| s.movements.places_to(*v)).collect::<Vec<_>>() {
        let Some(m) = s.movements.at(place).filter(|m| spotted_at(s, m) <= s.time + 1e-9) else { continue };
        let target = &s[m.to_id];
        let who = match s.villages.get(m.home_id) {
            Some(from) if from.owner != BARBARIAN => format!("an army of {} from {}", owner_name(s, from.owner), from.name),
            from => format!("a war party from {}", from.map_or("the wilds", |v| &v.name)),
        };
        let strength = describe_strength(m.troops.total(), target.buildings[Building::Watchtower]);
        let text = format!("Watchtower: {who} ({strength}) is coming to {}. It strikes on {}.", target.name, when_text(m.arrive_at));
        events.push(GameEvent::new(s.time, EventKind::Warning, text).of(m.to_id));
        if let Some(m) = s.movements.at_mut(place) {
            m.spotted = true;
        }
    }
}
/// How precisely the Watchtower can count an incoming army.
pub fn describe_strength(count: f64, watchtower: i32) -> String {
    if watchtower >= 6 {
        return format!("{count} troops");
    }
    if watchtower >= 3 {
        return format!("about {}–{} troops", round(count * 0.8), round(count * 1.25));
    }
    if count < 100.0 {
        "a small band"
    } else if count < 400.0 {
        "a sizeable force"
    } else if count < 2000.0 {
        "a great army"
    } else {
        "a horde"
    }
    .into()
}
