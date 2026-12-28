//! Where everything is: villages by id, by owner and by place, and everything on the road by home, by target and
//! by the moment it arrives. These answers are kept right as the world changes, so asking is always cheap.
use crate::kit::*;
use crate::state::{Movement, Village};
use serde::de::{Deserializer, MapAccess, Visitor};
use serde::ser::{SerializeMap, SerializeSeq};
use serde::{Deserialize, Serialize, Serializer};
use std::cell::RefCell;
use std::cmp::{Ordering, Reverse};
use std::collections::{BinaryHeap, HashMap};
use std::hash::BuildHasherDefault;
use std::ops::{Index, IndexMut};
use std::rc::Rc;

/// Something that is due at a moment.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Due(f64, u32);
impl Eq for Due {}
impl PartialOrd for Due {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Due {
    fn cmp(&self, o: &Self) -> Ordering {
        self.0.total_cmp(&o.0).then(self.1.cmp(&o.1))
    }
}

const NOWHERE: u32 = u32::MAX;
/// Tiles along the side of a square of the map in which villages are looked up.
const CELL: i32 = 10;

type Near = HashMap<(Vid, u64), Rc<[u32]>, BuildHasherDefault<Quick>>;

/// Every village, camp, shrine and oasis, in the order of the land.
#[derive(Clone, Default, Debug)]
pub struct Land {
    list: Vec<Village>,
    /// The place in `list` of each id.
    place: Vec<u32>,
    by_owner: Vec<Vec<Vid>>,
    settled: Vec<Vid>,
    oases: Map<Vid, Vec<Vid>>,
    shrines: Vec<Vid>,
    cells: Map<(i32, i32), Vec<u32>>,
    near: RefCell<Near>,
    /// When each village's next build is done. An entry is out of date when the village says otherwise.
    builds: Option<BinaryHeap<Reverse<Due>>>,
    /// By place: villages that may have changed since the screens last heard of them.
    touched: Vec<bool>,
}

impl Index<Vid> for Land {
    type Output = Village;
    #[inline]
    fn index(&self, id: Vid) -> &Village {
        &self.list[self.place[id.0 as usize] as usize]
    }
}
impl IndexMut<Vid> for Land {
    #[inline]
    fn index_mut(&mut self, id: Vid) -> &mut Village {
        let i = self.place[id.0 as usize] as usize;
        self.touched[i] = true;
        &mut self.list[i]
    }
}

/// The moment a village's next build is done, or never.
pub fn next_build_at(v: &Village) -> f64 {
    earliest(v.queue.iter().filter_map(|q| q.finish_at))
}

impl Land {
    pub fn new(list: Vec<Village>) -> Land {
        let mut land = Land { list, ..Land::default() };
        land.look();
        land
    }
    /// Puts the villages in this order and looks everything up afresh.
    pub fn arrange(&mut self, order: &[Vid]) {
        if !self.list.iter().map(|v| v.id).eq(order.iter().copied()) {
            let mut all: Map<Vid, Village> = std::mem::take(&mut self.list).into_iter().map(|v| (v.id, v)).collect();
            self.list = order.iter().filter_map(|id| all.swap_remove(id)).collect();
        }
        self.look();
    }
    fn look(&mut self) {
        self.place.clear();
        for (i, v) in self.list.iter().enumerate() {
            let id = v.id.0 as usize;
            if self.place.len() <= id {
                self.place.resize(id + 1, NOWHERE);
            }
            self.place[id] = i as u32;
        }
        self.touched = vec![true; self.list.len()];
        self.cells.clear();
        self.near.borrow_mut().clear();
        for (i, v) in self.list.iter().enumerate() {
            self.cells.entry((v.x.div_euclid(CELL), v.y.div_euclid(CELL))).or_default().push(i as u32);
        }
        self.shrines = self.list.iter().filter(|v| v.relic.is_some()).map(|v| v.id).collect();
        self.owners_changed();
        self.builds_changed();
    }
    /// A village changed hands, or an oasis its holder.
    pub fn owners_changed(&mut self) {
        self.by_owner.iter_mut().for_each(Vec::clear);
        self.settled.clear();
        self.oases.clear();
        for v in &self.list {
            let o = v.owner.0 as usize;
            if self.by_owner.len() <= o {
                self.by_owner.resize_with(o + 1, Vec::new);
            }
            self.by_owner[o].push(v.id);
            if v.owner != BARBARIAN {
                self.settled.push(v.id);
            }
            if let Some(holder) = v.oasis.as_ref().and_then(|o| o.holder) {
                self.oases.entry(holder).or_default().push(v.id);
            }
        }
    }
    /// A new village stands in the land.
    pub fn add(&mut self, v: Village) {
        self.list.push(v);
        self.look();
    }
    pub fn get(&self, id: Vid) -> Option<&Village> {
        let i = *self.place.get(id.0 as usize)?;
        self.list.get(i as usize)
    }
    pub fn iter(&self) -> std::slice::Iter<'_, Village> {
        self.list.iter()
    }
    /// The villages that may have changed since this was last asked.
    pub fn take_touched(&mut self) -> Vec<&Village> {
        let touched = std::mem::replace(&mut self.touched, vec![false; self.list.len()]);
        self.list.iter().zip(touched).filter(|(_, t)| *t).map(|(v, _)| v).collect()
    }
    pub fn iter_mut(&mut self) -> std::slice::IterMut<'_, Village> {
        self.touched.fill(true);
        self.list.iter_mut()
    }
    pub fn len(&self) -> usize {
        self.list.len()
    }
    pub fn is_empty(&self) -> bool {
        self.list.is_empty()
    }
    /// An owner's villages, in the order of the land.
    pub fn of(&self, owner: Owner) -> &[Vid] {
        self.by_owner.get(owner.0 as usize).map_or(&[], |l| l)
    }
    /// Every village of the player and the clans: the only ones that build and train.
    pub fn settled(&self) -> &[Vid] {
        &self.settled
    }
    /// The oases a village holds.
    pub fn oases_of(&self, holder: Vid) -> &[Vid] {
        self.oases.get(&holder).map_or(&[], |l| l)
    }
    /// The relic shrines, whoever holds them.
    pub fn shrines(&self) -> impl Iterator<Item = &Village> {
        self.shrines.iter().map(|id| &self[*id])
    }

    fn near_one(&self, from: Vid, range: f64) -> Rc<[u32]> {
        let key = (from, range.to_bits());
        if let Some(known) = self.near.borrow().get(&key) {
            return known.clone();
        }
        let (x, y) = (self[from].x, self[from].y);
        let cell = |at: f64| at.floor().div_euclid(CELL as f64) as i32;
        let mut out = Vec::new();
        for cy in cell(y as f64 - range)..=cell(y as f64 + range) {
            for cx in cell(x as f64 - range)..=cell(x as f64 + range) {
                let Some(here) = self.cells.get(&(cx, cy)) else { continue };
                out.extend(here.iter().filter(|i| {
                    let v = &self.list[**i as usize];
                    let (dx, dy) = ((v.x - x) as f64, (v.y - y) as f64);
                    dx * dx + dy * dy <= range * range
                }));
            }
        }
        out.sort_unstable();
        let out: Rc<[u32]> = out.into();
        self.near.borrow_mut().insert(key, out.clone());
        out
    }
    /// Everything within `range` tiles of any of these villages (themselves included), in the order of the land.
    pub fn near(&self, from: &[Vid], range: f64) -> Vec<Vid> {
        let ids = |places: &[u32]| places.iter().map(|i| self.list[*i as usize].id).collect();
        if let [one] = from {
            return ids(&self.near_one(*one, range));
        }
        let mut all: Vec<u32> = from.iter().flat_map(|v| self.near_one(*v, range).to_vec()).collect();
        all.sort_unstable();
        all.dedup();
        ids(&all)
    }

    /// Notes when a village's next build is done, after its queue changed.
    pub fn build_changed(&mut self, id: Vid) {
        let at = next_build_at(&self[id]);
        if let (Some(builds), true) = (&mut self.builds, at < f64::INFINITY) {
            builds.push(Reverse(Due(at, id.0)));
        }
    }
    /// Many queues changed at once: look at them all again.
    pub fn builds_changed(&mut self) {
        self.builds = None;
    }
    fn next_build(&mut self) -> Option<Due> {
        if self.builds.is_none() {
            let all = self.settled.iter().map(|id| Due(next_build_at(&self[*id]), id.0)).filter(|d| d.0 < f64::INFINITY);
            self.builds = Some(all.map(Reverse).collect());
        }
        while let Some(Reverse(due)) = self.builds.as_ref().and_then(|b| b.peek().copied()) {
            if next_build_at(&self[Vid(due.1)]) == due.0 {
                return Some(due);
            }
            self.builds.as_mut()?.pop();
        }
        None
    }
    /// The moment the next build is done anywhere.
    pub fn next_build_done(&mut self) -> f64 {
        self.next_build().map_or(f64::INFINITY, |d| d.0)
    }
    /// Villages with a build done by `time`, in the order of the land.
    pub fn built_by(&mut self, time: f64) -> Vec<Vid> {
        let mut out = Vec::new();
        while let Some(due) = self.next_build().filter(|d| d.0 <= time) {
            self.builds.as_mut().map(BinaryHeap::pop);
            out.push(Vid(due.1));
        }
        out.sort_unstable_by_key(|id| self.place[id.0 as usize]);
        out.dedup();
        out
    }
}
impl PartialEq for Land {
    fn eq(&self, o: &Self) -> bool {
        self.list == o.list
    }
}
impl Serialize for Land {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut m = s.serialize_map(Some(self.list.len()))?;
        for v in &self.list {
            m.serialize_entry(&v.id, v)?;
        }
        m.end()
    }
}
struct LandVisitor;
impl<'de> Visitor<'de> for LandVisitor {
    type Value = Land;
    fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        f.write_str("villages by id")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<Land, A::Error> {
        let mut land = Land::default();
        while let Some((_, v)) = a.next_entry::<Vid, Village>()? {
            land.list.push(v);
        }
        Ok(land)
    }
}
impl<'de> Deserialize<'de> for Land {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        d.deserialize_map(LandVisitor)
    }
}

/// Everything on the move, in the order it set out. Each movement keeps its place on the road until the road is tidied.
#[derive(Clone, Default, Debug)]
pub struct Road {
    all: Vec<Option<Rc<Movement>>>,
    gone: usize,
    by_home: Vec<Vec<u32>>,
    by_target: Vec<Vec<u32>>,
    arrivals: BinaryHeap<Reverse<Due>>,
}
fn note(list: &mut Vec<Vec<u32>>, id: Vid, i: u32) {
    if list.len() <= id.0 as usize {
        list.resize_with(id.0 as usize + 1, Vec::new);
    }
    list[id.0 as usize].push(i);
}
impl Road {
    pub fn new(all: impl Iterator<Item = Rc<Movement>>) -> Road {
        let mut road = Road::default();
        all.for_each(|m| road.add(m));
        road
    }
    fn add(&mut self, m: Rc<Movement>) {
        let i = self.all.len() as u32;
        note(&mut self.by_home, m.home_id, i);
        note(&mut self.by_target, m.to_id, i);
        self.arrivals.push(Reverse(Due(m.arrive_at, i)));
        self.all.push(Some(m));
    }
    pub fn push(&mut self, m: Movement) {
        self.add(Rc::new(m));
    }
    /// Closes the gaps left by what has arrived. Places change.
    pub fn tidy(&mut self) {
        if self.gone * 2 > self.all.len() {
            self.renew(|m| m);
        }
    }
    /// Replaces every movement; places change.
    pub fn renew(&mut self, f: impl FnMut(Rc<Movement>) -> Rc<Movement>) {
        *self = Road::new(std::mem::take(&mut self.all).into_iter().flatten().map(f));
    }
    pub fn len(&self) -> usize {
        self.all.len() - self.gone
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    pub fn iter(&self) -> impl Iterator<Item = &Rc<Movement>> {
        self.all.iter().flatten()
    }
    /// Everything with its place.
    pub fn places(&self) -> impl Iterator<Item = (usize, &Rc<Movement>)> {
        self.all.iter().enumerate().filter_map(|(i, m)| Some((i, m.as_ref()?)))
    }
    fn list<'a>(&'a self, list: &'a [Vec<u32>], id: Vid) -> impl DoubleEndedIterator<Item = &'a Movement> + Clone {
        list.get(id.0 as usize).map_or(&[][..], |l| l).iter().filter_map(|i| self.all[*i as usize].as_deref())
    }
    /// Everything that belongs to a village: armies, scouts, merchants, on the way out or back.
    pub fn from(&self, home: Vid) -> impl DoubleEndedIterator<Item = &Movement> + Clone {
        self.list(&self.by_home, home)
    }
    /// Everything on its way to a village, its own returning troops and carts included.
    pub fn to(&self, target: Vid) -> impl DoubleEndedIterator<Item = &Movement> + Clone {
        self.list(&self.by_target, target)
    }
    /// The places of everything on its way to a village.
    pub fn places_to(&self, target: Vid) -> Vec<usize> {
        self.by_target.get(target.0 as usize).map_or(vec![], |l| l.iter().map(|i| *i as usize).collect())
    }
    pub fn places_from(&self, home: Vid) -> Vec<usize> {
        self.by_home.get(home.0 as usize).map_or(vec![], |l| l.iter().map(|i| *i as usize).collect())
    }
    pub fn at(&self, place: usize) -> Option<&Rc<Movement>> {
        self.all.get(place)?.as_ref()
    }
    /// To change what is carried or known, never where it goes or when it arrives.
    pub fn at_mut(&mut self, place: usize) -> Option<&mut Movement> {
        self.all.get_mut(place)?.as_mut().map(Rc::make_mut)
    }
    pub fn take(&mut self, place: usize) -> Option<Rc<Movement>> {
        let m = self.all.get_mut(place)?.take()?;
        self.gone += 1;
        for (list, id) in [(&mut self.by_home, m.home_id), (&mut self.by_target, m.to_id)] {
            list[id.0 as usize].retain(|i| *i as usize != place);
        }
        Some(m)
    }
    /// Gives a movement a new home, in the same place on the road.
    pub fn rehome(&mut self, place: usize, change: impl FnOnce(&mut Movement)) {
        let Some(m) = self.all.get_mut(place).and_then(Option::as_mut) else { return };
        let was = (m.home_id, m.to_id);
        change(Rc::make_mut(m));
        let now = (m.home_id, m.to_id);
        for (list, was, now) in [(&mut self.by_home, was.0, now.0), (&mut self.by_target, was.1, now.1)] {
            if was != now {
                list[was.0 as usize].retain(|i| *i as usize != place);
                note(list, now, place as u32);
                list[now.0 as usize].sort_unstable();
            }
        }
    }
    /// The moment the next army, scout or merchant arrives anywhere.
    pub fn next_arrival(&mut self) -> f64 {
        while let Some(Reverse(due)) = self.arrivals.peek() {
            if self.all[due.1 as usize].is_some() {
                return due.0;
            }
            self.arrivals.pop();
        }
        f64::INFINITY
    }
    /// The places of everything that has arrived by `time`. It is still on the road until taken off it.
    pub fn arrived(&mut self, time: f64) -> Vec<usize> {
        let mut out = Vec::new();
        while self.next_arrival() <= time {
            out.extend(self.arrivals.pop().map(|Reverse(due)| due.1 as usize));
        }
        out
    }
}
impl PartialEq for Road {
    fn eq(&self, o: &Self) -> bool {
        self.iter().eq(o.iter())
    }
}
impl Serialize for Road {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let mut seq = s.serialize_seq(Some(self.len()))?;
        for m in self.iter() {
            seq.serialize_element(m)?;
        }
        seq.end()
    }
}
impl<'de> Deserialize<'de> for Road {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        Ok(Road::new(Vec::<Rc<Movement>>::deserialize(d)?.into_iter()))
    }
}
