//! Smithy research belongs to the whole tribe: each level makes one kind of soldier stronger wherever it fights.
//! One research at a time; the biggest Smithy sets the limit.
use crate::army::is_soldier;
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::village::{storage_caps, store};
use crate::world::*;

pub fn research_level(s: &State, owner: Owner, unit: Unit) -> i32 {
    s.research.get(&owner).and_then(|r| r.levels.get(&unit).copied()).unwrap_or(0)
}
/// The tribe's biggest Smithy.
pub fn smithy_level(s: &State, owner: Owner) -> i32 {
    s.villages_of(owner).iter().map(|v| s[*v].buildings[Building::Smithy]).max().unwrap_or(0).max(0)
}
/// The highest research level a Smithy allows.
pub fn research_cap(smithy: i32) -> i32 {
    RESEARCH_SMITHY.iter().filter(|need| smithy >= **need).count() as i32
}
pub fn research_cost(unit: Unit, to_level: i32) -> Res {
    UNITS[unit.i()].cost.map(|x| round(x * [12.0, 30.0, 60.0][to_level as usize - 1] / 10.0) * 10.0)
}
/// Game hours at 1× building. A bigger Smithy works faster.
pub fn research_hours(to_level: i32, smithy: i32) -> f64 {
    ([3.0, 6.0, 10.0][to_level as usize - 1] * pow(0.96, (smithy - 1).max(0) as f64)).max(2.0)
}
/// Attack and defense multiplier of a level.
pub fn research_factor(level: i32) -> f64 {
    1.0 + RESEARCH_STEP * level as f64
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResearchCheck {
    pub cost: Res,
    pub to_level: i32,
    pub hours: f64,
    #[serde(flatten, serialize_with = "crate::world::said")]
    pub check: Check,
}
pub fn check_research(s: &State, village: Vid, unit: Unit) -> ResearchCheck {
    let v = s.villages.get(village);
    let owner = v.map_or(PLAYER, |v| v.owner);
    let to_level = research_level(s, owner, unit) + 1;
    let smithy = smithy_level(s, owner);
    let capped = to_level.min(RESEARCH_MAX);
    let cost = research_cost(unit, capped);
    let hours = research_hours(capped, smithy) / s.speed.build();
    let check = || -> Check {
        let Some(v) = v.filter(|v| v.owner != BARBARIAN) else { return Err("Unknown village".into()) };
        let name = BUILDINGS[Building::Smithy.i()].name;
        if !is_soldier(unit) {
            return Err(format!("{} cannot be researched", UNITS[unit.i()].plural).into());
        }
        if to_level > RESEARCH_MAX {
            return Err("Fully researched".into());
        }
        if smithy == 0 {
            return Err(format!("Build a {name} first").into());
        }
        if to_level > research_cap(smithy) {
            return Err(format!("Needs a {name} of level {}", RESEARCH_SMITHY[to_level as usize - 1]).into());
        }
        if s.research.get(&owner).is_some_and(|r| r.job.is_some()) {
            return Err("The smiths are busy with another research".into());
        }
        let caps = storage_caps(v);
        if let Some(k) = (0..4).find(|k| cost.0[*k] > caps.0[*k]) {
            return Err(format!("Costs more than {} can store. Build a bigger {}", v.name, if k == 3 { "Granary" } else { "Warehouse" }).into());
        }
        if !v.resources.covers(&cost) {
            return Err("Not enough resources".into());
        }
        Ok(())
    };
    ResearchCheck { cost, to_level, hours, check: check() }
}
/// Pays for and starts a research.
pub fn start_research(s: &mut State, village: Vid, unit: Unit) -> Check {
    let c = check_research(s, village, unit);
    c.check?;
    let finish_at = s.time + c.hours;
    let v = &mut s[village];
    v.resources = v.resources.minus(&c.cost);
    let owner = v.owner;
    s.research.entry(owner).or_default().job = Some(ResearchJob { unit, to_level: c.to_level, finish_at, total_hours: c.hours, village_id: village, cost: c.cost });
    Ok(())
}
/// Cancels the research under way and refunds it in full (as far as the stores hold it).
pub fn cancel_research(s: &mut State, owner: Owner) -> bool {
    let Some(job) = s.research.get_mut(&owner).and_then(|r| r.job.take()) else { return false };
    if s.villages.get(job.village_id).is_some_and(|v| v.owner == owner) {
        store(&mut s[job.village_id], &job.cost);
    }
    true
}
pub fn next_research_at(s: &State) -> f64 {
    earliest(s.research.values().filter_map(|r| r.job.as_ref()).map(|j| j.finish_at))
}
/// Completes every research finished by now.
pub fn complete_research(s: &mut State, events: &mut Events) {
    let time = s.time;
    for (owner, r) in &mut s.research {
        let Some(job) = r.job.take_if(|j| j.finish_at <= time + 1e-9) else { continue };
        r.levels.insert(job.unit, job.to_level);
        if *owner == PLAYER {
            s.stats.totals.researched += 1.0;
            let more = round((research_factor(job.to_level) - 1.0) * 100.0);
            let text = format!("The smiths finished their work: {} are now at research level {} (+{more}% attack and defense).", UNITS[job.unit.i()].plural, job.to_level);
            events.push(GameEvent::new(time, EventKind::Research, text));
        }
    }
}
/// Attack and defense multiplier per unit from an owner's research.
pub fn research_mods(s: &State, owner: Owner) -> Units {
    let mut out = Units([1.0; _]);
    for (unit, level) in s.research.get(&owner).into_iter().flat_map(|r| &r.levels) {
        if *level > 0 {
            out[*unit] = research_factor(*level);
        }
    }
    out
}
