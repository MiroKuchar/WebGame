//! The player's chronicle: totals, a history point every few hours, and achievements.
use crate::army::owned_troops;
use crate::data::*;
use crate::kit::*;
use crate::realm::relics_of;
use crate::state::*;
use crate::time::keep_last;
use crate::village::{net_now, population};

/// The player's tribe right now.
pub fn stat_point(s: &State) -> StatPoint {
    let mine = s.villages_of(PLAYER);
    let mut p = StatPoint { at: s.time, people: 0.0, army: 0.0, villages: mine.len(), production: 0.0 };
    for v in mine.iter().map(|v| &s[*v]) {
        p.people += population(v);
        p.army += owned_troops(s, v).total();
        p.production += net_now(s, v).map(|n| n.max(0.0)).sum();
    }
    p
}
/// Adds what the last hour's reports tell about the player's battles.
fn count_reports(s: &mut State, hour: f64) {
    let mut t = std::mem::take(&mut s.stats.totals);
    for r in s.reports.iter().filter(|r| r.at() > hour - 1.0 && r.at() <= hour) {
        match &**r {
            Report::Scout(r) => t.scouted += f64::from(r.seen.is_some()),
            Report::Battle(r) if r.attacker_owner == PLAYER => {
                if r.attacker_won {
                    t.attacks_won += 1.0;
                } else {
                    t.attacks_lost += 1.0;
                }
                t.loot += r.loot.sum();
                t.slain += r.defender_losses.total();
                t.lost += r.attacker_losses.total();
                t.captured += f64::from(r.captured);
                let cleared = s.villages.get(r.defender_village_id).is_some_and(|v| v.oasis.is_some() && !v.troops.any());
                t.lairs_cleared += f64::from(cleared && r.attacker_won);
            }
            Report::Battle(r) if r.defender_owner == PLAYER => {
                t.defended += f64::from(!r.attacker_won);
                t.slain += r.attacker_losses.total();
                t.lost += r.defender_losses.total();
            }
            Report::Battle(_) => {}
        }
    }
    s.stats.totals = t;
}
/// Whether an achievement is earned now.
fn earned(s: &State, id: Achievement, now: &StatPoint) -> bool {
    use Achievement::*;
    let t = &s.stats.totals;
    let mine = || s.villages_of(PLAYER).iter().map(|v| &s[*v]);
    let built = |b: Building, level: i32| mine().any(|v| v.buildings[b] >= level);
    match id {
        BreakGround => mine().any(|v| v.fields.0.iter().any(|l| *l >= 5)),
        Builder => built(Building::Hall, 10),
        GreatHall => built(Building::Hall, 20),
        StoneWall => built(Building::Wall, 15),
        Warband => now.army >= 500.0,
        Host => now.army >= 5000.0,
        FirstBlood => t.attacks_won >= 1.0,
        Raider => t.loot >= 10_000.0,
        Plunderer => t.loot >= 100_000.0,
        Slayer => t.slain >= 5000.0,
        HoldTheLine => t.defended >= 1.0,
        Bulwark => t.defended >= 10.0,
        Eyes => t.scouted >= 10.0,
        Hunter => t.lairs_cleared >= 5.0,
        NewBanner => t.captured >= 1.0,
        FiveBanners => now.villages >= 5,
        Smith => t.researched >= 1.0,
        MasterSmith => s.research.get(&PLAYER).is_some_and(|r| r.levels.values().any(|l| *l >= 3)),
        Pact => s.pacts.iter().any(|p| p.a == PLAYER || p.b == PLAYER),
        Relic => relics_of(s, PLAYER).next().is_some(),
        Hero => s.warlord.level >= 10,
        Winter => s.time > 120.0 && now.villages > 0,
    }
}
/// Every whole game hour: count the hour's battles, take a history point every few hours, award new achievements.
pub fn update_chronicle(s: &mut State, hour: f64, events: &mut Events) {
    count_reports(s, hour);
    let now = stat_point(s);
    for id in Achievement::ALL.iter().copied() {
        if s.stats.achievements.contains_key(&id) || !earned(s, id, &now) {
            continue;
        }
        s.stats.achievements.insert(id, hour);
        let (name, description) = ACHIEVEMENT_TEXTS[id.i()];
        events.push(GameEvent::new(hour, EventKind::Achievement, format!("Achievement: {name}. {description}")));
    }
    let history = &mut s.stats.history;
    if hour % STAT_EVERY == 0.0 || history.is_empty() {
        history.retain(|p| p.at != now.at);
        history.push(now);
        keep_last(history, MAX_HISTORY);
    }
}
