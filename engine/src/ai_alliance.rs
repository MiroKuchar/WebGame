//! How alliances come about and what they do: neighbours who get on band together, pick one enemy at a time, and
//! take in the clans they have beaten. The player founds, joins and leads alliances by the same rules.
use crate::ai_intel::plan_of;
use crate::ai_war::AI_WAR_RANGE;
use crate::alliance::*;
use crate::charter::{clean_tag, give_post, may_hold_post, post_of, record};
use crate::data::*;
use crate::diplomacy::{Answer, adjust_attitude, attitude, owner_name, standing};
use crate::kit::*;
use crate::state::*;
use crate::village::population;
use crate::world::*;

fn no(why: impl Into<Why>) -> Check {
    Err(why.into())
}
fn people(s: &State, owner: Owner) -> f64 {
    s.villages_of(owner).iter().map(|v| population(&s[*v])).sum()
}
fn side_people(s: &State, side: Side) -> f64 {
    members_of(s, side).into_iter().map(|o| people(s, o)).sum()
}
fn has_villages(s: &State, side: Side) -> bool {
    members_of(s, side).into_iter().any(|o| !s.villages_of(o).is_empty())
}
/// Tiles from an owner's first village to the nearest village of any of these owners.
fn reach(s: &State, owner: Owner, others: &[Owner]) -> f64 {
    let Some(seat) = s.villages_of(owner).first() else { return f64::INFINITY };
    earliest(others.iter().flat_map(|o| s.villages_of(*o)).map(|v| distance(&s[*seat], &s[*v])))
}

// ---------- submission ----------

/// How many times the people of its own side a clan must face to give in, at this point of the game.
pub fn submit_ratio(s: &State) -> f64 {
    let steps = (1.0 + ((s.time - SUBMIT_EASE_START) / SUBMIT_EASE_EVERY).floor()).max(0.0);
    SUBMIT_RATIO_MIN.max(SUBMIT_RATIO - SUBMIT_EASE * steps)
}
/// Would this clan submit to that side now? Its own whole side must be far weaker, and it freshly attacked.
pub fn submission_answer(s: &State, id: Owner, side: Side) -> Check {
    if s.tribes.get(&id).is_none_or(|t| t.fallen.is_some()) {
        return no("That clan is gone");
    }
    if on_side(s, side, id) {
        return no("They are already on your side");
    }
    if s.time < SUBMIT_START {
        return no(format!("No clan submits before {}", when_text(SUBMIT_START)));
    }
    let ratio = side_people(s, side) / side_people(s, side_of(s, id)).max(1.0);
    let needed = submit_ratio(s);
    if ratio < needed - 1e-9 {
        return no(format!("Your side needs {} times the people of theirs (now {} times)", fixed1(needed), fixed1(ratio)));
    }
    let plan = plan_of(s, id);
    if !members_of(s, side).into_iter().any(|o| plan.since_attack(o, s.time) <= SUBMIT_MEMORY) {
        return no(format!("Your side must have attacked them in the last {SUBMIT_MEMORY} hours"));
    }
    Ok(())
}
/// Takes a beaten clan in. A side that stood alone becomes an alliance.
pub fn submit(s: &mut State, id: Owner, side: Side, events: &mut Events) {
    let Some(lead) = members_of(s, side).first().copied() else { return };
    let a = match alliance_of(s, lead).map(|a| a.id) {
        Some(a) => a,
        None => found_alliance(s, lead, &alliance_name(s, lead)),
    };
    join_alliance(s, a, id, Entry::Beaten);
    settle_feelings(s, a, id);
    say(s, events, format!("{} submitted to {}.", s.tribe(id).name, s.alliances[&a].name));
}
/// Members put old quarrels behind them.
fn settle_feelings(s: &mut State, a: Aid, joined: Owner) {
    let mut settle = |who: Owner, with: Owner| {
        if let Some(t) = s.tribes.get_mut(&who) {
            let gain = (20.0 - attitude(t, with)).max(0.0);
            adjust_attitude(t, with, gain);
        }
    };
    for o in s.alliances[&a].members.iter().copied().filter(|o| *o != joined) {
        settle(o, joined);
        settle(joined, o);
    }
}
fn alliance_name(s: &State, founder: Owner) -> String {
    let seat = s.villages_of(founder).first().map_or("the Land", |v| &s[*v].name);
    let stem = |name: &str| name.split(" of ").next().unwrap_or("").to_string();
    let taken: Vec<String> = s.alliances.values().map(|a| stem(&a.name)).collect();
    let free: Vec<&str> = ALLIANCE_NAMES.iter().copied().filter(|n| !taken.contains(&stem(n))).collect();
    let pool = if free.is_empty() { &ALLIANCE_NAMES[..] } else { &free };
    let sum: usize = seat.chars().map(|c| c.encode_utf16(&mut [0; 2])[0] as usize).sum();
    format!("{} of {seat}", pool[sum % pool.len()])
}

// ---------- the player's alliance ----------

/// Would this clan enter an alliance with the player (invited, or asked by them as its leader)?
pub fn trust_answer(s: &State, id: Owner) -> Answer {
    let t = s.tribes.get(&id);
    let leader = |a: Aid| s.alliances.get(&a).and_then(|a| a.members.first().copied());
    let sways = t.and_then(|t| t.alliance).is_some_and(|a| Some(a) != s.player_alliance && leader(a) != Some(id));
    let needed = PERSONALITIES[t.map_or(Personality::Builder, |t| t.personality).i()].pact_threshold + ALLIANCE_TRUST + if sways { ALLIANCE_SWAY } else { 0.0 };
    // A clan judges by whoever it likes best of you and those who speak for your alliance.
    let a = alliance_of(s, PLAYER);
    let mut voices = vec![PLAYER];
    if let Some(a) = a.filter(|a| a.members[0] != id) {
        voices.push(a.members[0]);
        voices.extend(a.posts.get(&Post::Envoy));
    }
    let have = t.map_or(0.0, |t| round(voices.iter().map(|o| attitude(t, *o)).fold(f64::NEG_INFINITY, f64::max)));
    let check = || {
        let Some(t) = t.filter(|t| t.fallen.is_none()) else { return no("That clan is gone") };
        if let Some(at) = t.refused_at.filter(|at| s.time - at < ALLIANCE_COOLDOWN) {
            return no(format!("They will hear you again on {}", when_text(at + ALLIANCE_COOLDOWN)));
        }
        if have < needed {
            let whom = if a.is_some() { "your alliance" } else { "you" };
            return no(format!("{} does not trust {whom} enough (attitude {have}, needs {needed})", t.chieftain));
        }
        Ok(())
    };
    Answer { needed, have, check: check() }
}
pub fn check_found(s: &State, name: &str) -> Check {
    if s.player_alliance.is_some() {
        no("Leave your alliance first")
    } else if name.trim().is_empty() {
        no("Give the alliance a name")
    } else {
        Ok(())
    }
}
pub fn check_invite(s: &State, id: Owner) -> Check {
    let Some(a) = alliance_of(s, PLAYER) else { return no("Found an alliance first") };
    if a.members[0] != PLAYER && a.posts.get(&Post::Envoy) != Some(&PLAYER) {
        return no("Only the leader and the Envoy of an alliance invite");
    }
    if let Some(theirs) = alliance_of(s, id) {
        if theirs.id == a.id {
            return no("They are already in your alliance");
        }
        if theirs.members[0] == id {
            return no(format!("They lead {} and will not leave it", theirs.name));
        }
        if theirs.submitted.contains(&id) {
            return no(format!("They are sworn to {} and dare not leave it", theirs.name));
        }
    }
    if free_places(s, a) <= 0.0 {
        return no("Your alliance is full. Only beaten clans can still join, by submitting");
    }
    if reach(s, id, &a.members) > ALLIANCE_RANGE {
        return no(format!("They live too far away (more than {ALLIANCE_RANGE} tiles)"));
    }
    trust_answer(s, id).check
}
pub fn check_join(s: &State, id: Aid) -> Check {
    let Some(a) = s.alliances.get(&id) else { return no("That alliance is gone") };
    if s.player_alliance.is_some() {
        return no("Leave your alliance first");
    }
    if free_places(s, a) <= 0.0 {
        return no("That alliance is full");
    }
    if reach(s, PLAYER, &a.members) > ALLIANCE_RANGE {
        return no(format!("They live too far away (more than {ALLIANCE_RANGE} tiles)"));
    }
    trust_answer(s, a.members[0]).check
}
pub fn check_target(s: &State, side: Option<Side>) -> Check {
    let Some(a) = alliance_of(s, PLAYER).filter(|a| a.members[0] == PLAYER || a.posts.get(&Post::Marshal) == Some(&PLAYER)) else {
        return no("Only the leader and the Marshal of an alliance pick its war");
    };
    if side.is_some_and(|side| side == a.id.into() || side == BARBARIAN.into() || !has_villages(s, side)) {
        return no("Choose another clan or alliance");
    }
    Ok(())
}
pub fn check_edit(s: &State, name: &str, tag: &str) -> Check {
    let Some(a) = alliance_of(s, PLAYER).filter(|a| a.members[0] == PLAYER) else { return no("Only the leader writes the page of an alliance") };
    if name.trim().is_empty() {
        return no("Give the alliance a name");
    }
    let tag = clean_tag(tag);
    if tag.encode_utf16().count() < 2 {
        return no("A tag needs at least two letters");
    }
    let mut others = s.alliances.values().filter(|x| x.id != a.id);
    if others.clone().any(|x| x.tag == tag) {
        return no(format!("Another alliance already uses the tag {tag}"));
    }
    if others.any(|x| x.name.to_lowercase() == name.trim().to_lowercase()) {
        return no("Another alliance already has that name");
    }
    Ok(())
}
pub fn check_post(s: &State, to: Option<Owner>) -> Check {
    let Some(a) = alliance_of(s, PLAYER).filter(|a| a.members[0] == PLAYER) else { return no("Only the leader fills the posts of an alliance") };
    match to {
        Some(to) if !a.members.contains(&to) => no("They are not in your alliance"),
        Some(to) if !may_hold_post(a, to) => no("Clans beaten into the alliance hold no post"),
        _ => Ok(()),
    }
}
/// Clans that lead fill empty posts: the biggest free member is Second, the strongest Marshal, the longest-standing Envoy.
fn fill_posts(s: &mut State, id: Aid) {
    if s.alliances[&id].members[0] == PLAYER {
        return;
    }
    for post in Post::ALL.iter().copied() {
        let a = &s.alliances[&id];
        if a.posts.contains_key(&post) {
            continue;
        }
        let free = a.members.iter().copied().filter(|o| may_hold_post(a, *o) && post_of(a, *o).is_none());
        let best = least_by(free, |o| match post {
            Post::Second => -standing(s, *o).population,
            Post::Marshal => -standing(s, *o).might,
            Post::Envoy => a.joined.get(o).copied().unwrap_or(0.0),
        });
        if best.is_none() {
            return;
        }
        give_post(s, id, post, best);
    }
}
/// Sends the alliance to war with a side, or calls it home.
pub fn set_war(s: &mut State, id: Aid, side: Option<Side>) {
    let time = s.time;
    let a = &mut s.alliances[&id];
    a.target_at = Some(time);
    let was = std::mem::replace(&mut a.target, side);
    if was == side {
        return;
    }
    let kind = if side.is_some() { Happening::War } else { Happening::Peace };
    let about = side.or(was);
    let name = about.map(|x| owner_name(s, x));
    record(s, id, AllianceEvent { side: about, name, ..AllianceEvent::new(kind) });
}
pub fn player_joins(s: &mut State, id: Aid, joined: Owner, events: &mut Events) {
    let left = if joined == PLAYER { vec![] } else { alliance_of(s, joined).map_or(vec![], |a| a.members.clone()) };
    join_alliance(s, id, joined, Entry::Freely);
    // Whoever is left behind blames the player for it.
    for o in left.into_iter().filter(|o| *o != joined && o.is_clan()) {
        adjust_attitude(s.tribe_mut(o), PLAYER, -SWAY_COST);
    }
    settle_feelings(s, id, joined);
    fill_posts(s, id);
    let name = &s.alliances[&id].name;
    say(s, events, if joined == PLAYER { format!("You joined {name}.") } else { format!("{} joined {name}.", owner_name(s, joined)) });
}
/// Leaving, or sending a member away, costs trust with everyone left behind.
pub fn part_ways(s: &mut State, owner: Owner, events: &mut Events) {
    let Some(a) = alliance_of(s, owner) else { return };
    let (name, me) = (a.name.clone(), owner == PLAYER);
    let hurt = if me { a.members.clone() } else { vec![owner] };
    leave_alliance(s, owner, if me { Happening::Left } else { Happening::SentAway });
    for o in hurt.into_iter().filter(|o| o.is_clan()) {
        adjust_attitude(s.tribe_mut(o), PLAYER, -25.0);
    }
    say(s, events, if me { format!("You left {name}.") } else { format!("You sent {} away from {name}.", owner_name(s, owner)) });
}

// ---------- the clans' own choices ----------

/// The side an alliance fights next: whoever is close to ruling the land, else the weak neighbour with the most
/// villages in reach.
pub fn choose_target(s: &State, id: Aid) -> Option<Side> {
    let a = s.alliances.get(&id)?;
    // Nobody plans a war on the player while the clans still leave them alone.
    let settling = !s.observer && s.time < s.difficulty().peace_hours;
    let mine: Vec<Vid> = a.members.iter().flat_map(|o| s.villages_of(*o)).copied().collect();
    let mut in_reach: Map<Side, f64> = Map::default();
    for v in s.villages.near(&mine, AI_WAR_RANGE) {
        let owner = s[v].owner;
        if owner == BARBARIAN || a.members.contains(&owner) {
            continue;
        }
        let side = side_of(s, owner);
        if !(settling && on_side(s, side, PLAYER)) {
            *in_reach.entry(side).or_default() += 1.0;
        }
    }
    if let Some(top) = side_standings(s).1.first().filter(|t| t.side != id.into() && t.share >= 0.5 && in_reach.contains_key(&t.side)) {
        return Some(top.side);
    }
    let own = side_people(s, id.into()).max(1.0);
    let score = |side: Side, n: f64| n.sqrt() / (0.25 + side_people(s, side) / own);
    least_by(in_reach.into_iter(), |(side, n)| -score(*side, *n)).map(|x| x.0)
}

/// Every hour some clans look for allies or give in to a stronger side, and alliances pick their wars.
pub fn alliance_turn(s: &mut State, events: &mut Events) {
    let hour = round(s.time);
    for id in s.alliances.keys().copied().collect::<Vec<_>>() {
        for o in s.alliances.get(&id).map_or(vec![], |a| a.members.clone()) {
            if s.tribes.get(&o).is_some_and(|t| t.fallen.is_some()) {
                leave_alliance(s, o, Happening::Fell);
            }
        }
        if !s.alliances.contains_key(&id) {
            continue;
        }
        fill_posts(s, id);
        if s.alliances[&id].target.is_some_and(|t| !has_villages(s, t)) {
            s.alliances[&id].target = None;
        }
        if s.alliances[&id].members[0] != PLAYER && (hour + id.0 as f64) % TARGET_EVERY == 0.0 && hour >= SUBMIT_START && unite(s, id, events) {
            continue;
        }
        // The player's choice of war stands, as leader or Marshal; a clan in the other seat only fills the gap when there is none.
        let a = &s.alliances[&id];
        let (leads, marshal) = (a.members[0] == PLAYER, a.posts.get(&Post::Marshal).copied());
        if leads && marshal.is_none() {
            continue;
        }
        let was = a.target;
        if was.is_some() && (leads || marshal == Some(PLAYER) || hour - a.target_at.unwrap_or(0.0) < TARGET_EVERY) {
            continue;
        }
        let next = choose_target(s, id);
        set_war(s, id, next);
        if let Some(next) = next.filter(|n| Some(*n) != was) {
            let a = &s.alliances[&id];
            let at_us = on_side(s, next, PLAYER);
            if at_us || a.members.contains(&PLAYER) {
                let kind = if at_us { EventKind::Warning } else { EventKind::Diplomacy };
                events.push(GameEvent::new(s.time, kind, format!("{} goes to war with {}.", a.name, owner_name(s, next))));
            }
        }
    }
    for (k, id) in s.tribe_order.clone().into_iter().enumerate() {
        if s.tribe(id).fallen.is_some() {
            continue;
        }
        let from = seeks_from(s, k);
        if hour >= from && (hour - from) % ALLIANCE_EVERY == 0.0 && alliance_of(s, id).is_none() {
            seek_allies(s, id, events);
        }
        if (hour + id.n() as f64) % ALLIANCE_EVERY != 0.0 || hour < SUBMIT_START {
            continue;
        }
        // Beaten clans give in to the strongest side that is after them. The player asks for it themselves.
        let foes: Set<Side> = plan_of(s, id).attacked_by.keys().copied().filter(|o| *o != BARBARIAN && !s.villages_of(*o).is_empty()).map(|o| side_of(s, o)).collect();
        let lords = foes.into_iter().filter(|side| !on_side(s, *side, PLAYER) && submission_answer(s, id, *side).is_ok());
        if let Some(lord) = least_by(lords, |side| -side_people(s, *side)) {
            submit(s, id, lord, events);
        }
    }
}
/// The hour the k-th clan starts to look for allies, spread evenly over the first days and differently in every land.
fn seeks_from(s: &State, k: usize) -> f64 {
    (ALLIANCE_SETTLES * ((k as f64 * 0.618034 + (s.seed % 997.0) * 0.7548777) % 1.0)).floor()
}
/// The land wakes with its first alliances: the clans that seek company soonest have already found it.
pub fn first_alliances(s: &mut State, events: &mut Events) {
    for (k, id) in s.tribe_order.clone().into_iter().enumerate() {
        if seeks_from(s, k) < ALLIANCE_EVERY && alliance_of(s, id).is_none() {
            seek_allies(s, id, events);
        }
    }
    for id in s.alliances.keys().copied().collect::<Vec<_>>() {
        fill_posts(s, id);
    }
}
/// Two alliances become one when their free members fit under the limit: the smaller joins the bigger. An alliance
/// looks for the nearest partner that is not its enemy; the strongest side is left to the others to stop.
fn unite(s: &mut State, id: Aid, events: &mut Events) -> bool {
    let a = &s.alliances[&id];
    let lead = side_standings(s).1.first().map(|x| x.side);
    if a.members.contains(&PLAYER) || lead == Some(id.into()) {
        return false;
    }
    let free = |x: &Alliance| x.members.len() - x.submitted.len();
    let limit = member_limit(s);
    let mut best = None;
    let mut best_d = ALLIANCE_RANGE;
    for b in s.alliances.values() {
        let foes = a.target == Some(b.id.into()) || b.target == Some(id.into());
        if b.id == id || foes || b.members.contains(&PLAYER) || lead == Some(b.id.into()) || (free(a) + free(b)) as f64 > limit {
            continue;
        }
        let d = reach(s, a.members[0], &b.members);
        if d < best_d {
            (best, best_d) = (Some(b.id), d);
        }
    }
    let Some(best) = best else { return false };
    let (big, small) = if side_people(s, id.into()) >= side_people(s, best.into()) { (id, best) } else { (best, id) };
    let Alliance { name, members, submitted, .. } = s.alliances[&small].clone();
    retarget(s, small.into(), Some(big.into()));
    for o in members {
        join_alliance(s, big, o, Entry::With(&name, submitted.contains(&o)));
        settle_feelings(s, big, o);
    }
    say(s, events, format!("{name} became part of {}.", s.alliances[&big].name));
    true
}
fn seek_allies(s: &mut State, id: Owner, events: &mut Events) {
    let t = s.tribe(id);
    let plan = plan_of(s, id);
    let friendly = |o: Owner| o.is_clan() && plan.since_attack(o, s.time) > SUBMIT_MEMORY / 3.0 && attitude(t, o) > -40.0 && attitude(s.tribe(o), id) > -40.0;
    let mut best = None;
    let mut best_d = ALLIANCE_RANGE;
    for a in s.alliances.values().filter(|a| a.members[0] != PLAYER && free_places(s, a) > 0.0 && friendly(a.members[0])) {
        let d = reach(s, id, &a.members);
        if d < best_d {
            (best, best_d) = (Some(a.id), d);
        }
    }
    let name = t.name.clone();
    if let Some(a) = best {
        join_alliance(s, a, id, Entry::Freely);
        settle_feelings(s, a, id);
        return say(s, events, format!("{name} joined {}.", s.alliances[&a].name));
    }
    let others = living_rivals(s).filter(|o| *o != id && alliance_of(s, *o).is_none() && friendly(*o)).map(|o| (o, reach(s, id, &[o])));
    let Some((other, _)) = least_by(others.filter(|x| x.1 <= ALLIANCE_RANGE / 2.0), |x| x.1) else { return };
    let a = found_alliance(s, id, &alliance_name(s, id));
    join_alliance(s, a, other, Entry::Freely);
    settle_feelings(s, a, other);
    say(s, events, format!("{name} and {} founded {}.", s.tribe(other).name, s.alliances[&a].name));
}
