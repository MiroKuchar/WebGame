//! How a clan runs its villages: what it builds, trains, trades and researches.
use crate::ai_intel::plan_of;
use crate::ai_plan::*;
use crate::ai_relic::{is_base, wants_base};
use crate::ai_war::war_turn;
use crate::army::*;
use crate::data::*;
use crate::diplomacy::alive_tribes;
use crate::kit::*;
use crate::market::*;
use crate::realm::{building_cost_factor, culture_of};
use crate::research::{check_research, start_research};
use crate::state::*;
use crate::village::*;

// ---------- building ----------

struct Wish {
    target: Target,
    score: f64,
}
/// Average field level on the scale the building curves were drawn for (one level there is two levels here).
fn avg_field_level(v: &Village) -> f64 {
    average_field(v) / 2.0
}
/// Warehouse and Granary level past which a full store is no reason to build a bigger one.
const ENOUGH_STORAGE: i32 = 14;

fn gross_grain(v: &Village) -> f64 {
    FIELD_OUTPUT[3][v.fields[Resource::Grain].clamp(0, MAX_FIELD_LEVEL) as usize]
}
fn want(wishes: &mut Vec<Wish>, id: Building, score: f64) {
    let target = Target::Building { id };
    match wishes.iter_mut().find(|w| w.target == target) {
        Some(w) => w.score = w.score.max(score),
        None => wishes.push(Wish { target, score }),
    }
}
/// A building, and as wishes of their own whatever it still requires.
fn want_with_needs(wishes: &mut Vec<Wish>, v: &Village, id: Building, score: f64) {
    want(wishes, id, score);
    for (req, need) in BUILDINGS[id.i()].requires {
        if pending_level(v, Target::Building { id: *req }) < *need {
            want(wishes, *req, score);
        }
    }
}
/// The least levels the clan's stage of the game and the village's job call for.
fn least_levels(s: &State, v: &Village, avg: f64) -> Vec<(Building, i32)> {
    use Building::*;
    let plan = plan_of(s, v.owner);
    let role = plan.role(v.id);
    let mut least: Vec<(Building, i32)> = match role {
        Role::Defense => vec![(Barracks, 5), (Wall, 4), (Watchtower, 3)],
        _ if plan.phase < Phase::Buildup => vec![(Barracks, 3), (Stable, 2)],
        _ => vec![(Barracks, 6), (Stable, 4), (Watchtower, 1)],
    };
    if role == Role::Offense && plan.phase >= Phase::Buildup {
        least.push((Workshop, 1));
    }
    let mut set = |b: Building, level: i32| match least.iter_mut().find(|(x, _)| *x == b) {
        Some(x) => x.1 = level,
        None => least.push((b, level)),
    };
    if plan.phase >= Phase::Buildup && avg >= 4.0 {
        set(Smithy, 2);
    }
    // A full Noble train needs more than one Noble, and a second expansion slot comes at Academy level 5.
    if plan.phase == Phase::Expansion && avg >= 6.0 && role != Role::Defense {
        set(Lodge, if avg >= 8.0 && (wants_base(s, v.owner) || is_base(s, v)) { 10 } else { 5 });
    }
    // Fields nearly done: the income goes into armies, and into carts for the younger villages.
    if avg >= 8.0 {
        let grown = if role == Role::Defense { [(Barracks, 12), (Wall, 10), (Watchtower, 6)] } else { [(Barracks, 12), (Stable, 8), (Watchtower, 3)] };
        grown.into_iter().for_each(|(b, level)| set(b, level));
        set(Smithy, 5);
        if plan.roles.len() > 1 {
            set(Market, 8);
        }
    }
    if avg >= 9.5 {
        set(Smithy, 10);
    }
    // The base before a shrine lives or dies by its wall.
    if v.wrath_at.is_some() {
        set(Wall, 10);
    }
    least
}
/// What the village would like to build next, most wanted first.
fn build_wishes(s: &State, v: &Village, def: &PersonalityDef, net: &Res, spare: f64) -> Vec<Wish> {
    let avg = avg_field_level(v);
    let caps = storage_caps(v);
    let mut wishes: Vec<Wish> = Vec::with_capacity(16);
    // Fields of a scarce resource are worth more: stock plus a few hours of output, against the average.
    let supply = Res(std::array::from_fn(|k| v.resources.0[k] + 5.0 * net.0[k].max(1.0) + 50.0));
    let mean = supply.sum() / 4.0;
    for kind in Resource::ALL.iter().copied() {
        let target = Target::Field { kind };
        let level = pending_level(v, target) as f64;
        // Every new level and every new soldier eats grain: keep a healthy surplus.
        let hungry = kind == Resource::Grain && spare < 8.0 + 0.25 * gross_grain(v);
        #[allow(clippy::manual_clamp)] // an empty supply gives NaN, which has to end up as 0.5
        let weight = if hungry { 4.0 } else { (mean / supply[kind]).max(0.5).min(3.0) };
        wishes.push(Wish { target, score: (weight * 10.0) / (level / 2.0 + 1.0) });
    }
    for (id, slope, offset) in def.build.iter().copied() {
        let lodge = id == Building::Lodge;
        if lodge && (!def.expands || avg < 4.0) {
            continue;
        }
        let desired = (slope * avg + offset).floor() + if lodge { 1.0 } else { 0.0 };
        let level = pending_level(v, Target::Building { id }) as f64;
        if desired > level {
            want_with_needs(&mut wishes, v, id, (6.0 * (desired - level)) / (level + 1.0).sqrt());
        }
    }
    if plan_of(s, v.owner).phase != Phase::Opening {
        for (id, level) in least_levels(s, v, avg) {
            if pending_level(v, Target::Building { id }) < level {
                want_with_needs(&mut wishes, v, id, 9.0);
            }
        }
    }
    // Bigger stores than this only hoard what armies and younger villages could use.
    let full = |k: usize| v.resources.0[k] / caps.0[k];
    if full(0).max(full(1)).max(full(2)) >= 0.8 && v.buildings[Building::Warehouse] < ENOUGH_STORAGE {
        want(&mut wishes, Building::Warehouse, 12.0);
    }
    if full(3) >= 0.8 && v.buildings[Building::Granary] < ENOUGH_STORAGE {
        want(&mut wishes, Building::Granary, 12.0);
    }
    // Anything that no longer fits in storage calls for a bigger store.
    for w in &wishes {
        let to_level = pending_level(v, w.target) + 1;
        let factor = if let Target::Building { id } = w.target { building_cost_factor(s, v.owner, id) } else { 1.0 };
        let cost = level_cost(w.target, to_level, factor);
        if to_level > 1 && !caps.covers(&cost) {
            want(&mut wishes, if cost.0[3] > caps.0[3] { Building::Granary } else { Building::Warehouse }, 15.0);
            break;
        }
    }
    wishes.sort_by(|a, b| by(b.score, a.score));
    wishes
}
/// Queues the best affordable wish. Wishes far below the top one are not worth spending on: then the village saves up
/// instead. Returns what the top wish costs while it is still out of reach.
pub fn build(s: &mut State, id: Vid, def: &PersonalityDef, net: &Res) -> Option<Res> {
    let v = &s[id];
    if v.queue.len() >= MAX_QUEUE {
        return None;
    }
    let spare = net[Resource::Grain] / s.speed.produce();
    let wishes = build_wishes(s, v, def, net, spare);
    let top = wishes.first().map_or(0.0, |w| w.score);
    let mut saving = None;
    for w in wishes.iter().take_while(|w| w.score >= top * 0.45) {
        let up = check_upgrade(s, &s[id], w.target, Some(spare));
        if up.check.is_ok() {
            let _ = enqueue_upgrade(s, id, w.target);
            return None;
        }
        saving.get_or_insert(up.cost);
    }
    saving
}

// ---------- training ----------

/// Grain kept back for a hard winter, and the hours the rest of the store should last a bigger army.
const GRANARY_CUSHION: f64 = 5000.0;
const GRANARY_HOURS: f64 = 60.0;

/// Does the village save for a Noble now: room for another village, and an attack army to clear the way?
fn wants_noble(s: &State, v: &Village, def: &PersonalityDef) -> bool {
    let plan = plan_of(s, v.owner);
    def.expands
        && v.buildings[Building::Lodge] >= 1
        && plan.phase >= Phase::Buildup
        && v.training[Yard::Lodge].is_empty()
        && free_expansion_slots(s, v.owner) > 0.0
        && s.villages_of(v.owner).iter().any(|o| nuke_readiness(s, &s[*o], plan.role(*o), &owned_troops(s, &s[*o])) >= 0.5)
}
/// What the village trains for its job, tilted towards what the clan's culture does best.
fn army_mix(s: &State, v: &Village) -> Vec<(Unit, f64)> {
    let tilt = culture_of(s, v.owner).map_or(&[][..], |c| c.ai_tilt);
    let mix = ROLE_MIX[plan_of(s, v.owner).role(v.id).i()];
    mix.iter().map(|(u, n)| (*u, tilt.iter().find(|t| t.0 == *u).map_or(*n, |t| n * t.1))).collect()
}
/// Spends the village's share for troops, following the mix of its job. Troops get a steady part of the income plus
/// part of whatever is not being saved for the next building, so neither starves the other.
pub fn train(s: &mut State, id: Vid, def: &PersonalityDef, saving: Option<Res>) {
    let v = &s[id];
    let opening = plan_of(s, v.owner).phase == Phase::Opening;
    let net = net_production(s, v, None);
    // Troops may use only part of the grain surplus while the village is young; later the land feeds as many as it can.
    let mut to_feed = net[Resource::Grain] / s.speed.produce() - (4.0 + if opening { 0.2 } else { GRAIN_RESERVE } * gross_grain(v));
    // A full granary feeds an army beyond what the fields yield, for a few days at least.
    if !opening {
        to_feed += (v.resources[Resource::Grain] - GRANARY_CUSHION).max(0.0) / GRANARY_HOURS;
    }
    if to_feed <= 0.0 {
        return;
    }
    let share = if opening { def.troop_share } else { (def.troop_share * 1.5).min(0.75) };
    let mut budget = Res(std::array::from_fn(|k| {
        let have = v.resources.0[k];
        let spare = (have - saving.map_or(0.0, |c| c.0[k])).max(0.0);
        have.min(share * (net.0[k].max(0.0) * DRAFT_EVERY + spare)).floor()
    }));
    let owned = owned_troops(s, v);
    let total = owned.total().max(1.0);
    let mut mix = army_mix(s, v);
    let whole: f64 = mix.iter().map(|m| m.1).sum();
    mix.retain(|(u, _)| {
        let d = &UNITS[u.i()];
        v.buildings[yard_building(d.yard)] >= d.yard_level && v.training[d.yard].len() < MAX_TRAIN_QUEUE && training_hours_left(s, v, d.yard) <= DRAFT_EVERY + 1.0
    });
    // The most under-represented units get this draft's budget, the others what the first leaves.
    let lack = |(u, n): &(Unit, f64)| n / whole - owned[*u] / total;
    mix.sort_by(|a, b| by(lack(b), lack(a)));
    for (i, (u, n)) in mix.into_iter().take(3).enumerate() {
        let d = &UNITS[u.i()];
        let by_cost = earliest((0..4).map(|k| (budget.0[k] / d.cost.0[k]).floor()));
        // No more of the first than brings it to its share, so the army stays balanced as it grows.
        let missing = ((n / whole) * (total + by_cost) - owned[u]).ceil();
        let n = by_cost.min((to_feed / d.upkeep).floor()).min(if i == 0 { missing.max(1.0) } else { by_cost });
        if n < 1.0 || enqueue_training(s, id, u, n).is_err() {
            continue;
        }
        budget = Res(std::array::from_fn(|k| budget.0[k] - d.cost.0[k] * n));
        to_feed -= d.upkeep * n;
    }
}

// ---------- trade ----------

/// Swaps the most plentiful resource for the scarcest at its Marketplace, when stores are lopsided.
fn trade(v: &mut Village) {
    let left = exchange_left(v);
    if left <= 0.0 {
        return;
    }
    let mut keys = [Resource::Timber, Resource::Clay, Resource::Ore, Resource::Grain];
    keys.sort_by(|a, b| by(v.resources[*b], v.resources[*a]));
    let (rich, poor) = (keys[0], keys[3]);
    if v.resources[rich] < 2.0 * v.resources[poor] + 200.0 {
        return;
    }
    let amount = left.min(((v.resources[rich] - v.resources[poor]) / 2.0).floor());
    let _ = exchange(v, rich, poor, amount);
}
/// A village sends carts only from stores above this (of each resource).
const SUPPLY_KEEPS: f64 = 2500.0;
/// Carts are not sent half empty.
const SUPPLY_LEAST: f64 = 1000.0;

/// Grown villages send what they have to spare to the young ones, poorest first, as players feed their new villages.
pub fn supply(s: &mut State, clan: Owner) {
    let villages = s.villages_of(clan).to_vec();
    if villages.len() < 2 {
        return;
    }
    let fields = |s: &State, id: Vid| s[id].fields.0.iter().sum::<i32>();
    let mut young = villages.clone();
    young.sort_by_key(|v| fields(s, *v));
    for from in villages {
        let mut carts = merchants_available(s, &s[from]);
        for to in young.iter().copied() {
            if carts * MERCHANT_CAPACITY < SUPPLY_LEAST {
                break;
            }
            if to == from || fields(s, to) >= fields(s, from) - 4 {
                continue;
            }
            let caps = storage_caps(&s[to]);
            let coming = s.movements.to(to).filter(|m| m.kind == March::Trade).fold(Res::NONE, |sum, m| sum.plus(&m.loot));
            let each = (carts * MERCHANT_CAPACITY) / 4.0;
            let goods = Res(std::array::from_fn(|k| {
                let room = caps.0[k] * 0.9 - s[to].resources.0[k] - coming.0[k];
                each.min(room).min(s[from].resources.0[k] - SUPPLY_KEEPS).floor().max(0.0)
            }));
            if goods.sum() >= SUPPLY_LEAST && send_resources(s, from, to, &goods).is_ok() {
                carts -= merchants_needed(&goods);
            }
        }
    }
}

/// A clan researches the soldiers it uses most, from the village with the biggest Smithy, and only with resources to
/// spare (half again the price), so building does not stall.
fn research(s: &mut State, clan: Owner) {
    if s.research.get(&clan).is_some_and(|r| r.job.is_some()) {
        return;
    }
    let smithies = s.villages_of(clan).iter().copied().filter(|v| s[*v].buildings[Building::Smithy] > 0);
    let Some(lab) = least_by(smithies, |v| -f64::from(s[*v].buildings[Building::Smithy])) else { return };
    // Axes and riders win wars, unless most villages are there to defend.
    let roles = &plan_of(s, clan).roles;
    let defending = roles.values().filter(|r| **r == Role::Defense).count() * 2 > roles.len();
    let mut wanted: Vec<(Unit, f64)> = ROLE_MIX[if defending { Role::Defense } else { Role::Offense }.i()].iter().copied().filter(|(u, _)| is_soldier(*u)).collect();
    wanted.sort_by(|a, b| by(b.1, a.1));
    for (unit, _) in wanted {
        let c = check_research(s, lab, unit);
        if c.check.is_err() {
            continue;
        }
        if s[lab].resources.covers(&c.cost.map(|x| x * 1.5)) {
            let _ = start_research(s, lab, unit);
        }
        return;
    }
}

/// The hour has this many turns; every clan has its own, so the work is spread over the hour.
pub const CLAN_SLOTS: f64 = 12.0;

/// The clans whose turn it is review their plans, build, trade and train, then farm, scout and fight.
pub fn clans_turn(s: &mut State, slot: usize, events: &mut Events) {
    let hour = (s.time + 1e-9).floor() as usize;
    let clans: Vec<(Owner, Personality)> = alive_tribes(s).filter(|t| t.id.n() % CLAN_SLOTS as usize == slot).map(|t| (t.id, t.personality)).collect();
    for (clan, nature) in clans {
        crate::time::settle_owner(s, clan, events);
        let def = &PERSONALITIES[nature.i()];
        crate::ai_intel::plan_mut(s, clan);
        review_plan(s, clan, def);
        research(s, clan);
        supply(s, clan);
        for (i, id) in s.villages_of(clan).to_vec().into_iter().enumerate() {
            // Clans draft in different hours, so no hour is much busier than another.
            let drafts = (hour + clan.n() + i).is_multiple_of(DRAFT_EVERY as usize);
            trade(&mut s[id]);
            // A Noble is worth waiting for: until it is paid, the village builds nothing else.
            if wants_noble(s, &s[id], def) && enqueue_training(s, id, Unit::Noble, 1.0).is_err() {
                if drafts {
                    train(s, id, def, Some(UNITS[Unit::Noble.i()].cost));
                }
                continue;
            }
            let net = net_production(s, &s[id], None);
            let saving = build(s, id, def, &net);
            if drafts {
                train(s, id, def, saving);
            }
        }
        war_turn(s, clan, def);
    }
}
