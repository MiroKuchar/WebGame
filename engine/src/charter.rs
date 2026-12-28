//! What an alliance says and remembers: its tag, the page its leader writes, who holds which post, and a chronicle.
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use std::rc::Rc;

/// Oldest entries of an alliance's chronicle drop out beyond this.
const MAX_EVENTS: usize = 80;

impl AllianceEvent {
    pub fn new(kind: Happening) -> Self {
        AllianceEvent { at: 0.0, kind, who: None, post: None, side: None, name: None }
    }
    pub fn who(mut self, who: Owner) -> Self {
        self.who = Some(who);
        self
    }
}
pub fn record(s: &mut State, id: Aid, e: AllianceEvent) {
    let at = s.time;
    let history = &mut s.alliances[&id].history;
    history.push(Rc::new(AllianceEvent { at, ..e }));
    let extra = history.len().saturating_sub(MAX_EVENTS);
    history.drain(..extra);
}

fn hash(text: &str) -> u32 {
    // By the first UTF-16 unit of each letter, as the first saves had it.
    text.chars().fold(7, |h: u32, c| h.wrapping_mul(31).wrapping_add(c.encode_utf16(&mut [0; 2])[0] as u32))
}
/// Letters and digits only, in capitals, at most four.
pub fn clean_tag(tag: &str) -> String {
    let kept: String = tag.to_uppercase().chars().filter(|c| c.is_alphanumeric()).collect();
    head(&kept, TAG_MAX)
}
/// A short tag no other alliance uses: the name's initials, longer or numbered when taken.
pub fn tag_for(s: &State, name: &str) -> String {
    let taken = |t: &str| s.alliances.values().any(|a| a.tag == t);
    let small = |w: &str| ["of", "the", "and"].iter().any(|x| w.eq_ignore_ascii_case(x));
    let words: Vec<&str> = name.split_whitespace().filter(|w| !small(w)).collect();
    let initials = clean_tag(&words.iter().filter_map(|w| w.chars().next()).collect::<String>());
    let whole = clean_tag(&words.concat());
    let last = clean_tag(&words.last().map_or(String::new(), |w| w.chars().skip(1).collect()));
    let len = |t: &str| t.encode_utf16().count();
    let tries =
        [if len(&initials) > 1 { initials.clone() } else { String::new() }, clean_tag(&(initials.clone() + &head(&last, 1))), clean_tag(&(initials + &last)), whole.clone()];
    if let Some(t) = tries.into_iter().find(|t| len(t) > 1 && !taken(t)) {
        return t;
    }
    let stem = head(if whole.is_empty() { "A" } else { &whole }, 2);
    (2..).map(|n| format!("{stem}{n}")).find(|t| !taken(t)).unwrap_or(stem)
}
/// A clan that leads writes the alliance's page in its own voice. The player's page is left to the player.
pub fn write_charter(s: &mut State, id: Aid) {
    let Some(lead) = s.alliances[&id].members.first().copied().filter(|o| o.is_clan()) else { return };
    let t = &s.tribes[&lead];
    let h = hash(&format!("{id}{}", t.name));
    let pick = |list: &[&'static str], n: u32| list[(h / n) as usize % list.len()];
    let seat = s.villages_of(lead).first().map_or("the old seat", |v| &s[*v].name);
    let p = t.personality.i();
    let motto = head(pick(MOTTOS[p], 1), MOTTO_MAX);
    let opening = pick(PAGE_OPENINGS[p], 5).replace("{chief}", &t.chieftain).replace("{folk}", CULTURES[t.culture.i()].name).replace("{seat}", seat);
    let about = head(&format!("{opening} {}", pick(PAGE_TERMS[p], 17)), ABOUT_MAX);
    let a = &mut s.alliances[&id];
    a.motto = motto;
    a.about = about;
}

/// May this member hold a post? Leaders lead; the sworn hold none.
pub fn may_hold_post(a: &Alliance, o: Owner) -> bool {
    a.members.iter().position(|m| *m == o).is_some_and(|i| i > 0) && !a.submitted.contains(&o)
}
pub fn post_of(a: &Alliance, o: Owner) -> Option<Post> {
    Post::ALL.iter().copied().find(|p| a.posts.get(p) == Some(&o))
}
/// Gives a post to a member (who then holds only that one), or leaves it empty.
pub fn give_post(s: &mut State, id: Aid, post: Post, to: Option<Owner>) {
    let a = &mut s.alliances[&id];
    if a.posts.get(&post).copied() == to {
        return;
    }
    a.posts.retain(|p, holder| *p != post && Some(*holder) != to);
    if let Some(to) = to {
        a.posts.insert(post, to);
        record(s, id, AllianceEvent { post: Some(post), ..AllianceEvent::new(Happening::Post).who(to) });
    }
}
