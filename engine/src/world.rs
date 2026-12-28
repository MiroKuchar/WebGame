//! Time, chance and the map: the random generator, the calendar, seasons, terrain, distances and marches.
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use std::borrow::Cow;

/// Why something is not allowed, in the words shown to the player.
pub type Why = Cow<'static, str>;
pub type Check = Result<(), Why>;
/// Writes a check as the screens read it: { ok: true }, or { ok: false, reason }.
pub fn said<S: serde::Serializer>(check: &Check, s: S) -> Result<S::Ok, S::Error> {
    use serde::ser::SerializeMap;
    let mut m = s.serialize_map(None)?;
    m.serialize_entry("ok", &check.is_ok())?;
    if let Err(why) = check {
        m.serialize_entry("reason", why)?;
    }
    m.end()
}

/// Chance (mulberry32). Its state is kept in the save, so a game follows from its seed and its actions.
#[derive(Clone, Copy)]
pub struct Rng(pub u32);
impl Rng {
    /// In [0, 1).
    #[inline]
    #[allow(clippy::should_implement_trait)]
    pub fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        (t ^ (t >> 14)) as f64 / 4_294_967_296.0
    }
    /// A whole number from `min` to `max`, both included.
    pub fn int(&mut self, min: f64, max: f64) -> f64 {
        min + (self.next() * (max - min + 1.0)).floor()
    }
    pub fn pick<'a, T>(&mut self, items: &'a [T]) -> &'a T {
        &items[(self.next() * items.len() as f64).floor() as usize]
    }
    /// Between two numbers.
    pub fn between(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.next()
    }
}
/// Chance of its own for a forecast, which must not disturb the game's.
pub fn fork_seed(state: u32, salt: u32) -> u32 {
    Rng(state ^ salt.wrapping_add(1).wrapping_mul(0x9e37_79b1)).int(0.0, u32::MAX as f64) as u32
}

// ---------- the calendar ----------

/// "day 3, 14:20".
pub fn when_text(at: f64) -> String {
    let at = at.max(0.0);
    let minutes = ((at % HOURS_PER_DAY) * 60.0 + 1e-6).floor();
    format!("day {}, {:02}:{:02}", (at / HOURS_PER_DAY).floor() + 1.0, (minutes / 60.0).floor(), minutes % 60.0)
}
/// A span of game hours in words: "45 min", "3 h", "2 days 4 h".
pub fn hours_text(hours: f64) -> String {
    if !hours.is_finite() {
        return "–".into();
    }
    let m = round(hours * 60.0);
    if m < 60.0 {
        return format!("{} min", m.max(1.0));
    }
    let h = round(hours);
    if h < 48.0 {
        return if m % 60.0 != 0.0 && h < 10.0 { format!("{} h {} min", (m / 60.0).floor(), m % 60.0) } else { format!("{h} h") };
    }
    let d = (h / 24.0).floor();
    if h % 24.0 != 0.0 { format!("{d} days {} h", h % 24.0) } else { format!("{d} days") }
}

fn season(time: f64) -> usize {
    (time.max(0.0) / SEASON_HOURS).floor() as usize % 4
}
pub fn season_production(time: f64) -> &'static Res {
    &SEASON_PRODUCTION[season(time)]
}
/// Extra hours on the road for anything that sets out now.
pub fn season_travel(time: f64) -> f64 {
    SEASON_TRAVEL[season(time)]
}

// ---------- the map ----------

pub trait Spot {
    fn spot(&self) -> (i32, i32);
}
impl Spot for Village {
    #[inline]
    fn spot(&self) -> (i32, i32) {
        (self.x, self.y)
    }
}
impl Spot for (i32, i32) {
    fn spot(&self) -> (i32, i32) {
        *self
    }
}
#[inline]
pub fn distance(a: &impl Spot, b: &impl Spot) -> f64 {
    let ((ax, ay), (bx, by)) = (a.spot(), b.spot());
    let (dx, dy) = ((ax - bx) as f64, (ay - by) as f64);
    (dx * dx + dy * dy).sqrt()
}

impl World {
    pub fn tile(&self, x: i32, y: i32) -> u8 {
        self.terrain.as_bytes()[(y * self.width + x) as usize]
    }
    /// Land that can be lived on: no water, no rock.
    pub fn passable(&self, x: i32, y: i32) -> bool {
        !matches!(self.tile(x, y), b'l' | b'm')
    }
    pub fn is_explored(&self, x: i32, y: i32) -> bool {
        self.explored.as_bytes()[(y * self.width + x) as usize] == b'1'
    }
    /// Marks the tiles within a radius as explored.
    pub fn reveal(&mut self, cx: i32, cy: i32, radius: i32) {
        let mut tiles: Option<Vec<u8>> = None;
        for y in (cy - radius).max(0)..=(cy + radius).min(self.height - 1) {
            for x in (cx - radius).max(0)..=(cx + radius).min(self.width - 1) {
                let (dx, dy) = (x - cx, y - cy);
                if dx * dx + dy * dy <= radius * radius && !self.is_explored(x, y) {
                    tiles.get_or_insert_with(|| self.explored.as_bytes().to_vec())[(y * self.width + x) as usize] = b'1';
                }
            }
        }
        if let Some(t) = tiles.and_then(|t| String::from_utf8(t).ok()) {
            self.explored = t.into();
        }
    }
}

/// No march is shorter than this (at 1× marching): three minutes to muster and set out.
pub const MIN_MARCH_HOURS: f64 = 0.05;
/// Sight around each player village, and around a village an army has reached.
pub const VILLAGE_SIGHT: i32 = 7;
pub const ARMY_SIGHT: i32 = 3;

/// How long a march that sets out at some moment takes, in game hours: the road, any extra hours, winter.
pub fn march_hours_at(s: &State, dist: f64, speed: f64, extra: f64, at: f64) -> f64 {
    MIN_MARCH_HOURS.max(dist / speed + extra + season_travel(at)) / s.speed.march()
}
pub fn march_hours(s: &State, dist: f64, speed: f64, extra: f64) -> f64 {
    march_hours_at(s, dist, speed, extra, s.time)
}
