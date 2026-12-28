//! Making a land: terrain, names, the clans' first villages, barbarian villages and the relic shrines.
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::village::storage_capacity;
use crate::world::*;
use std::f64::consts::PI;
use std::rc::Rc;

/// The first few camps are placed within this distance of home, so there is always something to raid early.
const NEAR_COUNT: usize = 4;
/// Weak camps placed near each rival capital, so rivals have something to raid too.
const RIVAL_NEAR_COUNT: usize = 2;
const NEAR_RADIUS: f64 = 6.0;
const MIN_SPACING: f64 = 3.0;
/// Shrines never stand closer together than this (tiles).
const SHRINE_GAP: f64 = 4.0;

type At = (i32, i32);

/// Smooth noise in [0, 1): random values on a coarse grid, with even slopes between them.
fn value_noise(rng: &mut Rng, size: usize, cell: usize) -> Vec<f64> {
    let n = size.div_ceil(cell) + 2;
    let grid: Vec<f64> = (0..n * n).map(|_| rng.next()).collect();
    let smooth = |t: f64| t * t * (3.0 - 2.0 * t);
    let at = |i: usize| {
        let g = i as f64 / cell as f64;
        (g.floor() as usize, smooth(g - g.floor()))
    };
    let mut out = Vec::with_capacity(size * size);
    for y in 0..size {
        let (y0, ty) = at(y);
        for x in 0..size {
            let (x0, tx) = at(x);
            let v = |ix: usize, iy: usize| grid[iy * n + ix];
            let top = v(x0, y0) * (1.0 - tx) + v(x0 + 1, y0) * tx;
            let bottom = v(x0, y0 + 1) * (1.0 - tx) + v(x0 + 1, y0 + 1) * tx;
            out.push(top * (1.0 - ty) + bottom * ty);
        }
    }
    out
}
pub fn generate_world(rng: &mut Rng, size: i32, heart: i32) -> World {
    let height = value_noise(rng, size as usize, 7);
    let moisture = value_noise(rng, size as usize, 5);
    let tile = |(h, m): (&f64, &f64)| match (*h, *m) {
        (h, _) if h > 0.78 => 'm',
        (h, _) if h < 0.2 => 'l',
        (h, _) if h > 0.64 => 'h',
        (_, m) if m > 0.58 => 'f',
        _ => 'p',
    };
    let terrain: String = height.iter().zip(&moisture).map(tile).collect();
    World { width: size, height: size, terrain: terrain.into(), explored: "1".repeat((size * size) as usize).into(), heart: Some(heart) }
}
pub fn middle_of(w: &World) -> At {
    (w.width / 2, w.height / 2)
}

const NAME_PREFIXES: [&str; 10] = ["Upper", "Lower", "New", "Old", "Great", "Little", "North", "South", "East", "West"];

/// A village name in the style of a culture, not yet in `used` (which it joins).
pub fn place_name(rng: &mut Rng, culture: Culture, used: &mut Set<Rc<str>>) -> Rc<str> {
    let c = &CULTURES[culture.i()];
    let mut name = String::new();
    for _ in 0..20 {
        if !name.is_empty() && !used.contains(name.as_str()) {
            break;
        }
        name = format!("{}{}", rng.pick(c.place_start), rng.pick(c.place_end));
    }
    // A wide land has more villages than plain names: "Upper Askdal", "New Askdal".
    let mut prefixes = NAME_PREFIXES;
    if rng.next() >= 0.5 {
        prefixes.reverse();
    }
    for pre in prefixes {
        let longer = format!("{pre} {name}");
        if used.contains(name.as_str()) && !used.contains(longer.as_str()) {
            name = longer;
        }
    }
    if used.contains(name.as_str()) {
        name = format!("{name} {}", used.len());
    }
    let name: Rc<str> = name.into();
    used.insert(name.clone());
    name
}

pub fn barbarian_tier(tier: i32) -> &'static CampTier {
    &BARBARIAN_TIERS[(tier.clamp(1, 4) - 1) as usize]
}
/// Tier of a barbarian village by its distance to the nearest clan capital: the wilds between clans are the strongest.
pub fn barbarian_tier_for(dist: f64) -> i32 {
    1 + [7.0, 11.0, 15.0].iter().filter(|far| dist >= **far).count() as i32
}

/// 1–3 traits, at least one weakness, only traits that make sense for the garrison.
pub fn roll_traits(rng: &mut Rng, tier: i32, garrison: &Units) -> Vec<Trait> {
    let fits = |t: &Trait| match t {
        Trait::ExposedArchers => garrison[Unit::Archer] > 0.0,
        Trait::BristlingSpears => garrison[Unit::Spear] > 0.0,
        Trait::RottenPalisade => tier > 1,
        _ => true,
    };
    let (weak, strong): (Vec<Trait>, Vec<Trait>) = Trait::ALL.iter().filter(|t| fits(t)).partition(|t| TRAITS[t.i()].weakness);
    let mut count = 1;
    if tier == 1 {
        count += usize::from(rng.next() < 0.4);
    } else {
        count += usize::from(rng.next() < 0.6);
        count += usize::from(tier >= 3 && rng.next() < 0.5);
    }
    // Stronger camps hide more strengths.
    let weakness_chance = [0.0, 0.85, 0.7, 0.55, 0.45][tier as usize];
    let mut out = vec![*rng.pick(&weak)];
    for _ in 1..count {
        let pool = if rng.next() < weakness_chance { &weak } else { &strong };
        let pool: Vec<Trait> = pool.iter().copied().filter(|t| !out.contains(t)).collect();
        if !pool.is_empty() {
            out.push(*rng.pick(&pool));
        }
    }
    out
}

/// Distance to the nearest of some points.
pub fn nearest(points: &[At], at: At) -> f64 {
    earliest(points.iter().map(|p| distance(p, &at)))
}

pub fn make_village(id: &str, name: &str, owner: Owner, at: At, field_level: i32, buildings: &[(Building, i32)], resources: f64) -> Village {
    let mut levels = Buildings::default();
    for (b, level) in buildings {
        levels[*b] = *level;
    }
    Village {
        id: Vid::new(id),
        name: name.into(),
        owner,
        x: at.0,
        y: at.1,
        resources: Res([resources; 4]),
        fields: Fields::of([field_level; 4]),
        buildings: levels,
        queue: vec![],
        troops: Units::NONE,
        training: Yards::default(),
        train_progress: Yards::default(),
        loyalty: 100.0,
        unrest_until: None,
        exchange_used: 0.0,
        settled_at: 0.0,
        traits: vec![],
        doctrine: Doctrine::Hold,
        guests: None,
        abroad: None,
        wrath_at: None,
        relic: None,
        oasis: None,
        barbarian: None,
    }
}
/// A clan's first village: a little ahead of the player's, with a small army.
pub fn rival_capital(rng: &mut Rng, id: &str, name: &str, owner: Owner, at: At, difficulty: Difficulty) -> Village {
    let start = [(Building::Hall, 3), (Building::Warehouse, 3), (Building::Granary, 3), (Building::Barracks, 2), (Building::Wall, 1)];
    let mut v = make_village(id, name, owner, at, DIFFICULTIES[difficulty.i()].start_fields * 2, &start, 500.0);
    // The farm a step ahead, so the young army does not starve the village.
    v.fields[Resource::Grain] += 2;
    v.troops = Units::of(&[(Unit::Spear, 40.0), (Unit::Sword, 20.0), (Unit::Axe, 40.0), (Unit::Scout, 10.0)]);
    v.traits = roll_traits(rng, 2, &v.troops);
    v
}

/// A place for the player's first village: open land in the part of the map they chose, never in the relic land.
pub fn place_home(rng: &mut Rng, world: &World, region: Region) -> At {
    let half = world.width as f64 / 2.0;
    let least = world.heart.unwrap_or(0) as f64 + START_MARGIN;
    for attempt in 0..20000 {
        let (x, y) = (rng.int(4.0, (world.width - 5) as f64), rng.int(4.0, (world.height - 5) as f64));
        if hypot(x - half, y - half) < least {
            continue;
        }
        if let Some(wanted) = REGION_ANGLES[region.i()] {
            let angle = ((y - half).atan2(x - half) * 180.0) / PI;
            let off = (((angle - wanted + 540.0) % 360.0) - 180.0).abs();
            if off > 22.5 {
                continue;
            }
        }
        if attempt < 10000 && !world.passable(x as i32, y as i32) {
            continue;
        }
        return (x as i32, y as i32);
    }
    (4, 4)
}
/// Spreads rival capitals over the whole map, apart from home and from each other. Spacing starts wide and is
/// relaxed step by step until every clan has a place.
pub fn place_rivals(rng: &mut Rng, world: &World, home: At, count: usize) -> Vec<At> {
    let middle = middle_of(world);
    let mut out: Vec<At> = Vec::new();
    let mut spacing = 20.0;
    while out.len() < count && spacing >= 6.0 {
        for _ in 0..4000 {
            if out.len() >= count {
                break;
            }
            let at = (rng.int(3.0, (world.width - 4) as f64) as i32, rng.int(3.0, (world.height - 4) as f64) as i32);
            let free = world.passable(at.0, at.1)
                && distance(&middle, &at) >= world.heart.unwrap_or(0) as f64 + START_MARGIN
                && distance(&home, &at) >= RIVAL_MIN_HOME_DISTANCE.max(spacing)
                && out.iter().all(|p| distance(p, &at) >= spacing);
            if free {
                out.push(at);
            }
        }
        spacing -= 2.0;
    }
    out
}

/// Places barbarian villages on open land, with tiers rising with distance from the clans. The first few go near
/// home (and a couple near each rival), always tier 1. Each takes a name from `name_at`.
pub fn generate_barbarians(rng: &mut Rng, world: &World, home: At, rivals: &[At], mut name_at: impl FnMut(&mut Rng, At) -> Rc<str>, count: usize, shrines: &[At]) -> Vec<Village> {
    let clans: Vec<At> = std::iter::once(home).chain(rivals.iter().copied()).collect();
    let mut taken: Vec<At> = clans.iter().chain(shrines).copied().collect();
    let mut anchors = std::iter::repeat_n(home, NEAR_COUNT).chain(rivals.iter().flat_map(|r| [*r; RIVAL_NEAR_COUNT])).peekable();
    let mut anchor_attempts = 0;
    let mut out: Vec<Village> = Vec::new();
    for _ in 0..8000 + 60 * count {
        if out.len() >= count + rivals.len() * RIVAL_NEAR_COUNT {
            break;
        }
        let anchor = anchors.peek().copied();
        if anchor.is_some() {
            anchor_attempts += 1;
            if anchor_attempts > 401 {
                // This anchor has no room left: give up on it.
                anchors.next();
                anchor_attempts = 0;
                continue;
            }
        }
        let mut place = |near: Option<i32>, size: i32| match near {
            Some(c) => c + rng.int(-NEAR_RADIUS, NEAR_RADIUS) as i32,
            None => rng.int(1.0, (size - 2) as f64) as i32,
        };
        let at = (place(anchor.map(|a| a.0), world.width), place(anchor.map(|a| a.1), world.height));
        let (x, y) = at;
        if x < 1 || y < 1 || x > world.width - 2 || y > world.height - 2 || !world.passable(x, y) {
            continue;
        }
        let d = nearest(&clans, at);
        if d < 3.0 || anchor.is_some_and(|a| distance(&a, &at) > NEAR_RADIUS) || taken.iter().any(|p| distance(p, &at) < MIN_SPACING) {
            continue;
        }
        let name = name_at(rng, at);
        let tier = if anchor.is_some() { 1 } else { barbarian_tier_for(d) };
        if anchor.is_some() {
            anchors.next();
            anchor_attempts = 0;
        }
        let spec = barbarian_tier(tier);
        let levels = [(Building::Hall, tier), (Building::Warehouse, spec.storage), (Building::Granary, spec.storage), (Building::Wall, spec.wall)];
        let stock = (storage_capacity(spec.storage) * (0.3 + rng.next() * 0.4)).floor();
        let mut v = make_village(&format!("b{}", out.len() + 1), &name, BARBARIAN, at, spec.fields, &levels, stock);
        // Each camp's garrison differs a little from the tier's norm, so scouting matters.
        let garrison = if tier == 1 { spec.garrison } else { Units(spec.garrison.0.map(|n| round(n * (0.7 + 0.6 * rng.next())))) };
        v.troops = garrison;
        v.barbarian = Some(Camp { tier, garrison, grudge: 0.0 });
        v.traits = roll_traits(rng, tier, &garrison);
        out.push(v);
        taken.push(at);
    }
    out
}

/// All of these, in random order.
pub fn shuffled<T: Copy>(rng: &mut Rng, items: &[T]) -> Vec<T> {
    let mut pool = items.to_vec();
    let mut out = Vec::with_capacity(pool.len());
    while !pool.is_empty() {
        out.push(pool.remove(rng.int(0.0, pool.len() as f64 - 1.0) as usize));
    }
    out
}
/// Places the five relic shrines in the relic land: one in the very middle, four around it. No clan starts near
/// them, and their guardians are a match for a whole alliance.
pub fn generate_shrines(rng: &mut Rng, world: &World) -> Vec<Village> {
    let middle = middle_of(world);
    let turn = rng.next() * PI * 2.0;
    let mut placed: Vec<At> = Vec::new();
    let relics = shuffled(rng, Relic::ALL);
    relics
        .iter()
        .enumerate()
        .map(|(i, relic)| {
            let mut at = middle;
            for attempt in 0..2000 {
                let angle = turn + ((i as f64 - 1.0) * PI) / 2.0 + (rng.next() - 0.5) * 0.5;
                // Look a little further around when the land here is all water or rock.
                let loose = (attempt as f64 / 1000.0).min(0.3);
                let r = if i == 0 { rng.next() * (3.0 + attempt as f64 / 40.0) } else { world.heart.unwrap_or(0) as f64 * (0.45 - loose + (0.1 + 2.0 * loose) * rng.next()) };
                at = (round(middle.0 as f64 + angle.cos() * r) as i32, round(middle.1 as f64 + angle.sin() * r) as i32);
                if world.passable(at.0, at.1) && placed.iter().all(|p| distance(p, &at) >= SHRINE_GAP) {
                    break;
                }
            }
            placed.push(at);
            let levels = [(Building::Hall, 5), (Building::Warehouse, 6), (Building::Granary, 6), (Building::Wall, SHRINE_WALL), (Building::Watchtower, 3)];
            let mut v = make_village(&format!("r{}", i + 1), SHRINES[relic.i()], BARBARIAN, at, 8, &levels, (storage_capacity(6) * 0.5).floor());
            v.troops = SHRINE_GARRISON;
            v.barbarian = Some(Camp { tier: 4, garrison: SHRINE_GARRISON, grudge: 0.0 });
            v.traits = roll_traits(rng, 4, &SHRINE_GARRISON);
            v.relic = Some(*relic);
            v
        })
        .collect()
}
