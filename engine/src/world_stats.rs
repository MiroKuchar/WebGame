//! What an observer can follow over time: battle tallies per owner, and every few game hours a point of history for
//! each clan and for the land as a whole. Only observer worlds keep these.
use crate::army::owned_troops;
use crate::data::*;
use crate::diplomacy::standing;
use crate::kit::*;
use crate::state::*;
use crate::time::keep_last;
use crate::village::{grain_upkeep, net_now, population, storage_caps};
use serde::Serialize;
use std::rc::Rc;

/// Counts one battle for both sides.
pub fn tally_battle(s: &mut State, r: &BattleReport) {
    let all = s.clan_totals.get_or_insert_default();
    let (won, loot) = (f64::from(r.attacker_won), r.loot.sum());
    let (att_lost, def_lost) = (r.attacker_losses.total(), r.defender_losses.total());
    let captured = f64::from(r.captured);
    let att = all.entry(r.attacker_owner).or_default();
    att.attacks_won += won;
    att.attacks_lost += 1.0 - won;
    att.loot_taken += loot;
    att.slain += def_lost;
    att.lost += att_lost;
    att.captured += captured;
    let def = all.entry(r.defender_owner).or_default();
    def.defenses_lost += won;
    def.defenses_held += 1.0 - won;
    def.loot_lost += loot;
    def.slain += att_lost;
    def.lost += def_lost;
    def.villages_lost += captured;
}
fn research_levels(s: &State, owner: Owner) -> i32 {
    s.research.get(&owner).map_or(0, |r| r.levels.values().sum())
}
/// A clan right now.
pub fn clan_point(s: &State, owner: Owner, at: f64) -> ClanPoint {
    let vs = s.villages_of(owner);
    let mut p = ClanPoint { at, people: 0.0, army: 0.0, villages: vs.len(), production: Res::NONE, stores: Res::NONE, research: research_levels(s, owner) };
    for v in vs.iter().map(|v| &s[*v]) {
        p.people += population(v);
        p.army += owned_troops(s, v).total();
        p.production = p.production.plus(&net_now(s, v));
        p.stores = p.stores.plus(&v.resources);
    }
    p
}
/// Every STAT_EVERY game hours: a point for each living clan and one for the land, with the battles, loot and
/// captures since the last point.
pub fn record_world(s: &mut State, hour: f64) {
    if hour % STAT_EVERY != 0.0 {
        return;
    }
    let mut world = WorldPoint { at: hour, people: 0.0, army: 0.0, production: Res::NONE, stores: Res::NONE, battles: 0.0, loot: 0.0, captures: 0.0 };
    let mut histories = s.clan_history.take().unwrap_or_default();
    for id in s.tribe_order.iter().copied().filter(|id| s.tribe(*id).fallen.is_none()) {
        let p = clan_point(s, id, hour);
        world.people += p.people;
        world.army += p.army;
        world.production = world.production.plus(&p.production);
        world.stores = world.stores.plus(&p.stores);
        let history = histories.entry(id).or_default();
        history.push(Rc::new(p));
        keep_last(history, MAX_HISTORY);
    }
    s.clan_history = Some(histories);
    for r in s.reports.iter().filter(|r| r.at() > hour - STAT_EVERY && r.at() <= hour) {
        if let Report::Battle(r) = &**r {
            world.battles += 1.0;
            world.loot += r.loot.sum();
            world.captures += f64::from(r.captured);
        }
    }
    let history = s.world_history.get_or_insert_default();
    history.push(Rc::new(world));
    keep_last(history, MAX_HISTORY);
}

/// One clan's line in the observer's ledger.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LedgerRow {
    pub id: Owner,
    pub villages: usize,
    pub people: f64,
    pub might: f64,
    pub score: f64,
    /// Net per hour (grain after upkeep).
    pub production: Res,
    pub stores: Res,
    pub caps: Res,
    /// Grain eaten an hour by people and troops.
    pub upkeep: f64,
    pub troops_home: f64,
    pub troops_away: f64,
    pub research: i32,
    pub totals: ClanTotals,
}
pub fn ledger_row(s: &State, id: Owner) -> LedgerRow {
    let st = standing(s, id);
    let totals = s.clan_totals.as_ref().and_then(|t| t.get(&id)).cloned().unwrap_or_default();
    let vs = s.villages_of(id);
    let mut row = LedgerRow {
        id,
        villages: vs.len(),
        people: st.population,
        might: st.might,
        score: st.score,
        production: Res::NONE,
        stores: Res::NONE,
        caps: Res::NONE,
        upkeep: 0.0,
        troops_home: 0.0,
        troops_away: 0.0,
        research: research_levels(s, id),
        totals,
    };
    for v in vs.iter().map(|v| &s[*v]) {
        row.production = row.production.plus(&net_now(s, v));
        row.stores = row.stores.plus(&v.resources);
        row.caps = row.caps.plus(&storage_caps(v));
        row.upkeep += grain_upkeep(s, v);
        row.troops_home += v.troops.total();
        row.troops_away += owned_troops(s, v).total() - v.troops.total();
    }
    row
}
