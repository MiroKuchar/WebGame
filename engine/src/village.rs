//! A village's economy: what its land yields, what its people and troops eat, what its stores hold, and its builders.
use crate::army::troop_upkeep;
use crate::data::*;
use crate::kit::*;
use crate::lookup::Land;
use crate::realm::{build_time_factor, building_cost_factor, relic_production};
use crate::state::*;
use crate::world::*;
use std::sync::LazyLock;

static STORAGE: LazyLock<[f64; 64]> = LazyLock::new(|| std::array::from_fn(|l| round(600.0 * pow(1.3, l as f64) / 10.0) * 10.0));
pub fn storage_capacity(level: i32) -> f64 {
    STORAGE[level.clamp(0, 63) as usize]
}
pub fn cellar_capacity(level: i32) -> f64 {
    if level <= 0 { 0.0 } else { round(150.0 * pow(1.35, level as f64 - 1.0) / 10.0) * 10.0 }
}
static HALL_SPEED: LazyLock<[f64; 64]> = LazyLock::new(|| std::array::from_fn(|l| pow(0.95, l as f64)));
pub fn hall_speed_factor(level: i32) -> f64 {
    HALL_SPEED[level.clamp(0, 63) as usize]
}

pub fn gross_production(v: &Village) -> Res {
    // Oases are wild land: nothing is farmed there.
    if v.oasis.is_some() {
        return Res::NONE;
    }
    Res(std::array::from_fn(|k| FIELD_OUTPUT[k][v.fields.0[k].clamp(0, MAX_FIELD_LEVEL) as usize]))
}

/// People added by one more level.
pub fn pop_per_level(t: Target) -> f64 {
    match t {
        Target::Field { .. } => FIELD_POP_PER_LEVEL,
        Target::Building { id } => BUILDINGS[id.i()].pop,
    }
}
/// People from built levels, and from levels already paid for in the queue.
pub fn population(v: &Village) -> f64 {
    let fields: i32 = v.fields.0.iter().sum();
    let buildings: f64 = v.buildings.0.iter().zip(&BUILDINGS).map(|(l, b)| *l as f64 * b.pop).sum();
    fields as f64 * FIELD_POP_PER_LEVEL + buildings + v.queue.iter().map(|q| pop_per_level(q.target)).sum::<f64>()
}
/// Grain eaten per game hour by people and by every troop the village owns. Barbarians eat nothing.
pub fn grain_upkeep(s: &State, v: &Village) -> f64 {
    if v.owner == BARBARIAN { 0.0 } else { population(v) + troop_upkeep(s, v) }
}

/// What a village makes per game hour after upkeep, in today's season.
pub fn net_now(s: &State, v: &Village) -> Res {
    net_production(s, v, Some(s.time))
}
/// The same, in the season of the moment `at`, or in an average season.
pub fn net_production(s: &State, v: &Village, at: Option<f64>) -> Res {
    let difficulty = if v.owner.is_clan() { s.difficulty().production } else { 1.0 };
    let bonus = difficulty * relic_production(s, v.owner);
    let oases = crate::oasis::oasis_bonus(s, v.id);
    let season = at.map(season_production);
    let f = s.speed.produce();
    let gross = gross_production(v);
    let mut out = Res(std::array::from_fn(|k| round(gross.0[k] * bonus * (1.0 + oases.0[k]) * season.map_or(1.0, |s| s.0[k])) * f));
    out[Resource::Grain] -= grain_upkeep(s, v) * f;
    out
}
/// Grain left over each game hour in an average season, at 1× resources: how many more can be fed.
pub fn spare_grain(s: &State, v: &Village) -> f64 {
    net_production(s, v, None)[Resource::Grain] / s.speed.produce()
}

pub fn storage_caps(v: &Village) -> Res {
    let wh = storage_capacity(v.buildings[Building::Warehouse]);
    Res([wh, wh, wh, storage_capacity(v.buildings[Building::Granary])])
}
/// Puts goods into a village's stores, up to what they hold, and says what went in. Stock already above that
/// (Catapults may have wrecked the Warehouse) is left alone.
pub fn store(v: &mut Village, goods: &Res) -> Res {
    let caps = storage_caps(v);
    let mut added = Res::NONE;
    for k in 0..4 {
        let have = &mut v.resources.0[k];
        if *have >= caps.0[k] {
            continue;
        }
        // Whole goods only: the last one may be cut to fit.
        added.0[k] = (caps.0[k] - *have).ceil().min(goods.0[k]);
        *have = caps.0[k].min(*have + added.0[k]);
    }
    added
}

// ---------- building ----------

/// Builders working at the same time.
pub fn builders(hall: i32) -> usize {
    if hall >= 10 { 3 } else { 2 }
}
/// Is this item being built now? Builders take items in order, skipping one whose earlier level is still in the queue.
pub fn is_building(v: &Village, index: usize) -> bool {
    let mut busy = 0;
    for (i, q) in v.queue.iter().enumerate() {
        if busy >= builders(v.buildings[Building::Hall]) {
            break;
        }
        if v.queue[..i].iter().any(|p| p.target == q.target) {
            continue;
        }
        if i == index {
            return true;
        }
        busy += 1;
    }
    false
}
pub fn target_name(t: Target) -> &'static str {
    match t {
        Target::Field { kind } => FIELD_NAMES[kind.i()],
        Target::Building { id } => BUILDINGS[id.i()].name,
    }
}
pub fn current_level(v: &Village, t: Target) -> i32 {
    match t {
        Target::Field { kind } => v.fields[kind],
        Target::Building { id } => v.buildings[id],
    }
}
/// The level it will have once everything queued for it is done.
pub fn pending_level(v: &Village, t: Target) -> i32 {
    current_level(v, t) + v.queue.iter().filter(|q| q.target == t).count() as i32
}
pub fn max_level(t: Target) -> i32 {
    match t {
        Target::Field { .. } => MAX_FIELD_LEVEL,
        Target::Building { id } => BUILDINGS[id.i()].max_level,
    }
}

/// How cost and work grow with each level, for the fields (last) and every building.
struct Curve {
    cost: [f64; 24],
    hours: [f64; 24],
}
static CURVES: LazyLock<Vec<Curve>> = LazyLock::new(|| {
    let grown = |by: f64| std::array::from_fn(|l| pow(by, l as f64 - 1.0));
    let mut all: Vec<Curve> = BUILDINGS.iter().map(|b| Curve { cost: grown(b.cost_growth), hours: grown(b.hour_growth) }).collect();
    all.push(Curve { cost: grown(FIELD_COST_GROWTH), hours: grown(FIELD_HOUR_GROWTH) });
    all
});
fn curve(t: Target) -> &'static Curve {
    match t {
        Target::Field { .. } => &CURVES[BUILDINGS.len()],
        Target::Building { id } => &CURVES[id.i()],
    }
}
pub fn level_cost(t: Target, to_level: i32, factor: f64) -> Res {
    let base = match t {
        Target::Field { kind } => FIELD_BASE_COST[kind.i()],
        Target::Building { id } => BUILDINGS[id.i()].base_cost,
    };
    let mult = curve(t).cost[to_level as usize] * factor;
    base.map(|x| (round(x * mult / 5.0) * 5.0).max(5.0))
}
/// Early levels are quick: the first takes a twelfth of the curve, rising evenly to all of it.
static EARLY_RAMP: LazyLock<[f64; 24]> = LazyLock::new(|| {
    std::array::from_fn(|l| {
        if l as i32 >= EARLY_LEVELS {
            return 1.0;
        }
        (FIRST_LEVEL_SHARE * pow(1.0 / FIRST_LEVEL_SHARE, (l as f64 - 1.0) / (EARLY_LEVELS - 1) as f64)).min(1.0)
    })
});
/// Game hours a level takes at 1× building, before culture bonuses.
pub fn level_hours(t: Target, to_level: i32, hall: i32, factor: f64) -> f64 {
    let base = match t {
        Target::Field { .. } => FIELD_BASE_HOURS,
        Target::Building { id } => BUILDINGS[id.i()].base_hours,
    };
    base * curve(t).hours[to_level as usize] * EARLY_RAMP[to_level as usize] * hall_speed_factor(hall) * factor
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Upgrade {
    pub to_level: i32,
    pub cost: Res,
    pub hours: f64,
    #[serde(flatten, serialize_with = "crate::world::said")]
    pub check: Check,
}
/// What an upgrade takes, and whether it may start. `spare` is the village's spare grain, when just worked out.
pub fn check_upgrade(s: &State, v: &Village, t: Target, spare: Option<f64>) -> Upgrade {
    let to_level = pending_level(v, t) + 1;
    let past_end = to_level > max_level(t);
    let factor = if let Target::Building { id } = t { building_cost_factor(s, v.owner, id) } else { 1.0 };
    let cost = level_cost(t, to_level, factor);
    let hours = level_hours(t, to_level, v.buildings[Building::Hall], build_time_factor(s, v.owner) / s.speed.build());
    let check = || -> Check {
        if past_end {
            return Err("Maximum level reached".into());
        }
        if let Target::Building { id } = t {
            for (b, level) in BUILDINGS[id.i()].requires {
                if v.buildings[*b] < *level {
                    return Err(format!("Requires {} level {level}", BUILDINGS[b.i()].name).into());
                }
            }
        }
        if v.queue.len() >= MAX_QUEUE {
            return Err("Build queue is full".into());
        }
        let caps = storage_caps(v);
        if let Some(k) = (0..4).find(|k| cost.0[*k] > caps.0[*k]) {
            return Err(if k == 3 { "Needs a bigger Granary" } else { "Needs a bigger Warehouse" }.into());
        }
        if !v.resources.covers(&cost) {
            return Err("Not enough resources".into());
        }
        let farm = t == Target::Field { kind: Resource::Grain };
        if !farm && spare.unwrap_or_else(|| spare_grain(s, v)) - pop_per_level(t) < 0.0 {
            return Err("Not enough grain to feed more people. Upgrade the Farm first".into());
        }
        Ok(())
    };
    Upgrade { to_level, cost, hours, check: check() }
}

/// Pays for an upgrade and queues it.
pub fn enqueue_upgrade(s: &mut State, id: Vid, t: Target) -> Check {
    let up = check_upgrade(s, &s[id], t, None);
    up.check?;
    let time = s.time;
    let v = &mut s[id];
    v.resources = v.resources.minus(&up.cost);
    v.queue.push(QueueItem { target: t, to_level: up.to_level, total_hours: up.hours, finish_at: None, paid: up.cost });
    start_building(v, time);
    s.villages.build_changed(id);
    Ok(())
}
/// Builders take up waiting items as they come free: those now being built get their finishing hour.
pub fn start_building(v: &mut Village, time: f64) {
    for i in 0..v.queue.len() {
        if v.queue[i].finish_at.is_none() && is_building(v, i) {
            v.queue[i].finish_at = Some(time + v.queue[i].total_hours);
        }
    }
}
/// Cancels an item and any later ones for the same target. Work not started is refunded in full, the rest at 75%.
pub fn cancel_queue_item(v: &mut Village, index: usize, time: f64) {
    let target = v.queue[index].target;
    let queue = std::mem::take(&mut v.queue);
    for (i, q) in queue.into_iter().enumerate() {
        if i == index || (i > index && q.target == target) {
            let rate = if q.finish_at.is_some() { 0.75 } else { 1.0 };
            store(v, &q.paid.map(|x| (x * rate).floor()));
        } else {
            v.queue.push(q);
        }
    }
    start_building(v, time);
}
/// Completes every build finished by `time`, and sets builders on what waits.
pub fn complete_construction(land: &mut Land, id: Vid, time: f64, events: &mut Events) {
    let v = &mut land[id];
    let (done, left): (Vec<_>, Vec<_>) = std::mem::take(&mut v.queue).into_iter().partition(|q| q.finish_at.is_some_and(|at| at <= time + 1e-9));
    v.queue = left;
    if done.is_empty() {
        return;
    }
    for item in done {
        match item.target {
            Target::Field { kind } => v.fields[kind] = item.to_level,
            Target::Building { id } => v.buildings[id] = item.to_level,
        }
        if v.owner == PLAYER {
            let text = format!("{} reached level {}.", target_name(item.target), item.to_level);
            events.push(GameEvent::new(item.finish_at.unwrap_or(time), EventKind::Construction, text).of(id));
        }
    }
    start_building(v, time);
    land.build_changed(id);
}
