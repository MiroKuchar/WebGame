//! Oases: wild land guarded by beasts. A player village may hold some and gains from what grows there.
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::world::*;
use crate::worldgen::{make_village, nearest};

/// Oases placed near the player's home, so there is one to try early.
const NEAR_OASES: usize = 2;

const PLACES: [[&str; 3]; 4] = [["Thicket", "Copse", "Grove"], ["Wallow", "Mire", "Clayholes"], ["Crags", "Scree", "Gorge"], ["Meadow", "Glade", "Leas"]];
const PREFIXES: [&str; 20] = [
    "", "Upper ", "Lower ", "Old ", "Far ", "Great ", "Little ", "North ", "South ", "East ", "West ", "Dark ", "Green ", "Deep ", "High ", "Lone ", "Misty ", "Silent ", "Stony ",
    "Windy ",
];

/// Oases a village may hold: one at Main Building 5, two at 10, three at 15.
pub fn oasis_slots(hall: i32) -> usize {
    [5, 10, 15].iter().filter(|l| hall >= **l).count()
}

/// Scatters oases on open land, tiers rising with distance from the clans. A couple go near home.
pub fn generate_oases(rng: &mut Rng, world: &World, villages: &[Village], home: (i32, i32), count: usize) -> Vec<Village> {
    let mut taken: Vec<(i32, i32)> = villages.iter().map(Spot::spot).collect();
    let capitals: Vec<(i32, i32)> = villages.iter().filter(|v| v.owner != BARBARIAN).map(Spot::spot).collect();
    let mut names: Set<String> = Set::default();
    let mut out: Vec<Village> = Vec::new();
    let (w, h) = (world.width, world.height);
    for _ in 0..6000 + 60 * count {
        if out.len() >= count {
            break;
        }
        let near = out.len() < NEAR_OASES;
        let mut place = |home: i32, size: i32| if near { home + rng.int(-7.0, 7.0) as i32 } else { rng.int(1.0, (size - 2) as f64) as i32 };
        let at = (place(home.0, w), place(home.1, h));
        let (x, y) = at;
        if x < 1 || y < 1 || x > w - 2 || y > h - 2 || !world.passable(x, y) {
            continue;
        }
        let d = distance(&home, &at);
        if d < 3.0 || (near && d > OASIS_RANGE) || taken.iter().any(|p| distance(p, &at) < 2.0) {
            continue;
        }
        let wild = nearest(&capitals, at);
        let tier = if near { 1 } else { crate::worldgen::barbarian_tier_for(wild) };
        let kind = match world.tile(x, y) {
            b'f' => Resource::Timber,
            b'h' => Resource::Ore,
            _ if rng.next() < 0.5 => Resource::Grain,
            _ => Resource::Clay,
        };
        let mut beasts = Units::NONE;
        for (u, n) in OASIS_TIERS[tier as usize - 1] {
            beasts[*u] = if tier == 1 { *n } else { round(n * (0.7 + 0.6 * rng.next())) };
        }
        let mut lead: Vec<Unit> = beasts.iter().filter(|(_, n)| *n > 0.0).map(|(u, _)| u).collect();
        lead.sort_by(|a, b| by(UNITS[b.i()].def_inf, UNITS[a.i()].def_inf));
        // "Bear Gorge"; if every place word is taken, "Upper Bear Gorge" and so on.
        let beast = UNITS[lead[0].i()].name;
        let places = &PLACES[kind.i()];
        let name = PREFIXES
            .iter()
            .flat_map(|pre| places.iter().map(move |p| format!("{pre}{beast} {p}")))
            .find(|n| !names.contains(n))
            .unwrap_or_else(|| format!("{beast} {} {}", places[0], out.len() + 1));
        names.insert(name.clone());
        let mut v = make_village(&format!("o{}", out.len() + 1), &name, BARBARIAN, at, 0, &[], 0.0);
        v.troops = beasts;
        let bonus = if tier >= 3 && rng.next() < 0.5 { 0.5 } else { 0.25 };
        v.oasis = Some(Oasis { kind, bonus, tier, beasts, holder: None, cleared_at: None });
        out.push(v);
        taken.push(at);
    }
    out
}

/// Production bonus share per resource from the oases a village holds.
pub fn oasis_bonus(s: &State, village: Vid) -> Res {
    let mut out = Res::NONE;
    for o in s.villages.oases_of(village).iter().filter_map(|o| s[*o].oasis.as_ref()) {
        out[o.kind] += o.bonus;
    }
    out
}

pub fn check_claim(s: &State, village: Vid, oasis: Vid) -> Check {
    let Some(v) = s.villages.get(village).filter(|v| v.owner == PLAYER) else { return Err("Unknown village".into()) };
    let Some((o, land)) = s.villages.get(oasis).and_then(|o| Some((o, o.oasis.as_ref()?))) else { return Err("That is not an oasis".into()) };
    if !s.world.is_explored(o.x, o.y) {
        return Err("Not explored".into());
    }
    if let Some(holder) = land.holder {
        return Err(format!("{} already holds it", s.villages.get(holder).map_or("Someone", |h| &h.name)).into());
    }
    if o.troops.any() {
        return Err("Beasts still live there. Clear them out first".into());
    }
    if distance(v, o) > OASIS_RANGE {
        return Err(format!("Too far from {} (at most {OASIS_RANGE} tiles)", v.name).into());
    }
    let slots = oasis_slots(v.buildings[Building::Hall]);
    if s.villages.oases_of(village).len() >= slots {
        return Err(if slots == 0 { "Needs Main Building level 5".into() } else { format!("{} holds all the oases its Main Building allows ({slots})", v.name).into() });
    }
    Ok(())
}
pub fn check_release(s: &State, oasis: Vid) -> Check {
    let holder = s.villages.get(oasis).and_then(|o| o.oasis.as_ref()?.holder);
    match holder.and_then(|h| s.villages.get(h)) {
        Some(h) if h.owner == PLAYER => Ok(()),
        _ => Err("You do not hold that oasis".into()),
    }
}
pub fn set_holder(s: &mut State, oasis: Vid, holder: Option<Vid>) {
    if let Some(o) = &mut s[oasis].oasis {
        o.holder = holder;
    }
    s.villages.owners_changed();
}
/// When a village changes hands, the oases it held go wild again.
pub fn release_oases_of(s: &mut State, village: Vid) {
    for id in s.villages.oases_of(village).to_vec() {
        if let Some(o) = &mut s[id].oasis {
            o.holder = None;
        }
    }
    s.villages.owners_changed();
}
/// Beasts slowly return to oases nobody holds, once things have been quiet for a while.
pub fn regrow_beasts(s: &mut State) {
    let time = s.time;
    for v in s.villages.iter_mut() {
        let Some(o) = v.oasis.as_ref().filter(|o| o.holder.is_none()) else { continue };
        if o.cleared_at.is_some_and(|at| time - at < OASIS_QUIET_HOURS) {
            continue;
        }
        for (have, full) in v.troops.0.iter_mut().zip(o.beasts.0) {
            if *have < full {
                *have = full.min(*have + (full * BEAST_REGEN).ceil().max(1.0));
            }
        }
    }
}
/// Hides, tusks and meat from slain beasts, spread over the four resources.
pub fn spoils_for(killed: &Units) -> Res {
    let total: f64 = killed.0.iter().zip(&UNITS).map(|(n, u)| n * u.bounty).sum();
    Res([(total / 4.0).floor(); 4])
}
