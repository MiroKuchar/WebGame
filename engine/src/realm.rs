//! What a tribe is: its culture, its relics, and the two ways to win the land.
use crate::alliance::{members_of, on_side, side_of, side_standings, villages_to_rule};
use crate::battle::Effects;
use crate::data::*;
use crate::diplomacy::owner_name;
use crate::kit::*;
use crate::research::research_mods;
use crate::state::*;

/// The culture of an owner. Barbarians have none.
pub fn culture_of(s: &State, owner: Owner) -> Option<&'static CultureDef> {
    match owner {
        PLAYER => Some(&CULTURES[s.culture.i()]),
        BARBARIAN => None,
        clan => s.tribes.get(&clan).map(|t| &CULTURES[t.culture.i()]),
    }
}
pub fn building_cost_factor(s: &State, owner: Owner, b: Building) -> f64 {
    if b == Building::Wall { culture_of(s, owner).map_or(1.0, |c| c.wall_cost) } else { 1.0 }
}
pub fn build_time_factor(s: &State, owner: Owner) -> f64 {
    culture_of(s, owner).map_or(1.0, |c| c.build_time)
}
/// Extra tiles per game hour for mounted units.
pub fn mounted_speed_bonus(s: &State, owner: Owner) -> f64 {
    culture_of(s, owner).map_or(0.0, |c| c.mounted_speed)
}
pub fn scout_power(s: &State, owner: Owner) -> f64 {
    culture_of(s, owner).map_or(1.0, |c| c.scout_power)
}

// ---------- relics ----------

pub fn relics_of(s: &State, owner: Owner) -> impl Iterator<Item = Relic> {
    s.villages.shrines().filter(move |v| v.owner == owner).filter_map(|v| v.relic)
}
pub fn holds_relic(s: &State, owner: Owner, relic: Relic) -> bool {
    owner != BARBARIAN && relics_of(s, owner).any(|r| r == relic)
}
pub fn relic_production(s: &State, owner: Owner) -> f64 {
    if holds_relic(s, owner, Relic::Crown) { 1.1 } else { 1.0 }
}
pub fn training_speed(s: &State, owner: Owner) -> f64 {
    if holds_relic(s, owner, Relic::Loom) { 1.2 } else { 1.0 }
}
/// Multiplies the loyalty Nobles take away.
pub fn noble_power(s: &State, owner: Owner) -> f64 {
    culture_of(s, owner).map_or(1.0, |c| c.noble_power) * if holds_relic(s, owner, Relic::Antlers) { 1.3 } else { 1.0 }
}

// ---------- battle ----------

/// What cultures, relics and research add to a battle between an attacker and a village.
#[derive(Clone, Copy, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RealmMods {
    pub att: f64,
    pub def: f64,
    #[serde(with = "crate::battle::by_class")]
    pub att_class: [f64; 6],
    pub att_mounted: f64,
    #[serde(with = "crate::battle::by_class")]
    pub def_class: [f64; 6],
    pub wall_factor: f64,
    #[serde(rename = "envoy")]
    pub noble: f64,
    pub carry: f64,
    pub att_unit: Units,
    pub def_unit: Units,
}
/// What the two sides' cultures alone add.
pub fn culture_mods(a: Option<&CultureDef>, d: Option<&CultureDef>) -> RealmMods {
    RealmMods {
        att: 1.0,
        def: 1.0,
        att_class: a.map_or([1.0; 6], |c| c.class_attack),
        att_mounted: a.map_or(1.0, |c| c.mounted_attack),
        def_class: d.map_or([1.0; 6], |c| c.class_defense),
        wall_factor: d.map_or(1.0, |c| c.wall_strength),
        noble: a.map_or(1.0, |c| c.noble_power),
        carry: a.map_or(1.0, |c| c.carry),
        att_unit: Units([1.0; _]),
        def_unit: Units([1.0; _]),
    }
}
pub fn realm_mods(s: &State, attacker: Owner, defender: Owner) -> RealmMods {
    RealmMods {
        att: if holds_relic(s, attacker, Relic::Horn) { 1.1 } else { 1.0 },
        def: if holds_relic(s, defender, Relic::Seal) { 1.15 } else { 1.0 },
        noble: noble_power(s, attacker),
        att_unit: research_mods(s, attacker),
        def_unit: research_mods(s, defender),
        ..culture_mods(culture_of(s, attacker), culture_of(s, defender))
    }
}
/// Folds them into a battle's effects.
pub fn apply_realm(e: &mut Effects, r: &RealmMods) {
    e.all.att *= r.att;
    e.all.def *= r.def;
    e.wall_factor *= r.wall_factor;
    e.carry_factor *= r.carry;
    e.all.att_mounted *= r.att_mounted;
    for c in 0..6 {
        e.all.att_class[c] *= r.att_class[c];
        e.all.def_class[c] *= r.def_class[c];
    }
    for u in 0..e.all.att_unit.0.len() {
        e.all.att_unit.0[u] *= r.att_unit.0[u];
        e.all.def_unit.0[u] *= r.def_unit.0[u];
    }
}

// ---------- victory ----------

/// The side that holds enough relics to be on the way to victory.
pub fn relic_leader(s: &State) -> Option<Side> {
    let mut counts: Map<Side, f64> = Map::default();
    for v in s.villages.shrines().filter(|v| v.owner != BARBARIAN) {
        *counts.entry(side_of(s, v.owner)).or_default() += 1.0;
    }
    counts.into_iter().find(|(_, n)| *n >= RELICS_TO_WIN).map(|(side, _)| side)
}
/// The side that holds enough of the settled villages to rule.
pub fn dominion_leader(s: &State) -> Option<Side> {
    let (total, sides) = side_standings(s);
    sides.first().filter(|top| top.villages as f64 >= villages_to_rule(total as f64)).map(|top| top.side)
}
/// Relics a side holds together.
pub fn side_relics(s: &State, side: Side) -> usize {
    members_of(s, side).iter().map(|o| relics_of(s, *o).count()).sum()
}

fn holder(s: &State, side: Side) -> String {
    if side == PLAYER.into() { "Your tribe".into() } else { owner_name(s, side) }
}
fn land_share() -> String {
    format!("{}% of all settled villages", round(DOMINION_SHARE * 100.0))
}
/// Updates both races and ends the game when one is won. Runs every game hour.
pub fn check_victory(s: &mut State, events: &mut Events) {
    let relics = format!("{RELICS_TO_WIN} relics");
    s.relic_race = track(s, s.relic_race, relic_leader(s), &relics, RELIC_HOLD_HOURS, events);
    s.dominion = track(s, s.dominion, dominion_leader(s), &land_share(), DOMINION_HOLD_HOURS, events);
    // After a victory the player may keep playing: no more endings, but the races are still tracked.
    if s.outcome.is_some() || s.play_on {
        return;
    }
    let held = |race: Option<Race>, hours: f64| race.filter(|r| s.time - r.since >= hours);
    let by_land = held(s.dominion, DOMINION_HOLD_HOURS);
    let Some(won) = by_land.or_else(|| held(s.relic_race, RELIC_HOLD_HOURS)) else { return };
    let mine = on_side(s, won.side, PLAYER);
    let kind = match (by_land.is_some(), mine) {
        (true, true) => Ending::Dominion,
        (true, false) => Ending::DominionLoss,
        (false, true) => Ending::RelicWin,
        (false, false) => Ending::RelicLoss,
    };
    let what = if by_land.is_some() { format!("{} for {DOMINION_HOLD_HOURS} hours", land_share()) } else { format!("{relics} for {RELIC_HOLD_HOURS} hours") };
    let text = format!("{} held {what} and rules the land.{}", holder(s, won.side), if mine { " The victory is yours!" } else { "" });
    s.outcome = Some(GameOutcome { kind, at: s.time, by: Some(won.side) });
    events.push(GameEvent::new(s.time, if mine { EventKind::Conquest } else { EventKind::Warning }, text));
}
fn track(s: &State, was: Option<Race>, leader: Option<Side>, what: &str, hours: f64, events: &mut Events) -> Option<Race> {
    if leader == was.map(|r| r.side) {
        return was;
    }
    if let Some(side) = leader {
        let mine = on_side(s, side, PLAYER);
        let text = if mine {
            format!("Your side holds {what}! Keep them for {hours} hours to win.")
        } else {
            format!("{} holds {what}! If they keep them for {hours} hours, they rule the land.", owner_name(s, side))
        };
        events.push(GameEvent::new(s.time, if mine { EventKind::Conquest } else { EventKind::Warning }, text));
    } else if let Some(was) = was {
        events.push(GameEvent::new(s.time, EventKind::Info, format!("{} no longer holds {what}. The race is open again.", holder(s, was.side))));
    }
    leader.map(|side| Race { side, since: s.time })
}
