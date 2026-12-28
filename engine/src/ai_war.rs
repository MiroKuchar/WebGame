//! How a clan fights. It farms barbarian camps with small parties sized to pay, scouts another clan before striking
//! it, strikes with a whole attack army or not at all, joins the armies of several villages when one is not enough,
//! sends its Nobles in right behind a clearing army, and helps its own when they are attacked.
use crate::ai_intel::*;
use crate::ai_plan::*;
use crate::ai_relic::*;
use crate::alliance::{alliance_of, allied, on_side};
use crate::army::owned_troops;
use crate::barbarians::watchtower_warning;
use crate::battle::*;
use crate::conquest::{morale_between, realm_population};
use crate::data::*;
use crate::diplomacy::{attitude, has_pact};
use crate::guardians::{guarded_by, has_relic_land};
use crate::intel::Defenders;
use crate::kit::*;
use crate::movement::*;
use crate::realm::{apply_realm, mounted_speed_bonus, realm_mods};
use crate::restart::is_safe;
use crate::state::*;
use crate::village::population;
use crate::world::*;
use crate::worldgen::middle_of;

/// Camps are farmed this far away; other clans fought further (that is where rivals live). Nobles, being slow, look closer.
pub const AI_RAID_RANGE: f64 = 14.0;
pub const AI_WAR_RANGE: f64 = 28.0;
pub const AI_CONQUEST_RANGE: f64 = 11.0;
/// Relic shrines are worth a longer march.
pub const AI_RELIC_RANGE: f64 = 18.0;
/// Forecast battles per plan when a clan weighs an attack, and when it first screens its plans.
const AI_SAMPLES: usize = 24;
const AI_SCREEN_SAMPLES: usize = 6;
/// A clan plans its wars every this many game hours, staggered across clans.
const AI_WAR_EVERY: usize = 2;
/// No village marches on another clan with fewer troops than this.
const STRIKE_MIN: f64 = 375.0;
/// An army still growing goes only for prey this easy, and never with fewer troops than this.
const EASY_PREY_ODDS: f64 = 4.0;
const EASY_PREY_ARMY: f64 = 750.0;
/// Armies of a joint strike land this far apart (game hours: three minutes).
const WAVE_GAP: f64 = 0.05;
/// Loyalty a clan counts on each Noble to take.
pub const NOBLE_HIT: f64 = 27.0;
/// Joint strikes accept this much more loss, as a share of all the troops sent.
const JOINT_EXTRA_LOSS: f64 = 0.25;
/// Troops that ride with each Noble, and garrison the village it wins.
pub const NOBLE_ESCORT: f64 = 100.0;
/// Camps this close to the capital are worth more as farms than as villages.
const FARM_RADIUS: f64 = 8.0;
/// An attack is remembered this long when a clan picks whom to strike.
const GRUDGE_HOURS: f64 = 48.0;
/// Scouting parties a clan keeps out at a time.
const SCOUT_PARTIES: usize = 2;
/// A target found too strong is not weighed again for this long, unless there is fresh news of it.
const THINK_AGAIN: f64 = 6.0;
/// Attack needed against a shrine's defense before a campaign strikes.
const RELIC_ODDS: f64 = 1.4;
/// A village to hold in the relic land is worth this many ordinary ones to an alliance that wants the relics, and so
/// is, to the clan that leads the way, a step towards it.
const BASE_WORTH: f64 = 8.0;
const STEP_WORTH: f64 = 4.0;

fn scaled(u: &Units, f: f64) -> Units {
    u.map(|n| (n * f).floor())
}

// ---------- whom to fight ----------

fn at_peace_with_player(s: &State) -> bool {
    s.time < s.difficulty().peace_hours
}
fn races(s: &State, race: Option<Race>, owner: Owner) -> bool {
    race.is_some_and(|r| on_side(s, r.side, owner))
}
/// The shrine this village's clan is going for on its own: the nearest in reach that it does not hold, from the hour
/// relics matter on this difficulty. A relic racer's shrines come first.
fn relic_goal(s: &State, v: &Village) -> Option<Vid> {
    if !v.owner.is_clan() || s.time < s.difficulty().relic_start {
        return None;
    }
    let mut best = None;
    let mut best_score = f64::INFINITY;
    for t in s.villages.shrines() {
        // Shrines still under guard are the whole alliance's business.
        let off = t.owner == v.owner
            || has_pact(s, v.owner, t.owner)
            || is_safe(s, t.owner)
            || (t.owner == BARBARIAN && has_relic_land(s))
            || (t.owner == PLAYER && at_peace_with_player(s));
        let d = distance(v, t);
        if off || d > AI_RELIC_RANGE {
            continue;
        }
        let score = d * if races(s, s.relic_race, t.owner) { 0.3 } else { 1.0 };
        if score < best_score {
            (best, best_score) = (Some(t.id), score);
        }
    }
    best
}
/// May this clan attack that village at all (peace period, pacts, feelings)?
pub fn may_attack(s: &State, clan: Owner, def: &PersonalityDef, target: &Village, odds: f64) -> bool {
    let them = target.owner;
    if them == clan || has_pact(s, clan, them) || is_safe(s, them) {
        return false;
    }
    if them == BARBARIAN {
        return true;
    }
    let peace = them == PLAYER && at_peace_with_player(s);
    // Whoever races for a relic victory must be stopped, whatever the feelings (after the peace period).
    if target.relic.is_some() && races(s, s.relic_race, them) && !peace {
        return true;
    }
    if !clan.is_clan() || peace || (them != PLAYER && s.time < 15.0) {
        return false;
    }
    // The alliance's war is every member's war, and whoever is about to rule the land is everyone's enemy.
    let war = alliance_of(s, clan).and_then(|a| a.target);
    if war.is_some_and(|side| on_side(s, side, them)) || races(s, s.dominion, them) {
        return true;
    }
    let feeling = attitude(s.tribe(clan), them);
    // Cunning clans cannot resist easy prey.
    feeling < def.hostility || (def.id == Personality::Opportunist && odds >= 2.5 && feeling < 30.0)
}
fn reach_of(s: &State, from: &[Vid], t: Vid) -> f64 {
    earliest(from.iter().map(|v| distance(&s[*v], &s[t])))
}
/// Villages an owner's armies are marching on.
fn targets_of(s: &State, owner: Owner) -> Set<Vid> {
    s.villages_of(owner).iter().flat_map(|v| s.movements.from(*v)).filter(|m| m.attacks()).map(|m| m.to_id).collect()
}
/// Joint strikes a clan's armies may be promised to: its own and its allies'.
fn strikes_with(s: &State, owner: Owner) -> Vec<&Operation> {
    let own = [owner];
    let members = alliance_of(s, owner).map_or(&own[..], |a| &a.members);
    members.iter().filter(|o| o.is_clan()).filter_map(|o| plan_of(s, *o).operation.as_ref()).collect()
}
/// Troops of a village promised to a joint strike that has not set out yet.
fn promised(strikes: &[&Operation], v: Vid) -> Units {
    strikes.iter().flat_map(|op| &op.waves).filter(|w| w.village_id == v && !w.sent).fold(Units::NONE, |sum, w| sum.plus(&w.troops))
}

// ---------- farming ----------

/// Raiders, fastest and best at carrying first.
const RAIDERS: [Unit; 2] = [Unit::LightCav, Unit::Axe];

/// What a party of one kind of raider would face at a camp, and how long it would take.
struct Prospect {
    camp: Vid,
    raider: usize,
    /// Strength of the camp's guard against this unit.
    guard: f64,
    travel: f64,
    /// What the camp should hold when the party gets there.
    stores: f64,
}
/// The size of a party, and the resources it gains per game hour after the troops it is likely to cost.
struct Party {
    camp: Vid,
    raider: usize,
    n: f64,
    rate: f64,
}
const FARM_SIZES: [f64; 6] = [FARM_ODDS, 4.0, 6.0, 9.0, 14.0, 20.0];

impl Prospect {
    /// The smallest party that earns close to the most this camp can bring, or nothing if it does not pay.
    fn party(&self, available: f64) -> Option<Party> {
        let def = &UNITS[RAIDERS[self.raider].i()];
        let size = |odds: f64| ((odds * self.guard) / def.attack).ceil();
        if available < 1.0 || size(FARM_ODDS) > available {
            return None;
        }
        let worth = def.cost.sum();
        let profit = |n: f64| {
            let x = pow15(self.guard / (n * def.attack));
            let lost = (n * x) / (1.0 + x);
            self.stores.min((n - lost) * def.carry) - lost * worth
        };
        let mut options = [(f64::INFINITY, 0.0); FARM_SIZES.len() + 1];
        let mut count = 0;
        for n in FARM_SIZES.iter().map(|odds| size(*odds)).filter(|n| *n <= available).chain([available]) {
            options[count] = (n, profit(n));
            count += 1;
        }
        let options = &options[..count];
        let best = options.iter().map(|o| o.1).fold(f64::NEG_INFINITY, f64::max);
        if best <= 0.0 {
            return None;
        }
        let (n, gain) = least_by(options.iter().filter(|o| o.1 >= 0.85 * best), |o| o.0)?;
        Some(Party { camp: self.camp, raider: self.raider, n: *n, rate: gain / (2.0 * self.travel + 0.5) })
    }
}
/// Sends raiding parties to the camps that pay best. Riders go first: they are fast and carry the most.
pub fn farm_camps(s: &mut State, id: Vid) {
    let v = &s[id];
    let clan = v.owner;
    let plan = plan_of(s, clan);
    // A village building an attack army keeps most of it at home; any other lives off its raiders.
    let share = if plan.role(id) != Role::Defense && plan.phase >= Phase::Buildup { FARM_SHARE } else { 1.0 };
    let limit = s.difficulty().farm_groups;
    let mut parties = 0;
    let mut away = Units::NONE;
    for m in s.movements.from(id).filter(|m| matches!(m.kind, March::Raid | March::Return)) {
        parties += 1;
        away = away.plus(&m.troops);
    }
    if parties >= limit {
        return;
    }
    let owned = owned_troops(s, v);
    let kept = promised(&strikes_with(s, clan), id);
    let free = |home: &Units, away: &Units| RAIDERS.map(|u| (home[u] - kept[u]).min((owned[u] * share).floor() - away[u]).max(0.0));
    if free(&v.troops, &away).iter().all(|n| *n < 1.0) {
        return;
    }
    let busy = targets_of(s, clan);
    let bonus = mounted_speed_bonus(s, clan);
    let one = RAIDERS.map(|u| Units::of(&[(u, 1.0)]));
    let speeds = one.map(|u| u.speed(bonus));
    let mut prospects: Vec<Prospect> = Vec::new();
    for camp in s.villages.near(&[id], AI_RAID_RANGE) {
        let c = &s[camp];
        if c.barbarian.is_none() || c.relic.is_some() || busy.contains(&camp) || plan.farms.get(&camp).and_then(|f| f.rest_until).unwrap_or(0.0) > s.time {
            continue;
        }
        let (d, garrison, wall) = (distance(v, c), camp_garrison(plan, c), camp_wall(c) as f64);
        for raider in 0..RAIDERS.len() {
            let travel = march_hours(s, d, speeds[raider], 0.0);
            prospects.push(Prospect { camp, raider, travel, guard: defense_power(&garrison, &one[raider], wall), stores: camp_stores(plan, c, s.time + travel) });
        }
    }
    while parties < limit {
        let raiders = free(&s[id].troops, &away);
        let mut best: Option<Party> = None;
        for p in prospects.iter().filter_map(|p| p.party(raiders[p.raider])) {
            if best.as_ref().is_none_or(|b| p.rate > b.rate) {
                best = Some(p);
            }
        }
        let Some(p) = best else { return };
        prospects.retain(|x| x.camp != p.camp);
        let troops = Units::of(&[(RAIDERS[p.raider], p.n)]);
        let Ok(hit_at) = send_army(s, &Order::new(id, p.camp, troops, March::Raid)) else { continue };
        away = away.plus(&troops);
        // Until the raid reports back, reckon with an emptied camp.
        let left = (camp_stores(plan_of(s, clan), &s[p.camp], hit_at) - troops.carry()).max(0.0);
        let farm = plan_mut(s, clan).farms.entry(p.camp).or_insert(Farm { hit_at, left, garrison: None, rest_until: None });
        (farm.hit_at, farm.left) = (hit_at, left);
        parties += 1;
    }
}

// ---------- scouting ----------

fn has_grudge(plan: &ClanPlan, owner: Owner, now: f64) -> bool {
    plan.since_attack(owner, now) <= GRUDGE_HOURS
}
/// Sends Scouts to the villages the clan may want to strike but has not seen lately. Camps are not scouted.
pub fn scout_rivals(s: &mut State, clan: Owner, def: &PersonalityDef) {
    let plan = plan_of(s, clan);
    if plan.phase < Phase::Buildup {
        return;
    }
    let mine = s.villages_of(clan).to_vec();
    let under_way: Vec<Vid> = mine.iter().flat_map(|v| s.movements.from(*v)).filter(|m| m.kind == March::Scout).map(|m| m.to_id).collect();
    let mut parties = under_way.len();
    if parties >= SCOUT_PARTIES {
        return;
    }
    // With an army ready to strike, the clan wants fresh news; otherwise it looks at each neighbour once a day.
    let armed = mine.iter().any(|v| nuke_readiness(s, &s[*v], plan.role(*v), &s[*v].troops) >= NUKE_READY);
    let stale = |t: Vid| match plan.sightings.get(&t) {
        None => true,
        Some(Sighting { failed_at: Some(at), .. }) => s.time - at >= 8.0,
        Some(seen) => {
            if armed {
                !is_fresh(seen, s.time)
            } else {
                s.time - seen.at >= 24.0
            }
        }
    };
    let mut wanted: Vec<(Vid, f64)> = s
        .villages
        .near(&mine, AI_WAR_RANGE)
        .into_iter()
        .filter(|t| s[*t].owner != BARBARIAN && stale(*t) && !under_way.contains(t) && may_attack(s, clan, def, &s[*t], 3.0))
        .map(|t| (t, reach_of(s, &mine, t) * if has_grudge(plan, s[t].owner, s.time) { 0.5 } else { 1.0 }))
        .collect();
    wanted.sort_by(|a, b| by(a.1, b.1));
    for (t, _) in wanted {
        if parties >= SCOUT_PARTIES {
            return;
        }
        let plan = plan_of(s, clan);
        // Thirty see everything if nobody stops them; after a failure more go, or none.
        let failed = plan.sightings.get(&t).is_some_and(|seen| seen.failed_at.is_some());
        let (needed, most) = if failed { (60.0, 100.0) } else { (20.0, 30.0) };
        let spare = |v: Vid| if plan.role(v) == Role::Defense { (s[v].troops[Unit::Scout] / 2.0).floor() } else { s[v].troops[Unit::Scout] };
        let Some(from) = least_by(mine.iter().copied().filter(|v| spare(*v) >= needed), |v| distance(&s[*v], &s[t])) else { continue };
        let troops = Units::of(&[(Unit::Scout, spare(from).min(most))]);
        parties += usize::from(send_army(s, &Order::new(from, t, troops, March::Scout)).is_ok());
    }
}

// ---------- strikes ----------

fn turned_down(plan: &ClanPlan, id: Vid, now: f64) -> bool {
    plan.turned_down.as_ref().and_then(|d| d.get(&id)).is_some_and(|at| now - at < THINK_AGAIN && plan.sightings.get(&id).map_or(-1.0, |seen| seen.at) <= *at)
}
fn turn_down(s: &mut State, clan: Owner, id: Vid) {
    let now = s.time;
    plan_mut(s, clan).turned_down.get_or_insert_default().insert(id, now);
}

/// Troops of one village, ready to march.
#[derive(Clone, Copy)]
pub struct Army {
    pub village: Vid,
    pub troops: Units,
}
/// An army with a battle plan, and what the clan expects of it.
pub struct Clearing {
    army: Army,
    plan: BattlePlan,
    extra_hours: f64,
    expect: Reckoning,
}
/// The clan's own forecast, from what it believes about the target: every plan its troops allow, then the best one
/// again with care.
fn forecast(s: &State, clan: Owner, army: Army, target: &Village, belief: &Defenders, morale: f64) -> Clearing {
    const RETREAT_AT: f64 = 0.75;
    let realm = realm_mods(s, clan, target.owner);
    let mut best: Option<(BattlePlan, Battle, f64, f64)> = None;
    for approach in Approach::ALL.iter().copied().filter(|a| approach_blocker(*a, &army.troops).is_none()) {
        for opening in Opening::ALL.iter().copied().filter(|o| opening_blocker(*o, &army.troops).is_none()) {
            let plan = BattlePlan { approach, opening, retreat_at: RETREAT_AT, catapult_target: None };
            let mut effects = plan_effects(&plan, &[], Doctrine::Hold);
            apply_realm(&mut effects, &realm);
            effects.all.att *= morale;
            let battle = Battle::new(March::Assault, &army.troops, &belief.troops, belief.wall, &effects, RETREAT_AT);
            let r = battle.reckon(AI_SCREEN_SAMPLES, &mut Rng(7));
            let score = r.win_chance * 100.0 - r.loss * 70.0 - effects.extra_hours * 4.0;
            if best.as_ref().is_none_or(|b| score > b.3 + 1e-9) {
                best = Some((plan, battle, effects.extra_hours, score));
            }
        }
    }
    let (plan, battle, extra_hours, _) = best.expect("a frontal advance is always allowed");
    Clearing { army, plan, extra_hours, expect: battle.reckon(AI_SAMPLES, &mut Rng(7)) }
}
fn morale_against(s: &State, clan: Owner, target: &Village) -> f64 {
    morale_between(s, clan, target, target)
}
fn odds_of(morale: f64, troops: &Units, belief: &Defenders) -> f64 {
    (troops.attack() * morale) / defense_power(&belief.troops, troops, belief.wall as f64)
}

/// The armies that would clear a target: one if it can do it alone, else several one after another, each weakening the
/// defenders for the next. Nothing when the clan is not strong enough: then nobody is sent.
#[allow(clippy::too_many_arguments)]
pub fn clearing_armies(s: &State, clan: Owner, def: &PersonalityDef, armies: &[Army], target: Vid, belief: &Defenders, max_loss: f64, most: usize) -> Option<Vec<Clearing>> {
    let target = &s[target];
    let morale = morale_against(s, clan, target);
    let mut near = armies.to_vec();
    near.sort_by(|a, b| by(distance(&s[a.village], target), distance(&s[b.village], target)));
    let odds = if target.owner == BARBARIAN { RELIC_ODDS } else { def.strike_odds };
    for a in near {
        if odds_of(morale, &a.troops, belief) < odds {
            continue;
        }
        let c = forecast(s, clan, a, target, belief, morale);
        if c.expect.win_chance >= def.min_win && c.expect.loss <= max_loss {
            return Some(vec![c]);
        }
    }
    // Together: the strongest goes first, against the full garrison.
    let mut strongest = armies.to_vec();
    strongest.sort_by(|a, b| by(b.troops.attack(), a.troops.attack()));
    strongest.truncate(most);
    let total: f64 = strongest.iter().map(|a| a.troops.attack()).sum();
    if strongest.len() < 2 || total * morale < defense_power(&belief.troops, &strongest[0].troops, belief.wall as f64) {
        return None;
    }
    let mut out = Vec::new();
    let mut left = *belief;
    let (mut lost, mut sent) = (0.0, 0.0);
    for a in strongest {
        let c = forecast(s, clan, a, target, &left, morale);
        sent += a.troops.total();
        lost += a.troops.total() * c.expect.loss;
        left.troops = scaled(&left.troops, 1.0 - c.expect.killed);
        let won = c.expect.win_chance >= def.min_win;
        out.push(c);
        // The first armies are spent so that the last one wins: together they may lose more than one alone.
        if won {
            return (lost / sent <= max_loss + JOINT_EXTRA_LOSS).then_some(out);
        }
    }
    None
}
/// The attack armies at home that are big enough to strike, those promised elsewhere left out. A target that lies open
/// does not have to wait for a full one, nor do armies that march `together` with many others.
pub fn ready_armies(s: &State, clan: Owner, target: Vid, belief: &Defenders, range: f64, together: bool) -> Vec<Army> {
    let t = &s[target];
    let plan = plan_of(s, clan);
    let camp = t.owner == BARBARIAN && t.relic.is_none();
    let strikes = strikes_with(s, clan);
    let commit = if t.owner == PLAYER { s.difficulty().commit } else { 1.0 };
    let mut out = Vec::new();
    for id in s.villages_of(clan).iter().copied() {
        let v = &s[id];
        if distance(v, t) > range || strikes.iter().flat_map(|op| &op.waves).any(|w| w.village_id == id && !w.sent) {
            continue;
        }
        let troops = scaled(&offense_of(&v.troops), commit);
        let n = troops.total();
        if n < if camp { 1.0 } else { STRIKE_MIN } {
            continue;
        }
        if camp
            || together
            || nuke_readiness(s, v, plan.role(id), &v.troops) >= NUKE_READY
            || (n >= EASY_PREY_ARMY && odds_of(morale_against(s, clan, t), &troops, belief) >= EASY_PREY_ODDS)
        {
            out.push(Army { village: id, troops });
        }
    }
    out
}

fn travel_of(s: &State, v: Vid, target: Vid, troops: &Units, extra: f64, at: f64) -> f64 {
    march_hours_at(s, distance(&s[v], &s[target]), troops.speed(mounted_speed_bonus(s, s[v].owner)), extra, at)
}
/// When to set out to arrive at `land_at`; nothing if the season turns in a way that makes it unsure.
fn depart_for(s: &State, a: &Army, target: Vid, extra: f64, land_at: f64) -> Option<f64> {
    let travel_at = |at: f64| travel_of(s, a.village, target, &a.troops, extra, at);
    let travel = travel_at(land_at - travel_at(s.time));
    let depart_at = land_at - travel;
    (depart_at >= s.time - 1e-9 && (travel_at(depart_at) - travel).abs() <= 1e-9).then(|| depart_at.max(s.time))
}
/// Times the clearing armies and the Nobles behind them to land minutes apart. Sets the clan's operation.
pub fn launch(s: &mut State, clan: Owner, target: Vid, clearing: &[Clearing], nobles: &[Army]) -> bool {
    let parts: Vec<(Army, BattlePlan, f64, WaveKind)> =
        clearing.iter().map(|c| (c.army, c.plan, c.extra_hours, WaveKind::Clear)).chain(nobles.iter().map(|n| (*n, default_plan(March::Assault), 0.0, WaveKind::Noble))).collect();
    let slowest = parts.iter().map(|(a, _, extra, _)| travel_of(s, a.village, target, &a.troops, *extra, s.time)).fold(f64::NEG_INFINITY, f64::max);
    // If winter is about to slow some of the armies down, meet a little later instead.
    for wait in [0.1, 1.5, 3.0] {
        let land_at = s.time + slowest + wait;
        let waves: Option<Vec<Wave>> = parts
            .iter()
            .enumerate()
            .map(|(i, (a, plan, extra, kind))| {
                let at = land_at + i as f64 * WAVE_GAP;
                let depart_at = depart_for(s, a, target, *extra, at)?;
                Some(Wave { village_id: a.village, kind: *kind, troops: a.troops, plan: *plan, depart_at, land_at: at, sent: false, missed: false })
            })
            .collect();
        if let Some(waves) = waves {
            let target_owner = s[target].owner;
            plan_mut(s, clan).operation = Some(Operation { target_id: target, target_owner, land_at, waves });
            send_due_waves(s);
            return true;
        }
    }
    false
}
/// The hour the next army of any joint strike sets out.
pub fn next_wave_at(s: &State) -> f64 {
    earliest(s.tribes.values().filter_map(|t| t.ai.as_ref()?.operation.as_ref()).flat_map(|op| &op.waves).filter(|w| !w.sent).map(|w| w.depart_at))
}
/// Sends the armies of joint strikes whose hour has come, and calls off strikes that make no sense any more.
pub fn send_due_waves(s: &mut State) {
    for i in 0..s.tribe_order.len() {
        let clan = s.tribe_order[i];
        let Some(mut op) = s.tribe_mut(clan).ai.as_mut().and_then(|p| p.operation.take()) else { continue };
        let target = s.villages.get(op.target_id);
        let off = target.is_none_or(|t| is_safe(s, t.owner) || t.owner != op.target_owner || has_pact(s, clan, t.owner));
        if off || op.waves.iter().all(|w| w.sent) || !send_waves(s, clan, &mut op) {
            continue;
        }
        plan_mut(s, clan).operation = Some(op);
    }
}
/// Sends what is due. Returns whether the strike is still on.
fn send_waves(s: &mut State, clan: Owner, op: &mut Operation) -> bool {
    let of = op.waves.len();
    let clearing = op.waves.iter().filter(|w| w.kind == WaveKind::Clear).count();
    let train = clearing < of;
    let mut missed = op.waves.iter().filter(|w| w.missed).count();
    for (i, w) in op.waves.iter_mut().enumerate() {
        if w.sent || w.depart_at > s.time + 1e-9 {
            continue;
        }
        let owner = s.villages.get(w.village_id).map(|v| v.owner);
        let helper = owner.is_some_and(|o| o != clan && allied(s, clan, o));
        let mut troops = Units::NONE;
        if helper || owner == Some(clan) {
            let home = &s[w.village_id].troops;
            troops = Units(std::array::from_fn(|u| w.troops.0[u].min(home.0[u])));
        }
        let noble = w.kind == WaveKind::Noble;
        let weak = if noble { troops[Unit::Noble] < 1.0 } else { troops.attack() < 0.5 * w.troops.attack() };
        let hopeless = weak || (noble && missed * 2 >= clearing);
        let sent = if hopeless { Err("".into()) } else { muster(s, &Order::new(w.village_id, op.target_id, troops, March::Assault).plan(w.plan)) };
        let Ok(mut m) = sent else {
            // One ally who cannot come does not stop the others.
            if !helper {
                return false;
            }
            (w.sent, w.missed) = (true, true);
            missed += 1;
            continue;
        };
        m.arrive_at = m.arrive_at.max(w.land_at);
        if of > 1 {
            m.wave = Some(WaveTag { n: i as i32 + 1, of: of as i32, noble: train });
        }
        s.movements.push(m);
        w.sent = true;
    }
    true
}

/// How much a clan would like to rule a village: good fields, an Academy, a Smithy and barracks.
fn conquest_score(plan: &ClanPlan, capital: &Village, target: &Village) -> f64 {
    let seen = plan.sightings.get(&target.id);
    let level = |b: Building| seen.and_then(|x| x.buildings.as_ref()).map_or(0.0, |l| l[b] as f64);
    let mut worth = population(target) / 4.0
        + if level(Building::Lodge) > 0.0 { 30.0 } else { 0.0 }
        + 1.5 * level(Building::Smithy)
        + 0.75 * (level(Building::Barracks) + level(Building::Stable));
    // Loyalty already shaken: finish what was begun.
    if let Some(seen) = seen {
        worth += 100.0 - seen.loyalty;
    }
    if target.relic.is_some() {
        5.0 * worth + 200.0
    } else if target.owner != BARBARIAN {
        // An enemy's village is worth more than a camp: it comes with armies' worth of buildings, and the enemy loses it.
        2.5 * worth + 100.0
    } else if distance(capital, target) < FARM_RADIUS {
        // Camps on the doorstep feed the clan better as farms.
        worth * 0.5
    } else {
        worth
    }
}
/// The soldiers that can ride with a Noble: the first kind of these there are enough of.
pub fn escort(troops: &Units, kinds: &[Unit]) -> Option<Unit> {
    kinds.iter().copied().find(|u| troops[*u] >= NOBLE_ESCORT)
}
/// Adds a train of Nobles from a village, each with an escort, up to the most one strike takes.
pub fn add_nobles(train: &mut Vec<Army>, v: &Village, kinds: &[Unit]) {
    let Some(guard) = escort(&v.troops, kinds) else { return };
    let n = v.troops[Unit::Noble].min((v.troops[guard] / NOBLE_ESCORT).floor()).min((MAX_NOBLE_WAVES - train.len()) as f64);
    train.extend((0..n as usize).map(|_| Army { village: v.id, troops: Units::of(&[(Unit::Noble, 1.0), (guard, NOBLE_ESCORT)]) }));
}
/// Armies without the escorts, who are not there to clear the way.
pub fn without_escorts(armies: Vec<Army>, nobles: &[Army]) -> Vec<Army> {
    let less = |a: Army| {
        let troops = nobles.iter().filter(|n| n.village == a.village).fold(a.troops, |u, n| u.less(&n.troops.without(Unit::Noble)));
        Army { troops, ..a }
    };
    armies.into_iter().map(less).filter(|a| a.troops.any()).collect()
}
/// Sends a clearing army and a Noble train after the village the clan wants most and can take.
pub fn plan_conquest(s: &mut State, clan: Owner, def: &PersonalityDef) {
    let plan = plan_of(s, clan);
    if plan.operation.is_some() {
        return;
    }
    let mine = s.villages_of(clan).to_vec();
    // Nobles at a base in the relic land wait for the shrine.
    let courts: Vec<Vid> = mine.iter().copied().filter(|v| s[*v].troops[Unit::Noble] > 0.0 && !is_base(s, &s[*v])).collect();
    if courts.is_empty() {
        return;
    }
    let base = wants_base(s, clan) && could_hold_base(s, clan);
    let middle = middle_of(&s.world);
    let leads = leads_the_way(s, clan);
    let inward = if leads { earliest(mine.iter().map(|v| distance(&s[*v], &middle))) - 3.0 } else { 0.0 };
    let goal = relic_goal(s, &s[courts[0]]);
    let capital = &s[mine[0]];
    let mut options: Vec<(Vid, bool, f64)> = Vec::new();
    for id in s.villages.near(&courts, AI_WAR_RANGE) {
        let t = &s[id];
        if t.oasis.is_some() || t.owner == clan || (t.relic.is_some() && Some(id) != goal) || turned_down(plan, id, s.time) {
            continue;
        }
        let guarded = t.owner == BARBARIAN && guarded_by(s, t).is_some();
        if guarded && !base {
            continue;
        }
        // Far away, only a train that can win the village in one go makes sense: loyalty would recover before the next.
        let train: f64 = courts.iter().filter(|c| distance(&s[**c], t) <= AI_WAR_RANGE).map(|c| s[*c].troops[Unit::Noble]).sum();
        let one_go = train * NOBLE_HIT >= plan.sightings.get(&id).map_or(100.0, |seen| seen.loyalty);
        let range = if one_go {
            AI_WAR_RANGE
        } else if t.relic.is_some() {
            AI_RELIC_RANGE
        } else if guarded {
            BASE_RANGE
        } else {
            AI_CONQUEST_RANGE
        };
        let d = reach_of(s, &courts, id);
        if d > range || !may_attack(s, clan, def, t, 1.0) {
            continue;
        }
        let special = if t.owner != BARBARIAN {
            1.0
        } else if guarded {
            BASE_WORTH
        } else if distance(t, &middle) < inward {
            STEP_WORTH
        } else {
            1.0
        };
        options.push((id, guarded, (special * conquest_score(plan, capital, t)) / (march_hours(s, d, UNITS[Unit::Noble.i()].speed, 0.0) + 3.0)));
    }
    options.sort_by(|a, b| by(b.2, a.2));
    // Who leads the way to the relic land takes no other village while one in sight of a shrine is within reach.
    if leads && base && options.iter().any(|o| o.1) {
        options.retain(|o| o.1);
    }
    for (id, guarded, _) in options.into_iter().take(5) {
        let Some(belief) = believed(plan_of(s, clan), &s[id], s.time) else { continue };
        let mut nobles = Vec::new();
        for c in courts.iter().filter(|c| distance(&s[**c], &s[id]) <= AI_WAR_RANGE) {
            add_nobles(&mut nobles, &s[*c], &[Unit::Axe, Unit::Spear]);
        }
        if nobles.is_empty() {
            continue;
        }
        // Taking a base in the relic land is the whole alliance's work.
        let armies = if guarded { allied_armies(s, clan, id).1 } else { ready_armies(s, clan, id, &belief, AI_WAR_RANGE, false) };
        let max_loss = if guarded || s[id].relic.is_some() { def.max_loss.max(0.6) } else { def.max_loss };
        let most = if guarded { RELIC_ARMIES } else { s.difficulty().coordinate };
        match clearing_armies(s, clan, def, &without_escorts(armies, &nobles), id, &belief, max_loss, most) {
            Some(clearing) => {
                if launch(s, clan, id, &clearing, &nobles) {
                    return;
                }
            }
            None => turn_down(s, clan, id),
        }
    }
}

/// Strikes the most tempting clan village its Scouts found weak enough, with a whole attack army or several.
pub fn plan_strike(s: &mut State, clan: Owner, def: &PersonalityDef) -> Option<Vid> {
    let plan = plan_of(s, clan);
    let mine = s.villages_of(clan).to_vec();
    let first = mine.first()?;
    let own_people = realm_population(s, clan, &s[*first]);
    let mut busy = targets_of(s, clan);
    busy.extend(plan.operation.as_ref().map(|op| op.target_id));
    let mut options: Vec<(Vid, f64, Defenders)> = Vec::new();
    for id in s.villages.near(&mine, AI_WAR_RANGE) {
        let t = &s[id];
        if t.owner == BARBARIAN || t.owner == clan || busy.contains(&id) || turned_down(plan, id, s.time) {
            continue;
        }
        let Some(belief) = believed(plan, t, s.time) else { continue };
        let armies = ready_armies(s, clan, id, &belief, AI_WAR_RANGE, false);
        if armies.is_empty() {
            continue;
        }
        let morale = morale_against(s, clan, t);
        let odds = armies.iter().map(|a| odds_of(morale, &a.troops, &belief)).fold(f64::NEG_INFINITY, f64::max);
        if !may_attack(s, clan, def, t, odds) {
            continue;
        }
        let hated = (-attitude(s.tribe(clan), t.owner)).max(0.0) * 10.0;
        let mut value = belief.resources.sum() + hated + 300.0;
        if has_grudge(plan, t.owner, s.time) {
            value *= 2.0;
        } else if (realm_population(s, t.owner, t) / own_people - 1.0).abs() <= 0.2 {
            // Equals are left in peace unless they started it: the war would cost both dearly.
            value *= 0.5;
        }
        if t.relic.is_some() {
            value += if races(s, s.relic_race, t.owner) { 20000.0 } else { 1500.0 };
        }
        // The weakest neighbour first.
        value *= (odds / def.strike_odds).clamp(0.3, 3.0) / (reach_of(s, &mine, id) / UNITS[Unit::Axe.i()].speed + 2.0);
        options.push((id, value, belief));
    }
    options.sort_by(|a, b| by(b.1, a.1));
    for (id, _, belief) in options.into_iter().take(3) {
        let armies = ready_armies(s, clan, id, &belief, AI_WAR_RANGE, false);
        let max_loss = if s[id].relic.is_some() { def.max_loss.max(0.6) } else { def.max_loss };
        let Some(clearing) = clearing_armies(s, clan, def, &armies, id, &belief, max_loss, s.difficulty().coordinate) else {
            turn_down(s, clan, id);
            continue;
        };
        let sent = match &clearing[..] {
            [c] => send_army(s, &Order::new(c.army.village, id, c.army.troops, March::Assault).plan(c.plan)).is_ok(),
            _ => plan_of(s, clan).operation.is_none() && launch(s, clan, id, &clearing, &[]),
        };
        if sent {
            return Some(id);
        }
    }
    None
}

// ---------- defence ----------

/// What a watchtower lets a clan guess about an army on its way (attack strength).
fn guess_strength(troops: &Units, watchtower: i32) -> f64 {
    if watchtower >= 6 {
        return troops.attack();
    }
    let n = troops.total();
    let guess = if watchtower >= 3 {
        n
    } else if n < 100.0 {
        75.0
    } else if n < 400.0 {
        300.0
    } else if n < 2000.0 {
        1200.0
    } else {
        3000.0
    };
    UNITS[Unit::Axe.i()].attack * guess
}
/// Lends troops to another village of the clan until an hour.
fn lend(s: &mut State, clan: Owner, from: Vid, to: Vid, troops: Units, until: f64) -> bool {
    let sent = send_army(s, &Order::new(from, to, troops, March::Reinforce)).is_ok();
    if sent {
        plan_mut(s, clan).loans.push(Loan { from_id: from, to_id: to, troops, until });
    }
    sent
}
/// Calls help to villages about to be attacked, saves attack armies that cannot hold, and sends borrowed troops home.
pub fn defend_villages(s: &mut State, clan: Owner) {
    let mine = s.villages_of(clan).to_vec();
    // When each threatened village is first hit, and how hard at most.
    let mut threats: Map<Vid, (f64, f64)> = Map::default();
    for id in &mine {
        let tower = s[*id].buildings[Building::Watchtower];
        for m in s.movements.to(*id).filter(|m| m.attacks() && m.arrive_at - s.time <= watchtower_warning(tower)) {
            let t = threats.entry(*id).or_insert((f64::INFINITY, 0.0));
            *t = (t.0.min(m.arrive_at), t.1.max(guess_strength(&m.troops, tower)));
        }
    }
    let loans = std::mem::take(&mut plan_mut(s, clan).loans);
    let mut kept = Vec::with_capacity(loans.len());
    for l in loans {
        if l.until > s.time || threats.contains_key(&l.to_id) {
            kept.push(l);
            continue;
        }
        let ours = |id: Vid| s.villages.get(id).is_some_and(|v| v.owner == clan);
        if ours(l.from_id) && ours(l.to_id) {
            let there = &s[l.to_id].troops;
            let troops = Units(std::array::from_fn(|u| l.troops.0[u].min(there.0[u])));
            let _ = send_army(s, &Order::new(l.to_id, l.from_id, troops, March::Reinforce));
        }
    }
    plan_mut(s, clan).loans = kept;

    let typical = Units::of(&[(Unit::Axe, 2.0), (Unit::LightCav, 1.0)]);
    for (&id, &(at, strength)) in &threats {
        let plan = plan_of(s, clan);
        if plan.loans.iter().any(|l| l.to_id == id || l.from_id == id) {
            continue;
        }
        let v = &s[id];
        let wall = v.buildings[Building::Wall] as f64;
        let mut holds = defense_power(&v.troops, &typical, wall);
        if holds >= strength {
            continue;
        }
        let calm = |h: &Vid| *h != id && !threats.contains_key(h);
        let mut helpers: Vec<Army> = mine
            .iter()
            .copied()
            .filter(|h| calm(h) && plan.role(*h) != Role::Offense)
            .map(|h| Army { village: h, troops: scaled(&defense_of(&s[h].troops), 0.5) })
            .filter(|a| a.troops.total() >= 50.0 && s.time + travel_of(s, a.village, id, &a.troops, 0.0, s.time) < at)
            .collect();
        helpers.sort_by(|a, b| by(distance(&s[a.village], v), distance(&s[b.village], v)));
        helpers.truncate(s.difficulty().support);
        for a in helpers {
            if holds >= 1.2 * strength {
                break;
            }
            if lend(s, clan, a.village, id, a.troops, at + 2.0) {
                holds += defense_power(&a.troops, &typical, wall);
            }
        }
        // An attack army is worth little in defense: out of the way with it when the village cannot hold.
        if strength < 1.5 * holds {
            continue;
        }
        let v = &s[id];
        let army = offense_of(&v.troops).less(&promised(&strikes_with(s, clan), id));
        if army.total() < 50.0 {
            continue;
        }
        if let Some(refuge) = least_by(mine.iter().copied().filter(calm), |o| distance(&s[*o], v)) {
            lend(s, clan, id, refuge, army, at + 1.0);
            continue;
        }
        let plan = plan_of(s, clan);
        let prey = s.villages.near(&[id], AI_RAID_RANGE).into_iter().filter(|c| {
            let c = &s[*c];
            c.barbarian.is_some() && c.relic.is_none() && army.attack() >= FARM_ODDS * defense_power(&camp_garrison(plan, c), &army, camp_wall(c) as f64)
        });
        if let Some(camp) = least_by(prey, |c| -distance(&s[*c], v)) {
            let _ = send_army(s, &Order::new(id, camp, army, March::Raid));
        }
    }
}

/// Every clan looks to its defence each hour, farms, and every other hour weighs scouting, conquest and war.
pub fn war_turn(s: &mut State, clan: Owner, def: &PersonalityDef) {
    defend_villages(s, clan);
    // A stable small number per clan, so they don't all plan their wars in the same hour.
    let stagger: usize = clan.to_string().bytes().map(usize::from).sum();
    if ((s.time + 1e-9).floor() as usize + stagger).is_multiple_of(AI_WAR_EVERY) {
        plan_relic(s, clan, def);
        gather_for_base(s, clan);
        plan_conquest(s, clan, def);
        plan_strike(s, clan, def);
        scout_rivals(s, clan, def);
        help_allies(s, clan);
    }
    for v in s.villages_of(clan).to_vec() {
        farm_camps(s, v);
    }
}
