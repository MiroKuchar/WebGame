//! Alliances: clans (and the player) who never attack each other, share a war target and win together.
//! A side is an alliance, or a clan that stands alone.
use crate::charter::{may_hold_post, record, tag_for, write_charter};
use crate::data::*;
use crate::kit::*;
use crate::state::*;

pub fn alliance_of(s: &State, owner: Owner) -> Option<&Alliance> {
    let id = if owner == PLAYER { s.player_alliance } else { s.tribes.get(&owner)?.alliance };
    s.alliances.get(&id?)
}
pub fn side_of(s: &State, owner: Owner) -> Side {
    alliance_of(s, owner).map_or(owner.into(), |a| a.id.into())
}
pub fn allied(s: &State, a: Owner, b: Owner) -> bool {
    a != b && alliance_of(s, a).is_some_and(|x| alliance_of(s, b).is_some_and(|y| x.id == y.id))
}
/// The owners that make up a side.
pub fn members_of(s: &State, side: Side) -> Vec<Owner> {
    match side {
        Side::Owner(o) => vec![o],
        Side::Alliance(a) => s.alliances.get(&a).map_or(vec![], |a| a.members.clone()),
    }
}
pub fn on_side(s: &State, side: Side, owner: Owner) -> bool {
    owner != BARBARIAN && side_of(s, owner) == side
}
/// How many may join one alliance freely; it rises as the land grows together.
pub fn member_limit(s: &State) -> f64 {
    let share = ALLIANCE_SHARE_MAX.min(ALLIANCE_SHARE + ALLIANCE_GROWTH * (s.time / ALLIANCE_GROWS_EVERY).floor());
    let full = ALLIANCE_MIN_LIMIT.max((s.tribe_order.len() + usize::from(!s.observer)) as f64 * share);
    // Over the first days it climbs from the least, so that nobody sweeps up a whole neighbourhood at once.
    round(ALLIANCE_MIN_LIMIT + (full - ALLIANCE_MIN_LIMIT) * (s.time / ALLIANCE_SETTLES).min(1.0))
}
pub fn free_places(s: &State, a: &Alliance) -> f64 {
    member_limit(s) - (a.members.len() as f64 - a.submitted.len() as f64)
}
fn set_alliance(s: &mut State, owner: Owner, id: Option<Aid>) {
    if owner == PLAYER {
        s.player_alliance = id;
    } else if let Some(t) = s.tribes.get_mut(&owner) {
        t.alliance = id;
    }
}

pub fn found_alliance(s: &mut State, founder: Owner, name: &str) -> Aid {
    let n = s.next_id;
    s.next_id += 1.0;
    let id = Aid(n as u32);
    let used = |c: &str| s.alliances.values().any(|a| a.color == c);
    let color = ALLIANCE_COLORS.iter().find(|c| !used(c)).unwrap_or(&ALLIANCE_COLORS[n as usize % ALLIANCE_COLORS.len()]);
    let a = Alliance {
        id,
        name: name.into(),
        color: (*color).into(),
        tag: tag_for(s, name),
        motto: String::new(),
        about: String::new(),
        members: vec![founder],
        posts: Map::default(),
        joined: Map::from_iter([(founder, s.time)]),
        history: vec![],
        submitted: vec![],
        founded_at: s.time,
        target: None,
        target_at: None,
    };
    s.alliances.insert(id, a);
    set_alliance(s, founder, Some(id));
    record(s, id, AllianceEvent::new(Happening::Founded).who(founder));
    write_charter(s, id);
    id
}
/// How a member comes in.
#[derive(Clone, Copy, PartialEq)]
pub enum Entry<'a> {
    Freely,
    Beaten,
    /// With another alliance, by its name; beaten into that one or not.
    With(&'a str, bool),
}
/// Adds a member; pacts inside an alliance are no longer needed.
pub fn join_alliance(s: &mut State, id: Aid, owner: Owner, how: Entry) {
    leave_alliance(s, owner, Happening::Left);
    let time = s.time;
    let Some(a) = s.alliances.get_mut(&id) else { return };
    a.members.push(owner);
    if matches!(how, Entry::Beaten | Entry::With(_, true)) {
        a.submitted.push(owner);
    }
    a.joined.insert(owner, time);
    let kind = match how {
        Entry::Freely => Happening::Joined,
        Entry::Beaten => Happening::Submitted,
        Entry::With(..) => Happening::Merged,
    };
    let mut e = AllianceEvent::new(kind).who(owner);
    if let Entry::With(name, _) = how {
        e.name = Some(name.into());
    }
    record(s, id, e);
    set_alliance(s, owner, Some(id));
    let members = &s.alliances[&id].members;
    s.pacts.retain(|p| !(members.contains(&p.a) && members.contains(&p.b)));
    retarget(s, owner.into(), Some(id.into()));
}
/// Wars follow their target: when a side becomes part of another, whoever fought it now fights that one.
pub fn retarget(s: &mut State, from: Side, to: Option<Side>) {
    for x in s.alliances.values_mut().filter(|x| x.target == Some(from)) {
        x.target = to.filter(|to| *to != x.id.into());
    }
}
/// Takes an owner out of its alliance. The Second, or else the next free member, leads; an alliance of one is no alliance.
pub fn leave_alliance(s: &mut State, owner: Owner, how: Happening) {
    let Some(id) = alliance_of(s, owner).map(|a| a.id) else { return };
    let a = &mut s.alliances[&id];
    let led = a.members[0] == owner;
    let heir = if led { a.posts.get(&Post::Second).copied().or_else(|| a.members.iter().copied().find(|o| may_hold_post(a, *o))).or(a.members.get(1).copied()) } else { None };
    a.members.retain(|o| *o != owner);
    if let Some(heir) = heir {
        a.members.retain(|o| *o != heir);
        a.members.insert(0, heir);
    }
    a.submitted.retain(|o| *o != owner);
    let lead = a.members.first().copied();
    a.posts.retain(|_, holder| *holder != owner && Some(*holder) != lead);
    a.joined.shift_remove(&owner);
    set_alliance(s, owner, None);
    record(s, id, AllianceEvent::new(how).who(owner));
    let a = &mut s.alliances[&id];
    if a.members.len() >= 2 || lead == Some(PLAYER) {
        // Whoever leads is a full member, and writes the page anew.
        a.submitted.retain(|o| Some(*o) != lead);
        if let (true, Some(lead)) = (led, lead) {
            record(s, id, AllianceEvent::new(Happening::Leads).who(lead));
            write_charter(s, id);
        }
        return;
    }
    for o in a.members.clone() {
        set_alliance(s, o, None);
    }
    s.alliances.shift_remove(&id);
    retarget(s, id.into(), lead.map(Side::from));
}

#[derive(serde::Serialize)]
pub struct SideStanding {
    pub side: Side,
    pub villages: usize,
    /// Of all settled villages, 0–1.
    pub share: f64,
}
/// Settled villages by side, the biggest first, and how many there are. Barbarian villages, untaken shrines and oases do not count.
pub fn side_standings(s: &State) -> (usize, Vec<SideStanding>) {
    let mut held: Map<Side, usize> = Map::default();
    let mut total = 0;
    for o in std::iter::once(PLAYER).chain(s.tribe_order.iter().copied()) {
        let n = s.villages_of(o).len();
        if n > 0 {
            total += n;
            *held.entry(side_of(s, o)).or_default() += n;
        }
    }
    let mut sides: Vec<SideStanding> = held.into_iter().map(|(side, villages)| SideStanding { side, villages, share: villages as f64 / total as f64 }).collect();
    sides.sort_by_key(|x| std::cmp::Reverse(x.villages));
    (total, sides)
}
/// Villages a side needs to rule.
pub fn villages_to_rule(total: f64) -> f64 {
    (DOMINION_SHARE * total - 1e-9).ceil()
}
pub fn living_rivals(s: &State) -> impl Iterator<Item = Owner> {
    s.tribe_order.iter().copied().filter(|id| s.tribes[id].fallen.is_none())
}
pub fn say(s: &State, events: &mut Events, text: String) {
    events.push(GameEvent::new(s.time, EventKind::Diplomacy, text));
}
