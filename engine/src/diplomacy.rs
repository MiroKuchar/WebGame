//! Pacts, feelings, tribute and the balance of power between the tribes.
use crate::alliance::{alliance_of, allied, on_side};
use crate::army::owned_troops;
use crate::data::*;
use crate::kit::*;
use crate::market::are_goods;
use crate::state::*;
use crate::village::{population, store};
use crate::world::*;

pub fn alive_tribes(s: &State) -> impl Iterator<Item = &Tribe> {
    s.tribe_order.iter().map(|id| &s.tribes[id]).filter(|t| t.fallen.is_none())
}
/// What to call an owner, or an alliance.
pub fn owner_name(s: &State, side: impl Into<Side>) -> String {
    match side.into() {
        Side::Alliance(a) => s.alliances.get(&a).map_or("a broken alliance", |a| &a.name).into(),
        Side::Owner(PLAYER) => "your tribe".into(),
        Side::Owner(BARBARIAN) => "barbarians".into(),
        Side::Owner(o) => s.tribes.get(&o).map_or("a lost tribe", |t| &t.name).into(),
    }
}

// ---------- pacts ----------

fn between(p: &Pact, a: Owner, b: Owner) -> bool {
    (p.a == a && p.b == b) || (p.a == b && p.b == a)
}
pub fn find_pact(s: &State, a: Owner, b: Owner) -> Option<&Pact> {
    s.pacts.iter().find(|p| between(p, a, b))
}
/// Do these two keep the peace: by a pact, or as members of one alliance?
pub fn has_pact(s: &State, a: Owner, b: Owner) -> bool {
    allied(s, a, b) || find_pact(s, a, b).is_some()
}
fn make_pact(s: &mut State, a: Owner, b: Owner) {
    s.pacts.retain(|p| !between(p, a, b));
    s.pacts.push(Pact { a, b, until: s.time + PACT_HOURS });
}

// ---------- attitude ----------

pub fn attitude(t: &Tribe, towards: Owner) -> f64 {
    t.attitude.get(&towards).copied().unwrap_or(PERSONALITIES[t.personality.i()].base_attitude)
}
pub fn adjust_attitude(t: &mut Tribe, towards: Owner, delta: f64) {
    let now = (attitude(t, towards) + delta).clamp(-100.0, 100.0);
    t.attitude.insert(towards, now);
}
/// A clan that was attacked remembers it.
pub fn record_grievance(s: &mut State, attacker: Owner, defender: Owner, weight: f64) {
    if attacker != BARBARIAN
        && let Some(t) = s.tribes.get_mut(&defender)
    {
        adjust_attitude(t, attacker, -weight);
    }
}

// ---------- strength ----------

/// Fighting value of an army, for rankings and for judging who is dangerous.
pub fn might(u: &Units) -> f64 {
    u.0.iter().zip(&UNITS).map(|(n, d)| n * ((d.attack + d.def_inf + d.def_cav) / 3.0)).sum()
}
#[derive(Clone, Copy, serde::Serialize)]
pub struct Standing {
    pub owner: Owner,
    pub villages: usize,
    pub population: f64,
    pub might: f64,
    pub score: f64,
}
pub fn standing(s: &State, owner: Owner) -> Standing {
    let vs = s.villages_of(owner);
    let population: f64 = vs.iter().map(|v| population(&s[*v])).sum();
    let m: f64 = vs.iter().map(|v| might(&owned_troops(s, &s[*v]))).sum();
    Standing { owner, villages: vs.len(), population, might: round(m), score: round(population + m / 125.0) }
}
/// The player and every living clan, strongest first.
pub fn rankings(s: &State) -> Vec<Standing> {
    let mut all: Vec<Standing> = std::iter::once(PLAYER).chain(alive_tribes(s).map(|t| t.id)).map(|o| standing(s, o)).collect();
    all.sort_by(|a, b| by(b.score, a.score));
    all
}
/// The owner far ahead of the rest (score ≥ 1.3× the runner-up), if any. Whoever races for victory is the one everybody fears.
pub fn dominant_owner(s: &State) -> Option<Owner> {
    match s.dominion.or(s.relic_race).map(|r| r.side) {
        Some(Side::Owner(o)) => return Some(o),
        Some(Side::Alliance(a)) => return s.alliances.get(&a).map(|a| a.members[0]),
        None => {}
    }
    let r = rankings(s);
    (r.len() >= 3 && r[0].score >= 1.3 * r[1].score && r[0].score > 0.0).then(|| r[0].owner)
}

// ---------- the player's diplomacy ----------

/// What a clan answers, and the attitude it needs and has.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    pub needed: f64,
    pub have: f64,
    #[serde(flatten, serialize_with = "crate::world::said")]
    pub check: Check,
}
/// Would this clan sign a pact with the player now?
pub fn pact_answer(s: &State, id: Owner) -> Answer {
    let t = s.tribes.get(&id);
    let leading = dominant_owner(s) == Some(PLAYER);
    let needed = PERSONALITIES[t.map_or(Personality::Builder, |t| t.personality).i()].pact_threshold + if leading { 25.0 } else { 0.0 };
    let have = t.map_or(0.0, |t| round(attitude(t, PLAYER)));
    let check = || -> Check {
        let Some(t) = t.filter(|t| t.fallen.is_none()) else { return Err("That tribe is gone".into()) };
        if allied(s, PLAYER, id) {
            return Err("You are in the same alliance".into());
        }
        if has_pact(s, PLAYER, id) {
            return Err("You already have a pact".into());
        }
        if let Some(at) = t.last_proposal.filter(|at| s.time - at < PACT_COOLDOWN) {
            return Err(format!("They will hear a new offer on {}", when_text(at + PACT_COOLDOWN)).into());
        }
        if have < needed {
            let fear = if leading { ": you are the strongest tribe, and they fear you" } else { "" };
            return Err(format!("{} does not trust you enough (attitude {have}, needs {needed}{fear})", t.chieftain).into());
        }
        Ok(())
    };
    Answer { needed, have, check: check() }
}
pub fn propose_pact(s: &mut State, id: Owner, events: &mut Events) {
    let time = s.time;
    s.tribe_mut(id).last_proposal = Some(time);
    make_pact(s, PLAYER, id);
    adjust_attitude(s.tribe_mut(id), PLAYER, 5.0);
    events.push(GameEvent::new(time, EventKind::Diplomacy, format!("{} swore a pact with you until {}.", s.tribe(id).name, when_text(time + PACT_HOURS))));
}
pub fn check_break_pact(s: &State, id: Owner) -> Check {
    find_pact(s, PLAYER, id).map(|_| ()).ok_or("You have no pact with that tribe".into())
}
/// The player tears up a pact. The victim is furious and the others trust the player less.
pub fn break_pact(s: &mut State, id: Owner, events: &mut Events) {
    s.pacts.retain(|p| !between(p, PLAYER, id));
    for o in s.tribe_order.clone() {
        if s.tribe(o).fallen.is_none() {
            adjust_attitude(s.tribe_mut(o), PLAYER, -if o == id { BETRAYAL_VICTIM } else { BETRAYAL_OTHERS });
        }
    }
    events.push(GameEvent::new(s.time, EventKind::Diplomacy, format!("You broke your pact with {}. Word of it spreads.", s.tribe(id).name)));
}
/// Attitude a tribute would buy.
pub fn tribute_gain(t: &Tribe, r: &Res) -> f64 {
    (r.sum() / 100.0) * PERSONALITIES[t.personality.i()].tribute_value
}
pub fn check_tribute(s: &State, village: Vid, id: Owner, r: &Res) -> Check {
    let Some(v) = s.villages.get(village).filter(|v| v.owner == PLAYER) else { return Err("Unknown village".into()) };
    if s.tribes.get(&id).is_none_or(|t| t.fallen.is_some()) {
        return Err("That tribe is gone".into());
    }
    if !are_goods(r) {
        return Err("Invalid amounts".into());
    }
    if r.sum() < 100.0 {
        return Err("A tribute must be worth at least 100 resources".into());
    }
    if !v.resources.covers(r) {
        return Err("Not enough resources".into());
    }
    Ok(())
}
/// Gifts go straight to the clan's first village (what does not fit there is wasted, but still counts).
pub fn pay_tribute(s: &mut State, village: Vid, id: Owner, r: &Res, events: &mut Events) -> Check {
    check_tribute(s, village, id, r)?;
    s[village].resources = s[village].resources.minus(r);
    if let Some(seat) = s.villages_of(id).first().copied() {
        store(&mut s[seat], r);
    }
    let gain = tribute_gain(s.tribe(id), r);
    adjust_attitude(s.tribe_mut(id), PLAYER, gain);
    let text = format!("{} accepted your tribute of {} resources (attitude +{}).", s.tribe(id).name, r.sum(), round(gain));
    events.push(GameEvent::new(s.time, EventKind::Diplomacy, text).of(village));
    Ok(())
}

// ---------- the clans' own diplomacy ----------

/// Clans whose capitals are further apart than this have no quarrel to settle.
pub const COALITION_RANGE: f64 = 40.0;

/// Every game hour: attitudes drift back towards each clan's nature and old pacts run out. Now and then the clans
/// look at who is far ahead and band together against them.
pub fn diplomacy_turn(s: &mut State, events: &mut Events) {
    for t in s.tribes.values_mut().filter(|t| t.fallen.is_none()) {
        let base = PERSONALITIES[t.personality.i()].base_attitude;
        for a in t.attitude.values_mut() {
            let way = if base == *a { 0.0 } else { (base - *a).signum() };
            *a += way * (base - *a).abs().min(1.0);
        }
    }
    let time = s.time;
    let ended: Vec<Pact> = s.pacts.extract_if(.., |p| p.until <= time).collect();
    for p in ended.iter().filter(|p| p.a == PLAYER || p.b == PLAYER) {
        let other = if p.a == PLAYER { p.b } else { p.a };
        events.push(GameEvent::new(time, EventKind::Diplomacy, format!("Your pact with {} has ended.", owner_name(s, other))));
    }
    if time < COALITION_START || time % COALITION_INTERVAL != 0.0 {
        return;
    }
    let Some(leader) = dominant_owner(s) else { return };
    // Neighbours of the leader's enemies stand together; the leader's own allies stay out of it.
    let side = alliance_of(s, leader).map_or(leader.into(), |a| a.id.into());
    let others: Vec<Owner> = alive_tribes(s).map(|t| t.id).filter(|o| !on_side(s, side, *o)).collect();
    for o in &others {
        adjust_attitude(s.tribe_mut(*o), leader, -10.0);
        if leader != PLAYER {
            adjust_attitude(s.tribe_mut(*o), PLAYER, 5.0);
        }
    }
    for (i, a) in others.iter().copied().enumerate() {
        for b in others[i + 1..].iter().copied() {
            let Some((sa, sb)) = s.villages_of(a).first().zip(s.villages_of(b).first()) else { continue };
            if distance(&s[*sa], &s[*sb]) > COALITION_RANGE || has_pact(s, a, b) || attitude(s.tribe(a), b) < -10.0 || attitude(s.tribe(b), a) < -10.0 {
                continue;
            }
            make_pact(s, a, b);
            let whom = if leader == PLAYER { "you".into() } else { owner_name(s, leader) };
            let kind = if leader == PLAYER { EventKind::Warning } else { EventKind::Diplomacy };
            events.push(GameEvent::new(time, kind, format!("{} and {} swore a pact against {whom}.", s.tribe(a).name, s.tribe(b).name)));
        }
    }
}
