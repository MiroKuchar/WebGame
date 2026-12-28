//! Time. The world moves from one timed event to the next: builds and research finish, armies arrive and fight. On
//! every whole hour the world takes its turn; the clans take theirs spread over the hour, a few at a time.
use crate::ai::{CLAN_SLOTS, clans_turn};
use crate::ai_alliance::alliance_turn;
use crate::ai_war::{next_wave_at, send_due_waves};
use crate::alliance::leave_alliance;
use crate::army::train_for;
use crate::army::training_rate;
use crate::barbarians::{barbarian_turn, next_sighting, spot_incoming};
use crate::chronicle::update_chronicle;
use crate::conquest::regen_loyalty;
use crate::data::*;
use crate::diplomacy::{alive_tribes, diplomacy_turn};
use crate::guardians::{guard_strength, guardians_turn};
use crate::guests::dismiss_strangers;
use crate::hero::heal_warlord;
use crate::kit::*;
use crate::lookup::next_build_at;
use crate::movement::resolve_arrival;
use crate::oasis::regrow_beasts;
use crate::realm::check_victory;
use crate::research::{complete_research, next_research_at};
use crate::restart::{safe_until, start_again};
use crate::state::*;
use crate::village::*;
use crate::world::*;
use crate::world_stats::record_world;
use std::rc::Rc;

/// Share of a barbarian village's normal garrison that comes back each game hour (at least 1 of each type).
pub const BARBARIAN_REGEN: f64 = 0.15;
/// Two moments closer than this (in game hours, about 4 ms) are the same moment.
pub const EPS: f64 = 1e-9;
/// A span shorter than this (game hours) is not split any further.
const MIN_SPLIT: f64 = 0.02;

/// The next finished research or joint strike setting out. Only a clan's turn (or the player) adds one, so this holds in between.
fn next_timer(s: &State) -> f64 {
    next_research_at(s).min(next_wave_at(s))
}
/// The next thing the player would want to see happen: their builds, research and armies, and the hour's turn.
pub fn next_player_event_at(s: &State) -> f64 {
    let job = s.research.get(&PLAYER).and_then(|r| r.job.as_ref()).map(|j| j.finish_at);
    let theirs = s.villages_of(PLAYER).iter().flat_map(|v| {
        let marches = s.movements.from(*v).chain(s.movements.to(*v)).map(|m| m.arrive_at);
        marches.chain([next_build_at(&s[*v])])
    });
    earliest(theirs.chain(job).chain([(s.time + EPS).floor() + 1.0]))
}

/// The most grain an hour one training point can add to a village's upkeep.
fn hungriest() -> f64 {
    UNITS.iter().filter(|u| u.train_points > 0.0).map(|u| u.upkeep / u.train_points).fold(0.0, f64::max)
}
/// Brings a village's resources and training up to `time`: both grow continuously between events. Every change to
/// what a village makes settles it first, so the rate used here held for the whole span. Grain stops at zero;
/// famine is dealt with each hour.
///
/// New soldiers eat from the moment they step out, so the grain rate only ever falls within a span: the store rises,
/// then sinks. That lets the span be worked out in one go, however many step out in it.
pub fn settle(s: &mut State, id: Vid, time: f64, events: &mut Events) {
    let v = &s[id];
    let h = time - v.settled_at;
    if h <= 0.0 {
        return;
    }
    if v.oasis.is_some() {
        s[id].settled_at = time;
        return;
    }
    // The season the span lies in: a settling on the stroke of a new season still pays out the old one.
    let net = net_production(s, v, Some(v.settled_at + EPS));
    let caps = storage_caps(v);
    let mut eaten = 0.0;
    if v.owner != BARBARIAN && v.training.0.iter().any(|q| !q.is_empty()) {
        let f = s.speed.produce();
        let grain = v.resources[Resource::Grain];
        let (gain, cap) = (net[Resource::Grain], caps[Resource::Grain]);
        // A store that fills up before the new mouths tip the balance: take the span in two.
        if h > MIN_SPLIT && gain > 0.0 && grain + gain * h > cap {
            let points: f64 = Yard::ALL.iter().map(|y| training_rate(s, v, *y)).sum();
            if gain < f * h * points * hungriest() {
                let half = v.settled_at + h / 2.0;
                settle(s, id, half, events);
                return settle(s, id, time, events);
            }
        }
        eaten = train_for(s, id, h, events) * f;
    }
    let v = &mut s[id];
    for (k, have) in v.resources.0.iter_mut().enumerate() {
        let next = *have + net.0[k] * h - if k == Resource::Grain.i() { eaten } else { 0.0 };
        *have = caps.0[k].max(*have).min(next).max(0.0);
    }
    v.settled_at = time;
}
pub fn settle_owner(s: &mut State, owner: Owner, events: &mut Events) {
    if owner != BARBARIAN {
        for v in s.villages_of(owner).to_vec() {
            settle(s, v, s.time, events);
        }
    }
}
pub fn settle_all(s: &mut State, events: &mut Events) {
    for i in 0..s.village_order.len() {
        settle(s, s.village_order[i], s.time, events);
    }
}

/// A decided game stands still; an observed world, and a game played on after victory, go on.
pub fn time_stands(s: &State) -> bool {
    s.outcome.is_some() && !s.observer && !s.play_on
}
/// Lets time pass up to the game hour `to`.
pub fn advance(s: &mut State, to: f64) {
    let mut events = Events::new();
    let mut rng = Rng(s.rng_state);
    s.movements.tidy();
    let mut timer = next_timer(s);
    while s.time < to - EPS && !time_stands(s) {
        let next = ((s.time + EPS) * CLAN_SLOTS).floor() + 1.0;
        let next_slot = next / CLAN_SLOTS;
        let event = s.villages.next_build_done().min(s.movements.next_arrival()).min(next_sighting(s));
        s.time = s.time.max(to.min(next_slot).min(timer).min(event));
        if timer <= s.time + EPS {
            complete_research(s, &mut events);
            send_due_waves(s);
            timer = next_timer(s);
        }
        resolve_due(s, &mut rng, &mut events);
        if (s.time - next_slot).abs() < EPS && !time_stands(s) {
            s.time = next_slot;
            let slot = (next % CLAN_SLOTS) as usize;
            if slot == 0 {
                hour_tick(s, &mut rng, &mut events);
                s.villages.builds_changed();
            }
            if !time_stands(s) {
                clans_turn(s, slot, &mut events);
            }
            timer = next_timer(s);
        }
    }
    if !time_stands(s) {
        s.time = s.time.max(to);
    }
    settle_all(s, &mut events);
    s.rng_state = rng.0;
    events.sort_by(|a, b| by(a.at, b.at));
    add_to_log(s, events);
    if s.observer {
        trim_world_reports(&mut s.reports);
    } else {
        keep_last(&mut s.reports, MAX_REPORTS);
    }
}
pub fn keep_last<T>(list: &mut Vec<T>, most: usize) {
    list.drain(..list.len().saturating_sub(most));
}
pub fn add_to_log(s: &mut State, events: Events) {
    s.log.extend(events.into_iter().map(Rc::new));
    keep_last(&mut s.log, MAX_LOG);
}
/// Clans raid camps and scout all day long: those reports have limits of their own, so they never push out the wars.
pub fn trim_world_reports(reports: &mut Vec<Rc<Report>>) {
    let (mut war, mut farming, mut scouting) = (OBSERVER_MAX_REPORTS - 2 * OBSERVER_MAX_MINOR, OBSERVER_MAX_MINOR, OBSERVER_MAX_MINOR);
    if reports.len() <= OBSERVER_MAX_MINOR {
        return;
    }
    let mut keep: Vec<bool> = reports
        .iter()
        .rev()
        .map(|r| {
            let left = match r.class() {
                ReportClass::War => &mut war,
                ReportClass::Farming => &mut farming,
                ReportClass::Scouting => &mut scouting,
            };
            let fits = *left > 0;
            *left = left.saturating_sub(1);
            fits
        })
        .collect();
    reports.retain(|_| keep.pop().unwrap_or(false));
}

/// Everything else due at the current moment: finished builds, then arrivals in order.
fn resolve_due(s: &mut State, rng: &mut Rng, events: &mut Events) {
    let now = s.time;
    for id in s.villages.built_by(now + EPS) {
        settle(s, id, now, events);
        complete_construction(&mut s.villages, id, now, events);
    }
    spot_incoming(s, events);
    let places = s.movements.arrived(now + EPS);
    if places.is_empty() {
        return;
    }
    let mut due: Vec<(f64, u32, usize)> = places.into_iter().filter_map(|p| s.movements.at(p).map(|m| (m.arrive_at, m.id.n(), p))).collect();
    due.sort_by(|a, b| by(a.0, b.0).then(a.1.cmp(&b.1)));
    for (.., place) in due {
        // Taken only now: an earlier arrival may have taken this army's home, giving it a new one or none.
        let Some(m) = s.movements.take(place) else { continue };
        let known = |s: &State| [m.home_id, m.to_id].into_iter().filter(|v| s.villages.get(*v).is_some()).collect::<Vec<_>>();
        for v in known(s) {
            settle(s, v, now, events);
        }
        // A capture can change what all of both owners' villages make (relics, armies finding a new home).
        if m.troops[Unit::Noble] > 0.0 {
            for v in known(s) {
                settle_owner(s, s[v].owner, events);
            }
        }
        resolve_arrival(s, &m, rng, events);
        // A siege may have wrecked what was being built.
        if s.villages.get(m.to_id).is_some() {
            s.villages.build_changed(m.to_id);
        }
    }
    check_fallen(s, rng, events);
}

/// The world's turn, once every game hour: famine, barbarians, diplomacy and alliances, recovery, victory, the
/// chronicle, and the Watchtower's look-out.
pub fn hour_tick(s: &mut State, rng: &mut Rng, events: &mut Events) {
    let hour = round(s.time);
    settle_all(s, events);
    for id in s.villages.settled().to_vec() {
        if s[id].resources[Resource::Grain] > 0.0 {
            continue;
        }
        // In mouths, not in grain at this world's resource speed: each deserter is one mouth less.
        let short = -net_production(s, &s[id], Some(s.time - EPS))[Resource::Grain] / s.speed.produce();
        if short > 0.0 {
            desert(s, id, short, events);
        }
    }
    barbarian_turn(s, rng);
    guardians_turn(s, events);
    send_due_waves(s);
    diplomacy_turn(s, events);
    alliance_turn(s, events);
    dismiss_strangers(s);
    regen_loyalty(s);
    regrow_beasts(s);
    heal_warlord(s);
    let growth = if hour % GUARD_GROWTH_EVERY == 0.0 { guard_strength(s.time) / guard_strength(s.time - 1.0) } else { 1.0 };
    for v in s.villages.iter_mut() {
        v.exchange_used = 0.0;
        let Some(camp) = &mut v.barbarian else { continue };
        // Unclaimed shrines gather more guardians.
        if v.relic.is_some() {
            camp.garrison = camp.garrison.map(|n| round(n * growth));
        }
        let rate = if v.relic.is_some() { SHRINE_REGEN } else { BARBARIAN_REGEN };
        for (have, full) in v.troops.0.iter_mut().zip(camp.garrison.0) {
            if *have < full {
                *have = full.min(*have + (full * rate).ceil().max(1.0));
            }
        }
    }
    check_victory(s, events);
    // The chronicle and achievements are the player's; an observed world has no player.
    if s.observer {
        record_world(s, hour);
    } else {
        update_chronicle(s, hour, events);
    }
    spot_incoming(s, events);
}
/// Famine: home troops desert until upkeep is covered, but no more than MAX_DESERTION of them per hour. The hungriest
/// units leave first.
fn desert(s: &mut State, id: Vid, mut deficit: f64, events: &mut Events) {
    let time = s.time;
    let v = &mut s[id];
    let mut deserted = Units::NONE;
    let mut budget = (v.troops.total() * MAX_DESERTION).floor().max(1.0);
    let mut order = Unit::ALL.to_vec();
    order.sort_by(|a, b| by(UNITS[b.i()].upkeep, UNITS[a.i()].upkeep));
    for u in order {
        while deficit > 1e-6 && budget > 0.0 && v.troops[u] > 0.0 {
            v.troops[u] -= 1.0;
            deserted[u] += 1.0;
            deficit -= UNITS[u.i()].upkeep;
            budget -= 1.0;
        }
    }
    if v.owner == PLAYER {
        let text = if deserted.any() { format!("Famine in {}! {} deserted.", v.name, deserted.describe()) } else { format!("{} is starving: grain stores are empty.", v.name) };
        events.push(GameEvent::new(time, EventKind::Warning, text).of(id));
    }
}
/// Everything an owner without villages leaves behind.
fn scatter(s: &mut State, owner: Owner) {
    s.pacts.retain(|p| p.a != owner && p.b != owner);
    leave_alliance(s, owner, Happening::Fell);
    s.research.shift_remove(&owner);
}
/// Whoever loses their last village starts again somewhere else, alone and under protection for a while. Only in
/// Ironman is the player's fall the end. A clan is gone for good when the land has no room left.
pub fn check_fallen(s: &mut State, rng: &mut Rng, events: &mut Events) {
    let time = s.time;
    for id in alive_tribes(s).map(|t| t.id).filter(|t| s.villages_of(*t).is_empty()).collect::<Vec<_>>() {
        scatter(s, id);
        s.tribe_mut(id).ai = None;
        let again = start_again(s, id, rng);
        let t = s.tribe_mut(id);
        let Some(seat) = again else {
            t.fallen = Some(time);
            events.push(GameEvent::new(time, EventKind::Conquest, format!("{} is no more: their last village has fallen.", t.name)));
            continue;
        };
        t.restarts = Some(t.restarts.unwrap_or(0.0) + 1.0);
        t.restarted_at = Some(time);
        let t = s.tribe(id);
        let until = when_text(safe_until(s, id).unwrap_or(time));
        let text = format!("{} lost their last village. {} starts again at {}, protected until {until}.", t.name, t.chieftain, s[seat].name);
        events.push(GameEvent::new(time, EventKind::Conquest, text));
    }
    if s.observer || s.outcome.as_ref().is_some_and(|o| o.kind == Ending::Defeat) || !s.villages_of(PLAYER).is_empty() {
        return;
    }
    let again = if s.ironman { None } else { start_again(s, PLAYER, rng) };
    let Some(seat) = again else {
        s.outcome = Some(GameOutcome { kind: Ending::Defeat, at: time, by: None });
        s.play_on = false;
        events.push(GameEvent::new(time, EventKind::Warning, "Your last village has fallen. Your tribe is scattered.".into()));
        return;
    };
    scatter(s, PLAYER);
    s.warlord.home_id = seat;
    s.warlord.away = false;
    s.warlord.health = s.warlord.health.min(50.0);
    let until = when_text(safe_until(s, PLAYER).unwrap_or(time));
    let text = format!("Your last village has fallen. The survivors start again at {}. Nobody may attack you before {until}, unless you attack someone first.", s[seat].name);
    events.push(GameEvent::new(time, EventKind::Warning, text).of(seat));
}
