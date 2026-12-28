//! The player's Hero: stats, talents, wounds, and what they add to a battle.
use crate::battle::Leader;
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::world::*;

pub fn new_warlord(rng: &mut Rng, home_id: Vid, culture: Culture) -> Warlord {
    let name = (*rng.pick(CULTURES[culture.i()].people)).to_string();
    Warlord { name, level: 1, xp: 0.0, points: START_POINTS, stats: Table::default(), health: 100.0, home_id, away: false, talents: vec![] }
}
pub fn xp_to_next(level: i32) -> f64 {
    round(40.0 * pow(level as f64, 1.5))
}
impl Warlord {
    pub fn has(&self, t: Talent) -> bool {
        self.talents.contains(&t)
    }
    pub fn heal_per_hour(&self) -> f64 {
        HEAL_PER_HOUR * if self.has(Talent::Ironhide) { 2.0 } else { 1.0 }
    }
    /// Talent picks earned and not yet made.
    pub fn talents_pending(&self) -> i32 {
        TALENT_LEVELS.iter().filter(|l| self.level >= **l).count() as i32 - self.talents.len() as i32
    }
}
/// The Hero is at home in this village (not marching).
pub fn warlord_at(s: &State, village: Vid) -> bool {
    !s.warlord.away && s.warlord.home_id == village
}
/// Can the Hero lead an army out of this village now?
pub fn can_lead(s: &State, village: Vid) -> Check {
    let w = &s.warlord;
    if w.away {
        return Err(format!("{} is away with an army", w.name).into());
    }
    if w.home_id != village {
        return Err(format!("{} is in {}", w.name, s.villages.get(w.home_id).map_or("another village", |v| &v.name)).into());
    }
    if w.health < MIN_HEALTH_TO_LEAD {
        return Err(format!("{} is too badly hurt to lead (health {}, needs {MIN_HEALTH_TO_LEAD})", w.name, w.health).into());
    }
    Ok(())
}
/// What the Hero adds to an army they lead.
pub fn leader_bonus(w: &Warlord, target: &Village) -> Leader {
    let beasts = if target.oasis.is_some() && w.has(Talent::Beastmaster) { 0.4 } else { 0.0 };
    let trick = w.has(Talent::Trickster);
    Leader {
        att: 1.0 + w.stats[Stat::Might] / 100.0 + beasts,
        loot: 1.0 + (w.stats[Stat::Cunning] * 3.0) / 100.0,
        opening_def: if w.has(Talent::Ambusher) { 0.85 } else { 1.0 },
        att_loss: if w.has(Talent::Warcaller) { 0.92 } else { 1.0 },
        ranged_def_opening: if trick { 0.7 } else { 1.0 },
        ranged_def: if trick { 0.9 } else { 1.0 },
    }
}
/// Defense multiplier the Hero gives the village they are in.
pub fn guard_bonus(s: &State, v: &Village) -> f64 {
    if v.owner == PLAYER && warlord_at(s, v.id) { 1.0 + s.warlord.stats[Stat::Guard] / 100.0 } else { 1.0 }
}
/// Experience for the enemies slain: a fiftieth of their average fighting value.
pub fn xp_for_kills(losses: &Units) -> f64 {
    round(losses.0.iter().zip(&UNITS).map(|(n, u)| n * ((u.attack + u.def_inf + u.def_cav + u.def_arch) / 4.0)).sum::<f64>() / 50.0)
}
/// Adds experience and handles level-ups. Returns how many levels were gained.
pub fn gain_xp(s: &mut State, amount: f64, events: &mut Events) -> i32 {
    let w = &mut s.warlord;
    w.xp += amount;
    let mut gained = 0;
    while w.xp >= xp_to_next(w.level) {
        w.xp -= xp_to_next(w.level);
        w.level += 1;
        w.points += POINTS_PER_LEVEL;
        gained += 1;
        let talent = if TALENT_LEVELS.contains(&w.level) { " and a new talent" } else { "" };
        events.push(GameEvent::new(s.time, EventKind::Info, format!("{} reached level {}: {POINTS_PER_LEVEL} stat points{talent} to choose.", w.name, w.level)));
    }
    gained
}
/// Wounds from a battle: up to 60 health for losing everything. Returns the wound.
pub fn wound(w: &mut Warlord, loss_share: f64, rng: &mut Rng) -> f64 {
    let raw = round(loss_share * 60.0 + rng.int(0.0, 6.0));
    let hurt = if w.has(Talent::Ironhide) { round(raw / 2.0) } else { raw };
    w.health = (w.health - hurt).max(0.0);
    hurt
}
pub fn heal_warlord(s: &mut State) {
    let w = &mut s.warlord;
    if !w.away {
        w.health = (w.health + w.heal_per_hour()).min(100.0);
    }
}
/// If the Hero's village fell, they flee to the nearest one the player still holds.
pub fn warlord_flees(s: &mut State, lost: Vid, events: &mut Events) {
    if s.warlord.home_id != lost {
        return;
    }
    let Some(refuge) = least_by(s.villages_of(PLAYER).iter().copied(), |v| distance(&s[*v], &s[lost])) else { return };
    s.warlord.home_id = refuge;
    // Out with an army, the Hero only has a new home to return to.
    if s.warlord.away {
        return;
    }
    s.warlord.health = (s.warlord.health - 30.0).max(0.0);
    let text = format!("{} escaped the fall of {} and fled, wounded, to {}.", s.warlord.name, s[lost].name, s[refuge].name);
    events.push(GameEvent::new(s.time, EventKind::Warning, text).of(refuge));
}
pub fn check_spend_point(w: &Warlord) -> Check {
    if w.points > 0 { Ok(()) } else { Err("No stat points left".into()) }
}
pub fn check_learn_talent(w: &Warlord, t: Talent) -> Check {
    if w.talents_pending() <= 0 {
        let next = TALENT_LEVELS.iter().find(|l| **l > w.level).map_or("—".into(), i32::to_string);
        return Err(format!("Next talent at level {next}").into());
    }
    if w.has(t) {
        return Err(format!("{} is already learned", TALENT_NAMES[t.i()]).into());
    }
    Ok(())
}
