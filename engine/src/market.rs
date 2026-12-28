//! Merchants carry goods between an owner's villages, and traders swap one resource for another.
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::village::store;
use crate::world::*;

pub fn merchants_available(s: &State, v: &Village) -> f64 {
    let busy: f64 = s.movements.from(v.id).filter_map(|m| m.merchants).sum();
    (v.buildings[Building::Market] as f64 - busy).max(0.0)
}
pub fn merchants_needed(r: &Res) -> f64 {
    (r.sum() / MERCHANT_CAPACITY).ceil()
}
/// Whole amounts, none below zero.
pub fn are_goods(r: &Res) -> bool {
    r.0.iter().all(|n| n.fract() == 0.0 && *n >= 0.0)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shipment {
    pub travel: f64,
    pub merchants: f64,
    #[serde(flatten, serialize_with = "crate::world::said")]
    pub check: Check,
}
pub fn check_send_resources(s: &State, from_id: Vid, to_id: Vid, r: &Res) -> Shipment {
    let (from, to) = (s.villages.get(from_id), s.villages.get(to_id));
    let merchants = merchants_needed(r);
    let travel = from.zip(to).map_or(0.0, |(a, b)| march_hours(s, distance(a, b), MERCHANT_SPEED, 0.0));
    let check = || -> Check {
        let Some(from) = from.filter(|v| v.owner != BARBARIAN) else { return Err("Unknown village".into()) };
        if to.is_none_or(|to| to.owner != from.owner || to.id == from.id) {
            return Err("Merchants only travel between your own villages".into());
        }
        if from.buildings[Building::Market] < 1 {
            return Err("Build a Marketplace first".into());
        }
        if !are_goods(r) {
            return Err("Invalid amounts".into());
        }
        if merchants == 0.0 {
            return Err("Choose what to send".into());
        }
        if !from.resources.covers(r) {
            return Err("Not enough resources".into());
        }
        let free = merchants_available(s, from);
        if merchants > free {
            return Err(format!("Needs {merchants} merchants, {free} free").into());
        }
        Ok(())
    };
    Shipment { travel, merchants, check: check() }
}
pub fn send_resources(s: &mut State, from: Vid, to: Vid, r: &Res) -> Check {
    let c = check_send_resources(s, from, to, r);
    c.check?;
    s[from].resources = s[from].resources.minus(r);
    let m = trip(s, March::Trade, from, from, to, *r, c.merchants, c.travel);
    s.movements.push(m);
    Ok(())
}
#[allow(clippy::too_many_arguments)]
fn trip(s: &mut State, kind: March, home_id: Vid, from_id: Vid, to_id: Vid, loot: Res, merchants: f64, hours: f64) -> Movement {
    Movement {
        id: s.next('m'),
        kind,
        merchants: Some(merchants),
        plan: None,
        spotted: false,
        warlord: false,
        wave: None,
        home_id,
        from_id,
        to_id,
        troops: Units::NONE,
        loot,
        depart_at: s.time,
        arrive_at: s.time + hours,
    }
}
/// Delivers what the target can store and starts the merchants' trip home with the rest. Returns (delivered, carried back).
pub fn deliver_goods(s: &mut State, m: &Movement) -> (f64, f64) {
    let (to, home) = (s.villages.get(m.to_id), s.villages.get(m.home_id));
    let mut leftover = m.loot;
    let mut delivered = 0.0;
    if to.zip(home).is_some_and(|(a, b)| a.owner == b.owner) {
        let added = store(&mut s[m.to_id], &m.loot);
        leftover = m.loot.minus(&added);
        delivered = added.sum();
    }
    if let Some((to, home)) = s.villages.get(m.to_id).zip(s.villages.get(m.home_id)) {
        let hours = march_hours(s, distance(to, home), MERCHANT_SPEED, 0.0);
        let mut back = trip(s, March::Return, m.home_id, m.to_id, m.home_id, leftover, 0.0, hours);
        back.merchants = m.merchants;
        s.movements.push(back);
    }
    (delivered, leftover.sum())
}

pub fn exchange_left(v: &Village) -> f64 {
    (v.buildings[Building::Market] as f64 * EXCHANGE_PER_LEVEL - v.exchange_used).max(0.0)
}
pub fn check_exchange(v: &Village, give: Resource, get: Resource, amount: f64) -> Check {
    if v.buildings[Building::Market] < 1 {
        return Err("Build a Marketplace first".into());
    }
    if give == get {
        return Err("Choose two different resources".into());
    }
    if amount.fract() != 0.0 || amount <= 0.0 {
        return Err("Choose an amount".into());
    }
    if amount > v.resources[give] {
        return Err("Not enough to trade".into());
    }
    if amount > exchange_left(v) {
        return Err(format!("Traders take at most {} more this hour", exchange_left(v)).into());
    }
    Ok(())
}
/// Swaps resources at the traders' rate. What does not fit in the stores is lost.
pub fn exchange(v: &mut Village, give: Resource, get: Resource, amount: f64) -> Check {
    check_exchange(v, give, get, amount)?;
    v.resources[give] -= amount;
    let mut goods = Res::NONE;
    goods[get] = (amount * EXCHANGE_RATE).floor();
    store(v, &goods);
    v.exchange_used += amount;
    Ok(())
}
