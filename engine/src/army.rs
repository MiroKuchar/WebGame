//! Troops: what they eat, carry and cost, how they are trained, and how many Nobles a tribe may have.
use crate::data::*;
use crate::kit::*;
use crate::realm::training_speed;
use crate::state::*;
use crate::village::store;
use crate::world::*;
use std::sync::LazyLock;

/// Units people train to fight with (no Scouts, no Nobles, nothing wild).
pub fn is_soldier(u: Unit) -> bool {
    !UNITS[u.i()].wild && u != Unit::Scout && u != Unit::Noble
}
pub fn unit_label(u: Unit, n: f64) -> String {
    format!("{n} {}", if n == 1.0 { UNITS[u.i()].name } else { UNITS[u.i()].plural })
}

macro_rules! weigh {
    ($self:ident, $def:ident => $weight:expr) => {
        $self.0.iter().zip(&UNITS).filter(|(n, _)| **n != 0.0).map(|(n, $def)| n * $weight).sum()
    };
}
impl Units {
    pub fn of(list: &[(Unit, f64)]) -> Units {
        let mut out = Units::NONE;
        for (u, n) in list {
            out[*u] = *n;
        }
        out
    }
    #[inline]
    pub fn total(&self) -> f64 {
        self.sum()
    }
    pub fn any(&self) -> bool {
        self.total() > 0.0
    }
    /// What is left after losses.
    pub fn less(&self, lost: &Units) -> Units {
        Units(std::array::from_fn(|i| (self.0[i] - lost.0[i]).max(0.0)))
    }
    /// All but one kind.
    pub fn without(mut self, u: Unit) -> Units {
        self[u] = 0.0;
        self
    }
    pub fn upkeep(&self) -> f64 {
        weigh!(self, d => d.upkeep)
    }
    pub fn carry(&self) -> f64 {
        weigh!(self, d => d.carry)
    }
    pub fn attack(&self) -> f64 {
        weigh!(self, d => d.attack)
    }
    /// Tiles per game hour of the slowest; never, for an empty group.
    pub fn speed(&self, mounted_bonus: f64) -> f64 {
        earliest(self.0.iter().zip(&UNITS).filter(|(n, _)| **n > 0.0).map(|(_, d)| d.speed + if d.mounted { mounted_bonus } else { 0.0 }))
    }
    pub fn iter(&self) -> impl Iterator<Item = (Unit, f64)> + '_ {
        Unit::ALL.iter().copied().zip(self.0)
    }
    pub fn describe(&self) -> String {
        let parts: Vec<String> = self.iter().filter(|(_, n)| *n > 0.0).map(|(u, n)| unit_label(u, n)).collect();
        if parts.is_empty() { "no troops".into() } else { parts.join(", ") }
    }
}

/// Troops of a village stationed elsewhere, by where they stand.
pub fn stationed_abroad<'a>(s: &'a State, home: &'a Village) -> impl Iterator<Item = (Vid, &'a Units)> {
    home.abroad.iter().flatten().filter_map(|host| Some((*host, s.villages.get(*host)?.guests.as_ref()?.get(&home.id)?)))
}
/// All troops a village owns: at home, on the march and stationed elsewhere.
pub fn owned_troops(s: &State, v: &Village) -> Units {
    let marching = s.movements.from(v.id).fold(v.troops, |sum, m| sum.plus(&m.troops));
    stationed_abroad(s, v).fold(marching, |sum, (_, t)| sum.plus(t))
}
/// Grain all of a village's troops eat per game hour.
pub fn troop_upkeep(s: &State, v: &Village) -> f64 {
    let mut sum = v.troops.upkeep();
    for m in s.movements.from(v.id) {
        sum += m.troops.upkeep();
    }
    for (_, t) in stationed_abroad(s, v) {
        sum += t.upkeep();
    }
    sum
}

// ---------- expansion slots ----------

pub fn expansion_slots(lodge: i32) -> f64 {
    [1, 5, 10, 15, 20].iter().filter(|l| lodge >= **l).count() as f64
}
/// Villages a tribe may hold beyond its first, from all its Academies.
pub fn total_expansion_slots(s: &State, owner: Owner) -> f64 {
    s.villages_of(owner).iter().map(|v| expansion_slots(s[*v].buildings[Building::Lodge])).sum()
}
/// Slots taken: extra villages already held, and every Noble alive or in training.
pub fn used_expansion_slots(s: &State, owner: Owner) -> f64 {
    let mine = s.villages_of(owner);
    let mut nobles = 0.0;
    for id in mine {
        let v = &s[*id];
        nobles += v.troops[Unit::Noble] + v.training[Yard::Lodge].iter().filter(|t| t.unit_id == Unit::Noble).map(|t| t.remaining).sum::<f64>();
        nobles += s.movements.from(*id).map(|m| m.troops[Unit::Noble]).sum::<f64>();
    }
    mine.len().saturating_sub(1) as f64 + nobles
}
pub fn free_expansion_slots(s: &State, owner: Owner) -> f64 {
    (total_expansion_slots(s, owner) - used_expansion_slots(s, owner)).max(0.0)
}

// ---------- training ----------

pub fn yard_building(y: Yard) -> Building {
    match y {
        Yard::Barracks => Building::Barracks,
        Yard::Stable => Building::Stable,
        Yard::Workshop => Building::Workshop,
        Yard::Lodge => Building::Lodge,
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrainCheck {
    pub cost: Res,
    pub max_affordable: f64,
    #[serde(flatten, serialize_with = "crate::world::said")]
    pub check: Check,
}
pub fn check_train(s: &State, v: &Village, unit: Unit, count: f64) -> TrainCheck {
    let def = &UNITS[unit.i()];
    let cost = def.cost.map(|c| c * count);
    let max_affordable = earliest((0..4).map(|k| (v.resources.0[k] / def.cost.0[k]).floor()));
    let yard = yard_building(def.yard);
    let check = || -> Check {
        if def.wild {
            return Err("Beasts cannot be trained".into());
        }
        if v.buildings[yard] < def.yard_level {
            return Err(format!("Requires {} level {}", BUILDINGS[yard.i()].name, def.yard_level).into());
        }
        if count.fract() != 0.0 || count < 1.0 {
            return Err("Choose how many to train".into());
        }
        if v.training[def.yard].len() >= MAX_TRAIN_QUEUE {
            return Err("Training queue is full".into());
        }
        if unit == Unit::Noble && count > free_expansion_slots(s, v.owner) {
            return Err("No free expansion slot. Upgrade an Academy (levels 1, 5, 10, 15, 20)".into());
        }
        if !v.resources.covers(&cost) {
            return Err("Not enough resources".into());
        }
        Ok(())
    };
    TrainCheck { cost, max_affordable, check: check() }
}
pub fn enqueue_training(s: &mut State, id: Vid, unit: Unit, count: f64) -> Check {
    let c = check_train(s, &s[id], unit, count);
    c.check?;
    let v = &mut s[id];
    v.resources = v.resources.minus(&c.cost);
    let queue = &mut v.training[UNITS[unit.i()].yard];
    match queue.last_mut() {
        Some(last) if last.unit_id == unit => {
            last.remaining += count;
            last.count = Some(last.count.unwrap_or(last.remaining - count) + count);
        }
        _ => queue.push(TrainItem { unit_id: unit, remaining: count, count: Some(count) }),
    }
    Ok(())
}
/// Cancels a batch, refunding the units not yet trained (as far as the stores hold them).
pub fn cancel_training(v: &mut Village, yard: Yard, index: usize) {
    let item = v.training[yard].remove(index);
    store(v, &UNITS[item.unit_id.i()].cost.map(|c| c * item.remaining));
    if index == 0 {
        v.train_progress[yard] = 0.0;
    }
}

static POINTS: LazyLock<[f64; 64]> = LazyLock::new(|| std::array::from_fn(|l| if l == 0 { 0.0 } else { round(100.0 * pow(1.12, l as f64 - 1.0)) }));
pub fn training_points_per_hour(level: i32) -> f64 {
    POINTS[level.clamp(0, 63) as usize]
}
/// Training points a building makes per game hour, all bonuses included.
pub fn training_rate(s: &State, v: &Village, yard: Yard) -> f64 {
    training_points_per_hour(v.buildings[yard_building(yard)]) * training_speed(s, v.owner) * s.speed.train()
}
/// Game hours until the whole queue of a building is trained, counted from the village's last settling.
pub fn training_hours_left(s: &State, v: &Village, yard: Yard) -> f64 {
    let rate = training_rate(s, v, yard);
    if rate <= 0.0 {
        return f64::INFINITY;
    }
    let needed: f64 = v.training[yard].iter().map(|t| t.remaining * UNITS[t.unit_id.i()].train_points).sum();
    (needed - v.train_progress[yard]).max(0.0) / rate
}
/// Game hours until the next unit of a building's queue is done.
pub fn next_unit_hours(s: &State, v: &Village, yard: Yard) -> f64 {
    let rate = training_rate(s, v, yard);
    match v.training[yard].first() {
        Some(head) if rate > 0.0 => (UNITS[head.unit_id.i()].train_points - v.train_progress[yard]).max(0.0) / rate,
        _ => f64::INFINITY,
    }
}

/// Trains for `hours`: points build up continuously and units step out as they are paid for. Returns the grain
/// (at 1× resources) the new soldiers ate, each from the moment it stepped out.
pub fn train_for(s: &mut State, id: Vid, hours: f64, events: &mut Events) -> f64 {
    let mut eaten = 0.0;
    for yard in Yard::ALL.iter().copied() {
        if s[id].training[yard].is_empty() {
            s[id].train_progress[yard] = 0.0;
            continue;
        }
        let rate = training_rate(s, &s[id], yard);
        let v = &mut s[id];
        let mut points = v.train_progress[yard] + rate * hours;
        while let Some(head) = v.training[yard].first_mut() {
            let UnitDef { train_points, upkeep, .. } = UNITS[head.unit_id.i()];
            if points < train_points - 1e-9 {
                break;
            }
            let n = head.remaining.min(((points + 1e-9) / train_points).floor());
            // The i-th of them stepped out (points − i·train_points) / rate hours before the end.
            if rate > 0.0 {
                eaten += (upkeep * (n * points - (train_points * n * (n + 1.0)) / 2.0)) / rate;
            }
            points -= n * train_points;
            head.remaining -= n;
            v.troops[head.unit_id] += n;
            if head.remaining == 0.0 {
                let done = v.training[yard].remove(0);
                if v.owner == PLAYER {
                    // Stamped with the hour the last unit stepped out.
                    let at = v.settled_at + hours - if rate > 0.0 { points / rate } else { 0.0 };
                    let text = format!("{} trained in {}.", unit_label(done.unit_id, done.count.unwrap_or(1.0)), v.name);
                    events.push(GameEvent::new(at, EventKind::Training, text).of(id));
                }
            }
        }
        v.train_progress[yard] = if v.training[yard].is_empty() { 0.0 } else { points.max(0.0) };
    }
    eaten
}
