//! Support: troops stationed in another village, an ally's or one's own. They fight for the village they stand in,
//! but still belong to the one that sent them, which feeds them and may call them back.
use crate::alliance::allied;
use crate::kit::*;
use crate::realm::mounted_speed_bonus;
use crate::state::*;
use crate::world::*;

/// Everyone who defends a village: its own troops and the guests stationed there.
pub fn garrison_of(v: &Village) -> Units {
    v.guests.iter().flat_map(Map::values).fold(v.troops, |sum, g| sum.plus(g))
}
pub fn add_guests(s: &mut State, host: Vid, home: Vid, troops: &Units) {
    let list = s[host].guests.get_or_insert_default().entry(home).or_default();
    *list = list.plus(troops);
    let abroad = s[home].abroad.get_or_insert_default();
    if !abroad.contains(&host) {
        abroad.push(host);
    }
}
/// Takes one village's guests out of another, and returns them.
fn take_guests(s: &mut State, host: Vid, home: Vid) -> Option<Units> {
    let guests = &mut s[host].guests;
    let troops = guests.as_mut()?.shift_remove(&home)?;
    guests.take_if(|g| g.is_empty());
    if s.villages.get(home).is_some() {
        let abroad = &mut s[home].abroad;
        if let Some(list) = abroad {
            list.retain(|id| *id != host);
        }
        abroad.take_if(|a| a.is_empty());
    }
    Some(troops)
}
/// Guests set out for home.
pub fn send_guests_home(s: &mut State, host: Vid, home: Vid) {
    let Some(troops) = take_guests(s, host, home).filter(Units::any) else { return };
    let Some(home_v) = s.villages.get(home) else { return };
    let speed = troops.speed(mounted_speed_bonus(s, home_v.owner));
    let arrive_at = s.time + march_hours(s, distance(&s[host], home_v), speed, 0.0);
    let m = Movement {
        id: s.next('m'),
        kind: March::Return,
        merchants: None,
        plan: None,
        spotted: false,
        warlord: false,
        wave: None,
        home_id: home,
        from_id: host,
        to_id: home,
        troops,
        loot: Res::NONE,
        depart_at: s.time,
        arrive_at,
    };
    s.movements.push(m);
}
/// The dead of a battle, shared out between a village's own troops and its guests by their numbers.
pub fn lose_troops(s: &mut State, id: Vid, losses: &Units) {
    let v = &s[id];
    let homes: Vec<Vid> = v.guests.iter().flat_map(Map::keys).copied().collect();
    let mut groups: Vec<Units> = std::iter::once(v.troops).chain(v.guests.iter().flat_map(Map::values).copied()).collect();
    for (u, lost) in losses.0.iter().enumerate().filter(|(_, n)| **n != 0.0) {
        let mut left = *lost;
        let total: f64 = groups.iter().map(|g| g.0[u]).sum();
        for g in &mut groups {
            let n = g.0[u].min(((lost * g.0[u]) / total).floor());
            g.0[u] -= n;
            left -= n;
        }
        for g in &mut groups {
            let n = left.min(g.0[u]);
            g.0[u] -= n;
            left -= n;
        }
    }
    s[id].troops = groups[0];
    for (home, group) in homes.into_iter().zip(&groups[1..]) {
        if !group.any() {
            take_guests(s, id, home);
        } else if let Some(g) = &mut s[id].guests {
            g.insert(home, *group);
        }
    }
}
/// A village changes hands: its guests go home, and its own troops abroad answer to `heir` or scatter.
pub fn part_guests(s: &mut State, id: Vid, heir: Option<Vid>) {
    let homes: Vec<Vid> = s[id].guests.iter().flat_map(Map::keys).copied().collect();
    for home in homes {
        send_guests_home(s, id, home);
    }
    for host in s[id].abroad.clone().unwrap_or_default() {
        let Some((troops, heir)) = take_guests(s, host, id).zip(heir) else { continue };
        if host == heir {
            s[heir].troops = s[heir].troops.plus(&troops);
        } else {
            add_guests(s, host, heir, &troops);
        }
    }
}
/// May troops of `a` stand guard in a village of `b`?
pub fn may_station(s: &State, a: Owner, b: Owner) -> bool {
    a == b || allied(s, a, b)
}
/// Guests leave villages whose owner is no longer an ally.
pub fn dismiss_strangers(s: &mut State) {
    for id in s.villages.settled().to_vec() {
        let strangers: Vec<Vid> = s[id].guests.iter().flat_map(Map::keys).copied().filter(|home| !may_station(s, s[*home].owner, s[id].owner)).collect();
        for home in strangers {
            send_guests_home(s, id, home);
        }
    }
}
