//! Small tools the rules are written with: named ids, tables by id, amounts of goods and troops, ordered maps,
//! and the few places where a number must behave exactly as it does in JavaScript (saves are shared with it).
use crate::data::{Resource, Unit};
use serde::de::{self, DeserializeOwned, Deserializer, MapAccess, Visitor};
use serde::ser::SerializeMap;
use serde::{Deserialize, Serialize, Serializer};
use std::cell::RefCell;
use std::collections::HashMap;
use std::fmt;
use std::hash::{BuildHasherDefault, Hasher};
use std::marker::PhantomData;
use std::ops::{Index, IndexMut};

// ---------- ids ----------

/// One of a fixed list of things that the saves call by name.
pub trait Id: Copy + 'static {
    const ALL: &'static [Self];
    fn i(self) -> usize;
    fn id(self) -> &'static str;
    fn named(s: &str) -> Option<Self> {
        Self::ALL.iter().copied().find(|x| x.id() == s)
    }
}

macro_rules! ids {
    ($name:ident: $($variant:ident = $id:literal),* $(,)?) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
        pub enum $name { $($variant),* }
        impl crate::kit::Id for $name {
            const ALL: &'static [Self] = &[$($name::$variant),*];
            #[inline]
            fn i(self) -> usize { self as usize }
            fn id(self) -> &'static str { match self { $($name::$variant => $id),* } }
        }
        impl serde::Serialize for $name {
            fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { s.serialize_str(crate::kit::Id::id(*self)) }
        }
        impl<'de> serde::Deserialize<'de> for $name {
            fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> { crate::kit::de_id(d) }
        }
    };
}
pub(crate) use ids;

struct StrVisitor<T, F>(F, PhantomData<T>);
impl<T, F: Fn(&str) -> Option<T>> Visitor<'_> for StrVisitor<T, F> {
    type Value = T;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "a known {}", std::any::type_name::<T>().rsplit("::").next().unwrap_or("name"))
    }
    fn visit_str<E: de::Error>(self, s: &str) -> Result<T, E> {
        (self.0)(s).ok_or_else(|| E::invalid_value(de::Unexpected::Str(s), &self))
    }
}
/// Reads a value written as a string.
pub fn de_str<'de, D: Deserializer<'de>, T>(d: D, f: impl Fn(&str) -> Option<T>) -> Result<T, D::Error> {
    d.deserialize_str(StrVisitor(f, PhantomData))
}
pub fn de_id<'de, D: Deserializer<'de>, T: Id>(d: D) -> Result<T, D::Error> {
    de_str(d, T::named)
}

// ---------- tables ----------

/// A value for every id of a kind.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Table<K, T, const N: usize>(pub [T; N], pub PhantomData<K>);
impl<K, T, const N: usize> Table<K, T, N> {
    pub const fn of(values: [T; N]) -> Self {
        Table(values, PhantomData)
    }
}
impl<K, T: Default, const N: usize> Default for Table<K, T, N> {
    fn default() -> Self {
        Table(std::array::from_fn(|_| T::default()), PhantomData)
    }
}
impl<K: Id, T, const N: usize> Index<K> for Table<K, T, N> {
    type Output = T;
    #[inline]
    fn index(&self, k: K) -> &T {
        &self.0[k.i()]
    }
}
impl<K: Id, T, const N: usize> IndexMut<K> for Table<K, T, N> {
    #[inline]
    fn index_mut(&mut self, k: K) -> &mut T {
        &mut self.0[k.i()]
    }
}

fn ser_record<K: Id, T: Serialize, S: Serializer>(values: &[T], s: S) -> Result<S::Ok, S::Error> {
    let mut m = s.serialize_map(Some(values.len()))?;
    for (k, v) in K::ALL.iter().zip(values) {
        m.serialize_entry(k.id(), v)?;
    }
    m.end()
}
struct RecordVisitor<K, T, const N: usize>(PhantomData<(K, T)>);
impl<'de, K: Id, T: DeserializeOwned + Default, const N: usize> Visitor<'de> for RecordVisitor<K, T, N> {
    type Value = [T; N];
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("a record")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<[T; N], A::Error> {
        let mut out: [T; N] = std::array::from_fn(|_| T::default());
        while let Some(k) = a.next_key::<std::borrow::Cow<str>>()? {
            // What is missing is nothing; what is unknown is left out.
            match K::named(&k) {
                Some(k) => out[k.i()] = a.next_value()?,
                None => drop(a.next_value::<de::IgnoredAny>()?),
            }
        }
        Ok(out)
    }
}
fn de_record<'de, D: Deserializer<'de>, K: Id, T: DeserializeOwned + Default, const N: usize>(d: D) -> Result<[T; N], D::Error> {
    d.deserialize_map(RecordVisitor::<K, T, N>(PhantomData))
}
impl<K: Id, T: Serialize, const N: usize> Serialize for Table<K, T, N> {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        ser_record::<K, T, S>(&self.0, s)
    }
}
impl<'de, K: Id, T: DeserializeOwned + Default, const N: usize> Deserialize<'de> for Table<K, T, N> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        de_record::<D, K, T, N>(d).map(Table::of)
    }
}

/// An amount of each resource: wood, clay, iron, grain.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Res(pub [f64; 4]);
/// A number of each kind of unit.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Units(pub [f64; Unit::ALL.len()]);

macro_rules! amounts {
    ($name:ident, $key:ident) => {
        impl Index<$key> for $name {
            type Output = f64;
            #[inline]
            fn index(&self, k: $key) -> &f64 {
                &self.0[k as usize]
            }
        }
        impl IndexMut<$key> for $name {
            #[inline]
            fn index_mut(&mut self, k: $key) -> &mut f64 {
                &mut self.0[k as usize]
            }
        }
        impl $name {
            pub const NONE: $name = $name([0.0; $key::ALL.len()]);
            #[inline]
            pub fn map(self, f: impl Fn(f64) -> f64) -> Self {
                $name(self.0.map(f))
            }
            #[inline]
            pub fn plus(&self, b: &Self) -> Self {
                $name(std::array::from_fn(|i| self.0[i] + b.0[i]))
            }
            #[inline]
            pub fn minus(&self, b: &Self) -> Self {
                $name(std::array::from_fn(|i| self.0[i] - b.0[i]))
            }
            /// At least as much of everything.
            #[inline]
            pub fn covers(&self, need: &Self) -> bool {
                self.0.iter().zip(&need.0).all(|(have, need)| have >= need)
            }
            #[inline]
            pub fn sum(&self) -> f64 {
                self.0.iter().sum()
            }
        }
        impl Serialize for $name {
            fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                ser_record::<$key, f64, S>(&self.0, s)
            }
        }
        impl<'de> Deserialize<'de> for $name {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                de_record::<D, $key, f64, { $key::ALL.len() }>(d).map($name)
            }
        }
    };
}
amounts!(Res, Resource);
amounts!(Units, Unit);

// ---------- maps ----------

/// A quick hash for small keys (nothing here faces an attacker).
#[derive(Default)]
pub struct Quick(u64);
impl Hasher for Quick {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for b in bytes {
            self.write_u64(*b as u64);
        }
    }
    fn write_u64(&mut self, x: u64) {
        self.0 = (self.0.rotate_left(5) ^ x).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
    fn write_u8(&mut self, x: u8) {
        self.write_u64(x as u64);
    }
    fn write_u16(&mut self, x: u16) {
        self.write_u64(x as u64);
    }
    fn write_u32(&mut self, x: u32) {
        self.write_u64(x as u64);
    }
    fn write_usize(&mut self, x: usize) {
        self.write_u64(x as u64);
    }
    fn write_isize(&mut self, x: isize) {
        self.write_u64(x as u64);
    }
}
/// A map that remembers the order things came in, like an object in a save.
pub type Map<K, V> = indexmap::IndexMap<K, V, BuildHasherDefault<Quick>>;
pub type Set<K> = indexmap::IndexSet<K, BuildHasherDefault<Quick>>;

// ---------- names ----------

thread_local! {
    static NAMES: RefCell<(Vec<&'static str>, HashMap<&'static str, u32>)> = RefCell::default();
}
fn intern(s: &str) -> u32 {
    NAMES.with_borrow_mut(|(list, known)| {
        if let Some(i) = known.get(s) {
            return *i;
        }
        let name: &'static str = Box::leak(s.into());
        list.push(name);
        known.insert(name, list.len() as u32 - 1);
        list.len() as u32 - 1
    })
}
fn name_of(i: u32) -> &'static str {
    NAMES.with_borrow(|(list, _)| list[i as usize])
}

/// The id of a village, camp, shrine or oasis ("v1", "c3", "b12", "o4"). Every name is kept once and called by number.
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Vid(pub u32);
impl Vid {
    pub fn new(s: &str) -> Vid {
        Vid(intern(s))
    }
}

/// A letter and a number: movements ("m12") and reports ("r7"). Anything else is kept by name (letter 0).
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub struct Key(u8, u32);
impl Key {
    pub fn new(letter: char, n: f64) -> Key {
        Key(letter as u8, n as u32)
    }
    pub fn n(self) -> u32 {
        self.1
    }
    fn parse(s: &str) -> Key {
        let n = s.get(1..).and_then(|t| t.parse::<u32>().ok().filter(|n| n.to_string() == t));
        match n {
            Some(n) if s.as_bytes()[0].is_ascii_alphabetic() => Key(s.as_bytes()[0], n),
            _ => Key(0, intern(s)),
        }
    }
}

/// The player, the barbarians, or a clan.
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Owner(pub u16);
pub const PLAYER: Owner = Owner(0);
pub const BARBARIAN: Owner = Owner(1);
impl Owner {
    pub fn clan(n: usize) -> Owner {
        Owner(n as u16 + 2)
    }
    /// The number of a clan ("t3" is 3).
    pub fn n(self) -> usize {
        self.0 as usize - 2
    }
    #[inline]
    pub fn is_clan(self) -> bool {
        self.0 > 1
    }
    fn parse(s: &str) -> Option<Owner> {
        match s {
            "player" => Some(PLAYER),
            "barbarian" => Some(BARBARIAN),
            _ => s.strip_prefix('t')?.parse().ok().map(Owner::clan),
        }
    }
}

/// An alliance ("a12").
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Aid(pub u32);

/// Who wins or loses together: an alliance, or an owner that stands alone.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub enum Side {
    Owner(Owner),
    Alliance(Aid),
}
impl From<Owner> for Side {
    fn from(o: Owner) -> Side {
        Side::Owner(o)
    }
}
impl From<Aid> for Side {
    fn from(a: Aid) -> Side {
        Side::Alliance(a)
    }
}

impl fmt::Display for Vid {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(name_of(self.0))
    }
}
impl fmt::Display for Key {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        if self.0 == 0 { f.write_str(name_of(self.1)) } else { write!(f, "{}{}", self.0 as char, self.1) }
    }
}
impl fmt::Display for Owner {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match *self {
            PLAYER => f.write_str("player"),
            BARBARIAN => f.write_str("barbarian"),
            o => write!(f, "t{}", o.n()),
        }
    }
}
impl fmt::Display for Aid {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        write!(f, "a{}", self.0)
    }
}
impl fmt::Display for Side {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Side::Owner(o) => o.fmt(f),
            Side::Alliance(a) => a.fmt(f),
        }
    }
}
fn alliance_id(s: &str) -> Option<Aid> {
    s.strip_prefix('a')?.parse().ok().map(Aid)
}
macro_rules! as_text {
    ($($t:ident: $parse:expr),*) => { $(
        impl fmt::Debug for $t {
            fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result { fmt::Display::fmt(self, f) }
        }
        impl Serialize for $t {
            fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> { s.collect_str(self) }
        }
        impl<'de> Deserialize<'de> for $t {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> { de_str(d, $parse) }
        }
    )* };
}
as_text!(
    Vid: |s| Some(Vid::new(s)),
    Key: |s| Some(Key::parse(s)),
    Owner: Owner::parse,
    Aid: alliance_id,
    Side: |s| alliance_id(s).map(Side::Alliance).or_else(|| Owner::parse(s).map(Side::Owner))
);

// ---------- numbers and texts as JavaScript has them ----------

/// Halves go up.
#[inline]
pub fn round(x: f64) -> f64 {
    let down = x.floor();
    if x - down >= 0.5 { down + 1.0 } else { down }
}
/// The length of a vector, the way V8 works it out.
pub fn hypot(a: f64, b: f64) -> f64 {
    let (a, b) = (a.abs(), b.abs());
    let max = a.max(b);
    if max == 0.0 {
        return 0.0;
    }
    let (mut sum, mut lost) = (0.0, 0.0);
    for x in [a, b] {
        let n = x / max;
        let add = n * n - lost;
        let next = sum + add;
        lost = (next - sum) - add;
        sum = next;
    }
    sum.sqrt() * max
}
/// One digit after the point; a tie goes up.
pub fn fixed1(x: f64) -> String {
    let quarter = x * 4.0;
    let tie = quarter.fract() == 0.0 && quarter.rem_euclid(2.0) == 1.0;
    format!("{:.1}", if tie { (x * 10.0).ceil() / 10.0 } else { x })
}
#[cfg(not(feature = "classic"))]
mod powers {
    pub fn pow(x: f64, y: f64) -> f64 {
        x.powf(y)
    }
    /// To the power of one and a half: how a stronger side's losses fall in a battle.
    #[inline]
    pub fn pow15(x: f64) -> f64 {
        x * x.sqrt()
    }
}
/// JavaScript's own power function, so that this engine can be compared with the first one to the last digit.
#[cfg(feature = "classic")]
mod powers {
    #[link(wasm_import_module = "js")]
    unsafe extern "C" {
        #[link_name = "pow"]
        safe fn js_pow(x: f64, y: f64) -> f64;
    }
    pub fn pow(x: f64, y: f64) -> f64 {
        js_pow(x, y)
    }
    pub fn pow15(x: f64) -> f64 {
        js_pow(x, 1.5)
    }
}
pub use powers::{pow, pow15};
/// The first `n` UTF-16 units of a text.
pub fn head(s: &str, n: usize) -> String {
    let mut left = n;
    s.chars()
        .take_while(|c| {
            c.len_utf16() <= left && {
                left -= c.len_utf16();
                true
            }
        })
        .collect()
}
/// The earliest of some moments; never, when there are none.
pub fn earliest(times: impl Iterator<Item = f64>) -> f64 {
    times.fold(f64::INFINITY, f64::min)
}
/// The first of the items with the smallest value.
pub fn least_by<T>(items: impl Iterator<Item = T>, value: impl Fn(&T) -> f64) -> Option<T> {
    let mut best: Option<(T, f64)> = None;
    for x in items {
        let n = value(&x);
        if best.as_ref().is_none_or(|(_, least)| n < *least) {
            best = Some((x, n));
        }
    }
    best.map(|(x, _)| x)
}
/// Orders numbers from small to big (nothing here is ever NaN).
pub fn by(a: f64, b: f64) -> std::cmp::Ordering {
    a.partial_cmp(&b).unwrap_or(std::cmp::Ordering::Equal)
}
