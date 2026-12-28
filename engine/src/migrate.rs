//! Opens a save, bringing an older one up to today's rules.
use crate::charter::{tag_for, write_charter};
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use serde_json::{Value, json};
use std::rc::Rc;

/// Soldiers became five times as many (and as cheap), so the armies of an older game grow with them.
const SCALE: f64 = 5.0;

/// Reads a save of any version still known. Nothing when it is too old, or too new.
pub fn open(text: &str) -> Result<Option<State>, serde_json::Error> {
    #[derive(serde::Deserialize)]
    struct Head {
        version: i64,
    }
    let Head { version } = serde_json::from_str(text)?;
    if !(OLDEST_SAVE as i64..=SAVE_VERSION as i64).contains(&version) {
        return Ok(None);
    }
    if version == SAVE_VERSION as i64 {
        let mut s: State = serde_json::from_str(text)?;
        s.wake();
        return Ok(Some(s));
    }
    let mut game: Value = serde_json::from_str(text)?;
    // Version 11 brought alliances, and victories won by a side instead of an owner.
    if version == 10 {
        game["alliances"] = json!({});
        let race = &game["relicRace"]["owner"];
        game["relicRace"] = if race.is_string() { json!({ "side": race, "since": game["time"] }) } else { Value::Null };
    }
    // Version 12 gave alliances a tag, a page, posts and a chronicle.
    if version <= 11 {
        for a in game["alliances"].as_object_mut().into_iter().flat_map(|all| all.values_mut()) {
            let at = a["foundedAt"].clone();
            let joined: serde_json::Map<String, Value> = a["members"].as_array().into_iter().flatten().filter_map(|o| Some((o.as_str()?.into(), at.clone()))).collect();
            a["joined"] = joined.into();
            a["history"] = json!([{ "at": at, "kind": "founded", "who": a["members"][0] }]);
            for (key, empty) in [("tag", json!("")), ("motto", json!("")), ("about", json!("")), ("posts", json!({}))] {
                a[key] = empty;
            }
        }
    }
    let mut s: State = serde_json::from_value(game)?;
    s.version = SAVE_VERSION;
    s.wake();
    if version <= 11 {
        for id in s.alliances.keys().copied().collect::<Vec<_>>() {
            s.alliances[&id].tag = tag_for(&s, &s.alliances[&id].name);
            write_charter(&mut s, id);
        }
    }
    great_armies(&mut s);
    Ok(Some(s))
}

/// Version 13 brought armies of thousands, the guarded middle of the land, support and new starts. An older land keeps
/// its scattered shrines, and their guardians keep the peace.
fn great_armies(s: &mut State) {
    // A Noble was always worth a village: there are no more of them than before.
    let grow = |u: &mut Units| {
        let nobles = u[Unit::Noble];
        *u = u.map(|n| n * SCALE);
        u[Unit::Noble] = nobles;
    };
    for v in s.villages.iter_mut() {
        grow(&mut v.troops);
        if let Some(b) = &mut v.barbarian {
            grow(&mut b.garrison);
        }
        if let Some(o) = &mut v.oasis {
            grow(&mut o.beasts);
        }
        for job in v.training.0.iter_mut().flatten().filter(|j| j.unit_id != Unit::Noble) {
            job.remaining *= SCALE;
            job.count = job.count.map(|n| n * SCALE);
        }
        v.train_progress[Yard::Lodge] *= SCALE;
    }
    s.movements.renew(|mut m| {
        grow(&mut Rc::make_mut(&mut m).troops);
        m
    });
    // Old counts would mislead: what was seen is seen in today's numbers.
    for seen in s.intel.values_mut().filter_map(|i| Rc::make_mut(i).troops.as_mut()) {
        grow(&mut seen.min);
        grow(&mut seen.max);
    }
    for plan in s.tribes.values_mut().filter_map(|t| t.ai.as_mut()) {
        plan.sightings.clear();
        plan.farms.clear();
        plan.loans.clear();
        plan.operation = None;
        plan.turned_down = None;
    }
}
