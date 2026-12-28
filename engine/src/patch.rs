//! What has changed since the screens last heard of the world. Records that never change once written (reports, log
//! lines, marches, history points) are told apart by where they are kept: the same place means the same record.
use crate::bridge::write_json;
use crate::kit::*;
use crate::state::*;
use serde::Serialize;
use std::collections::HashMap;
use std::rc::Rc;

/// The world as the screens know it.
#[derive(Default)]
pub struct Known {
    /// Small parts, as text.
    parts: HashMap<&'static str, Vec<u8>>,
    order: Vec<Vid>,
    terrain: Option<Rc<str>>,
    explored: Option<Rc<str>>,
    movements: Vec<Rc<Movement>>,
    reports: Vec<Rc<Report>>,
    log: Vec<Rc<GameEvent>>,
    world_history: Vec<Rc<WorldPoint>>,
    clan_history: Map<Owner, Vec<Rc<ClanPoint>>>,
    intel: Map<Vid, Rc<Intel>>,
    villages: HashMap<Vid, Village>,
    tribes: HashMap<Owner, Tribe>,
}

/// A JSON object written piece by piece.
struct Object<'a>(&'a mut Vec<u8>);
impl<'a> Object<'a> {
    fn open(out: &'a mut Vec<u8>) -> Self {
        out.push(b'{');
        Object(out)
    }
    fn key(&mut self, key: &(impl Serialize + ?Sized)) -> &mut Vec<u8> {
        if self.0.last() != Some(&b'{') {
            self.0.push(b',');
        }
        write_json(self.0, key);
        self.0.push(b':');
        self.0
    }
    fn close(self) {
        self.0.push(b'}');
    }
}

/// Writes the fields that differ from the known ones (null: there is none any more), and takes them over. Every
/// field has to be named, so none can be forgotten.
macro_rules! differences {
    ($type:ident, $known:expr, $now:expr, $out:expr, [$($key:literal: $field:ident),* $(,)?], [$($rest:ident),*]) => {{
        let $type { $($field,)* $($rest: _),* } = $now;
        $(if $known.$field != *$field {
            write_json($out.key($key), $field);
            $known.$field.clone_from($field);
        })*
    }};
}
fn tell_village(known: &mut Village, now: &Village, out: &mut Object) {
    differences!(Village, known, now, out, [
        "name": name, "owner": owner, "x": x, "y": y, "resources": resources, "fields": fields, "buildings": buildings, "queue": queue, "troops": troops,
        "training": training, "trainProgress": train_progress, "loyalty": loyalty, "unrestUntil": unrest_until, "exchangeUsed": exchange_used,
        "settledAt": settled_at, "traits": traits, "doctrine": doctrine, "guests": guests, "abroad": abroad, "wrathAt": wrath_at, "relic": relic,
        "oasis": oasis, "barbarian": barbarian,
    ], [id]);
}
fn tell_tribe(known: &mut Tribe, now: &Tribe, out: &mut Object) {
    differences!(Tribe, known, now, out, [
        "name": name, "chieftain": chieftain, "color": color, "personality": personality, "culture": culture, "attitude": attitude, "lastProposal": last_proposal,
        "alliance": alliance, "refusedAt": refused_at, "fallen": fallen, "restarts": restarts, "restartedAt": restarted_at,
    ], [id, ai]);
    match (&mut known.ai, &now.ai) {
        (Some(was), Some(plan)) => {
            if was != plan {
                let mut ai = Object::open(out.key("ai"));
                differences!(ClanPlan, was, plan, ai, [
                    "phase": phase, "plannedAt": planned_at, "roles": roles, "sightings": sightings, "farms": farms, "operation": operation, "loans": loans,
                    "turnedDown": turned_down, "attackedBy": attacked_by,
                ], []);
                ai.close();
            }
        }
        (None, None) => (),
        (was, plan) => {
            write_json(out.key("ai"), plan);
            was.clone_from(plan);
        }
    }
}

/// A list, told as pieces of the old one ([from, count]) and new records. None when nothing changed.
fn list<T: Serialize>(known: &mut Vec<Rc<T>>, now: Vec<Rc<T>>) -> Option<Vec<u8>> {
    if known.len() == now.len() && known.iter().zip(&now).all(|(a, b)| Rc::ptr_eq(a, b)) {
        return None;
    }
    let mut out = Vec::new();
    let places: HashMap<*const T, usize> = known.iter().enumerate().map(|(i, r)| (Rc::as_ptr(r), i)).collect();
    let mut pieces: Vec<(usize, usize)> = Vec::new();
    out.push(b'[');
    let tell = |out: &mut Vec<u8>, piece: &dyn Fn(&mut Vec<u8>)| {
        if out.len() > 1 {
            out.push(b',');
        }
        piece(out);
    };
    for r in &now {
        let place = places.get(&Rc::as_ptr(r)).copied();
        if let (Some(i), Some((from, n))) = (place, pieces.last_mut())
            && i == *from + *n
        {
            *n += 1;
            continue;
        }
        if let Some(done) = pieces.pop() {
            tell(&mut out, &|out| write_json(out, &done));
        }
        match place {
            Some(i) => pieces.push((i, 1)),
            None => tell(&mut out, &|out| write_json(out, &**r)),
        }
    }
    if let Some(done) = pieces.pop() {
        tell(&mut out, &|out| write_json(out, &done));
    }
    out.push(b']');
    *known = now;
    Some(out)
}

impl Known {
    /// Everything as it is now, with nothing left to tell.
    pub fn of(s: &mut State) -> Known {
        let mut known = Known::default();
        known.changes(s, &mut Vec::new());
        // Also those nobody has touched yet: later only the differences are told.
        known.villages = s.villages.iter().map(|v| (v.id, v.clone())).collect();
        known.tribes = s.tribes.values().map(|t| (t.id, t.clone())).collect();
        known
    }
    /// Writes what changed, and remembers it as told.
    pub fn changes(&mut self, s: &mut State, out: &mut Vec<u8>) {
        let mut all = Object::open(out);

        // Small parts: null means there is none (any more).
        let mut parts = Object::open(all.key("parts"));
        macro_rules! parts {
            ($($key:literal: $value:expr),* $(,)?) => {$({
                let mut text = Vec::new();
                write_json(&mut text, &$value);
                let none = text == b"null" && !self.parts.contains_key($key);
                if !none && self.parts.get($key) != Some(&text) {
                    parts.key($key).extend_from_slice(&text);
                    self.parts.insert($key, text);
                }
            })*};
        }
        let yes = |b: bool| b.then_some(true);
        parts! {
            "version": s.version, "gameId": s.game_id, "ironman": s.ironman, "observer": yes(s.observer), "clanTotals": s.clan_totals, "seed": s.seed, "rngState": s.rng_state,
            "time": s.time, "speed": s.speed, "realAt": s.real_at, "paused": yes(s.paused), "nextId": s.next_id, "difficulty": s.difficulty, "tribeOrder": s.tribe_order,
            "pacts": s.pacts, "warlord": s.warlord, "culture": s.culture, "relicRace": s.relic_race, "dominion": s.dominion, "alliances": s.alliances,
            "playerAlliance": s.player_alliance, "safeUntil": s.safe_until, "quests": s.quests, "outcome": s.outcome, "playOn": yes(s.play_on), "research": s.research, "stats": s.stats,
        }
        if self.order != s.village_order {
            write_json(parts.key("villageOrder"), &s.village_order);
            self.order.clone_from(&s.village_order);
        }
        parts.close();

        let same = |known: &Option<Rc<str>>, now: &Rc<str>| known.as_ref().is_some_and(|k| Rc::ptr_eq(k, now));
        let (terrain, explored) = (same(&self.terrain, &s.world.terrain), same(&self.explored, &s.world.explored));
        if !terrain {
            write_json(all.key("world"), &s.world);
        } else if !explored {
            let mut world = Object::open(all.key("world"));
            write_json(world.key("explored"), &s.world.explored);
            world.close();
        }
        self.terrain = Some(s.world.terrain.clone());
        self.explored = Some(s.world.explored.clone());

        let villages = s.villages.take_touched();
        if !villages.is_empty() {
            let mut m = Object::open(all.key("villages"));
            for v in villages {
                match self.villages.get_mut(&v.id) {
                    Some(known) if known == v => (),
                    Some(known) => {
                        let mut fields = Object::open(m.key(&v.id));
                        tell_village(known, v, &mut fields);
                        fields.close();
                    }
                    None => {
                        write_json(m.key(&v.id), v);
                        self.villages.insert(v.id, v.clone());
                    }
                }
            }
            m.close();
        }
        let tribes = s.tribes.take_touched();
        if !tribes.is_empty() {
            let mut m = Object::open(all.key("tribes"));
            for t in tribes {
                match self.tribes.get_mut(&t.id) {
                    Some(known) if known == t => (),
                    Some(known) => {
                        let mut fields = Object::open(m.key(&t.id));
                        tell_tribe(known, t, &mut fields);
                        fields.close();
                    }
                    None => {
                        write_json(m.key(&t.id), t);
                        self.tribes.insert(t.id, t.clone());
                    }
                }
            }
            m.close();
        }
        if s.intel.len() != self.intel.len() || s.intel.iter().any(|(id, i)| !self.intel.get(id).is_some_and(|k| Rc::ptr_eq(k, i))) {
            let mut m = Object::open(all.key("intel"));
            for (id, i) in &s.intel {
                if !self.intel.get(id).is_some_and(|k| Rc::ptr_eq(k, i)) {
                    write_json(m.key(id), i);
                }
            }
            for id in self.intel.keys().filter(|id| !s.intel.contains_key(*id)) {
                write_json(m.key(id), &());
            }
            m.close();
            self.intel.clone_from(&s.intel);
        }
        let mut tell = |key: &str, text: Option<Vec<u8>>| {
            if let Some(text) = text {
                all.key(key).extend_from_slice(&text);
            }
        };
        tell("movements", list(&mut self.movements, s.movements.iter().cloned().collect()));
        tell("reports", list(&mut self.reports, s.reports.clone()));
        tell("log", list(&mut self.log, s.log.clone()));
        tell("worldHistory", s.world_history.as_ref().and_then(|points| list(&mut self.world_history, points.clone())));
        if let Some(clans) = &s.clan_history {
            let told: Vec<_> = clans.iter().filter_map(|(id, points)| Some((id, list(self.clan_history.entry(*id).or_default(), points.clone())?))).collect();
            if !told.is_empty() {
                let mut m = Object::open(all.key("clanHistory"));
                told.iter().for_each(|(id, text)| m.key(id).extend_from_slice(text));
                m.close();
            }
        }
        all.close();
    }
}
