//! A new world: the land, its clans, and the player's first village.
use crate::ai_alliance::first_alliances;
use crate::data::*;
use crate::guardians::loyalty_cap;
use crate::hero::new_warlord;
use crate::kit::*;
use crate::oasis::generate_oases;
use crate::state::*;
use crate::world::*;
use crate::worldgen::*;
use serde::Deserialize;
use std::rc::Rc;

const DEFAULT_SPEED: WorldSpeed = WorldSpeed { preset: SpeedPreset::Quick, world: 25.0, build: 25.0, train: 25.0, produce: 25.0, march: 25.0 };

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewGame {
    pub seed: f64,
    pub difficulty: Difficulty,
    pub culture: Culture,
    #[serde(default)]
    pub ironman: bool,
    /// A world of clans only: the player's place goes to one more clan, and nobody plays.
    #[serde(default)]
    pub observer: bool,
    /// Made from the seed when left out.
    pub game_id: Option<String>,
    pub speed: Option<WorldSpeed>,
    /// Small when left out (quick to make, for tests and scripts).
    pub size: Option<WorldSize>,
    /// The part of the land to start in; anywhere when left out.
    pub region: Option<Region>,
}

/// n picks that use every item once before any repeats, in random order.
fn cycle_distinct<T: Copy>(rng: &mut Rng, items: &[T], n: usize) -> Vec<T> {
    let mut out = Vec::with_capacity(n);
    let mut pool = Vec::new();
    while out.len() < n {
        if pool.is_empty() {
            pool = items.to_vec();
        }
        out.push(pool.remove(rng.int(0.0, pool.len() as f64 - 1.0) as usize));
    }
    out
}
fn base36(mut n: u64) -> String {
    let mut out = Vec::new();
    loop {
        out.push(char::from_digit((n % 36) as u32, 36).unwrap_or('0'));
        n /= 36;
        if n == 0 {
            return out.iter().rev().collect();
        }
    }
}
fn clan(id: Owner, capital: &str, chieftain: &str, color: &str, personality: Personality, culture: Culture) -> Tribe {
    Tribe {
        id,
        name: format!("{} of {capital}", CULTURES[culture.i()].name),
        chieftain: chieftain.into(),
        color: color.into(),
        personality,
        culture,
        attitude: Map::default(),
        last_proposal: None,
        alliance: None,
        refused_at: None,
        fallen: None,
        restarts: None,
        restarted_at: None,
        ai: None,
    }
}

pub fn new_game(o: NewGame) -> State {
    let mut rng = Rng(o.seed as u64 as u32);
    let rng = &mut rng;
    let size = &WORLD_SIZES[o.size.unwrap_or(WorldSize::Small).i()];
    let mut world = generate_world(rng, size.tiles, size.heart);
    let at = place_home(rng, &world, o.region.unwrap_or(Region::Any));
    // The home tile is always open plains.
    let mut terrain = world.terrain.to_string();
    let i = (at.1 * world.width + at.0) as usize;
    terrain.replace_range(i..=i, "p");
    world.terrain = terrain.into();

    let mut used: Set<Rc<str>> = Set::default();
    let home_name = place_name(rng, o.culture, &mut used);
    let home = make_village("v1", &home_name, PLAYER, at, 0, &[(Building::Hall, 1)], STARTING_RESOURCES[Resource::Timber]);
    let home_id = home.id;

    let clans = round(DIFFICULTIES[o.difficulty.i()].rivals * size.clans) as usize;
    let spots = place_rivals(rng, &world, at, clans);
    // Rivals each get a different culture and nature while there are any left.
    let cultures = cycle_distinct(rng, Culture::ALL, spots.len());
    let natures = cycle_distinct(rng, Personality::ALL, spots.len());
    let mut tribes: Vec<Tribe> = Vec::new();
    let mut villages = vec![home];
    for (k, spot) in spots.iter().enumerate() {
        let id = Owner::clan(k + 1);
        let capital = place_name(rng, cultures[k], &mut used);
        let chief = *rng.pick(CULTURES[cultures[k].i()].people);
        tribes.push(clan(id, &capital, chief, TRIBE_COLORS[k % TRIBE_COLORS.len()], natures[k], cultures[k]));
        villages.push(rival_capital(rng, &format!("c{}", k + 1), &capital, id, *spot, o.difficulty));
    }
    // Barbarian villages take the names of the nearest people.
    let peoples: Vec<((i32, i32), Culture)> = std::iter::once((at, o.culture)).chain(spots.iter().copied().zip(cultures.iter().copied())).collect();
    let shrines = generate_shrines(rng, &world);
    let shrine_spots: Vec<(i32, i32)> = shrines.iter().map(Spot::spot).collect();
    let name_at = |rng: &mut Rng, at: (i32, i32)| {
        let people = least_by(peoples.iter(), |p| distance(&p.0, &at)).map_or(o.culture, |p| p.1);
        place_name(rng, people, &mut used)
    };
    villages.extend(generate_barbarians(rng, &world, at, &spots, name_at, size.camps, &shrine_spots));
    villages.extend(shrines);
    let oases = generate_oases(rng, &world, &villages, at, size.oases);
    villages.extend(oases);
    let warlord = new_warlord(rng, home_id, o.culture);

    if o.observer {
        // One more clan takes the player's place: the same start as every other capital.
        let nature = cycle_distinct(rng, Personality::ALL, 1)[0];
        let chief = *rng.pick(CULTURES[o.culture.i()].people);
        tribes.insert(0, clan(Owner::clan(0), &home_name, chief, "#e8833a", nature, o.culture));
        villages[0] = rival_capital(rng, "v1", &home_name, Owner::clan(0), at, o.difficulty);
    }
    let first = if o.observer {
        GameEvent::new(0.0, EventKind::Info, format!("{} clans wake in a wide land.", tribes.len()))
    } else {
        GameEvent::new(0.0, EventKind::Info, format!("Your tribe settles at {home_name}.")).of(home_id)
    };
    let mut s = State {
        version: SAVE_VERSION,
        game_id: o.game_id.unwrap_or_else(|| format!("g{}", base36(o.seed as u64))),
        ironman: o.ironman && !o.observer,
        observer: o.observer,
        clan_totals: None,
        clan_history: None,
        world_history: None,
        seed: o.seed,
        rng_state: rng.0,
        time: 0.0,
        speed: o.speed.unwrap_or(DEFAULT_SPEED),
        real_at: None,
        paused: false,
        next_id: 1.0,
        world,
        village_order: villages.iter().map(|v| v.id).collect(),
        villages: Land::new(villages),
        movements: Road::default(),
        reports: vec![],
        intel: Map::default(),
        log: vec![],
        difficulty: o.difficulty,
        tribe_order: tribes.iter().map(|t| t.id).collect(),
        tribes: tribes.into_iter().map(|t| (t.id, t)).collect(),
        pacts: vec![],
        warlord,
        culture: o.culture,
        relic_race: None,
        dominion: None,
        alliances: Map::default(),
        player_alliance: None,
        safe_until: None,
        quests: Quests { current: 0, hidden: o.observer },
        outcome: None,
        play_on: false,
        research: Map::default(),
        stats: Stats::default(),
    };
    let mut events = vec![first];
    first_alliances(&mut s, &mut events);
    s.log = events.into_iter().map(Rc::new).collect();
    for id in s.village_order.clone() {
        s[id].loyalty = loyalty_cap(&s, &s[id]);
    }
    s
}
