//! Battles: what a plan, the defender's traits and doctrine, and a leading Hero do to a fight, and the fight itself.
use crate::data::*;
use crate::kit::*;
use crate::state::*;
use crate::world::Rng;
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

/// Multipliers for one stage of a battle.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mods {
    pub att: f64,
    pub def: f64,
    /// By class of unit.
    #[serde(with = "by_class")]
    pub att_class: [f64; 6],
    #[serde(with = "by_class")]
    pub def_class: [f64; 6],
    /// For mounted units, on top of their class.
    pub att_mounted: f64,
    /// Multiplies the attacker's losses.
    pub att_loss: f64,
    /// By unit (Smithy research).
    pub att_unit: Units,
    pub def_unit: Units,
}
/// Multipliers by class of unit, as a record. A class left out is not changed (1).
pub mod by_class {
    use crate::data::UnitClass;
    use crate::kit::Table;
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    pub fn serialize<S: Serializer>(x: &[f64; 6], s: S) -> Result<S::Ok, S::Error> {
        Table::<UnitClass, f64, 6>::of(*x).serialize(s)
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<[f64; 6], D::Error> {
        Ok(Table::<UnitClass, Option<f64>, 6>::deserialize(d)?.0.map(|x| x.unwrap_or(1.0)))
    }
}
pub const NEUTRAL: Mods =
    Mods { att: 1.0, def: 1.0, att_class: [1.0; 6], def_class: [1.0; 6], att_mounted: 1.0, att_loss: 1.0, att_unit: Units([1.0; _]), def_unit: Units([1.0; _]) };

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Effects {
    /// Applies to every round.
    pub all: Mods,
    /// Applies on top of `all` in the opening round only.
    pub opening: Mods,
    /// Multiplies the wall level (0 = wall ignored).
    pub wall_factor: f64,
    pub ram_factor: f64,
    /// Share of the defender's stock that can be looted.
    pub loot_factor: f64,
    pub carry_factor: f64,
    /// False when the defenders hide and do not fight.
    pub defenders_fight: bool,
    /// Extra hours before the army arrives.
    pub extra_hours: f64,
    pub triggered: Vec<Triggered>,
    /// The defenders saw through a feint.
    #[serde(skip)]
    seen_through: bool,
    /// What the plan does here, in words. Filled in for the screens only.
    #[serde(default)]
    pub notes: Vec<String>,
}
impl Effects {
    pub fn neutral() -> Effects {
        Effects {
            all: NEUTRAL,
            opening: NEUTRAL,
            wall_factor: 1.0,
            ram_factor: 1.0,
            loot_factor: 1.0,
            carry_factor: 1.0,
            defenders_fight: true,
            extra_hours: 0.0,
            triggered: vec![],
            seen_through: false,
            notes: vec![],
        }
    }
    /// With the words for the screens.
    pub fn told(mut self) -> Effects {
        self.notes = self.words();
        self
    }
    fn words(&self) -> Vec<String> {
        let mut out: Vec<String> = self
            .triggered
            .iter()
            .map(|t| {
                let def = &TRAITS[t.r#trait.i()];
                match t.r#trait {
                    Trait::Veterans => "✗ Veterans: defenders +15%".into(),
                    _ => format!("{} {}: {}", if t.result == Outcome::Exploited { "✓" } else { "✗" }, def.name, def.effect),
                }
            })
            .collect();
        if self.seen_through {
            out.push("✗ Veterans see through the feint: −15% attack in the opening".into());
        }
        out
    }
}

// ---------- plans ----------

fn share(part: f64, whole: f64) -> f64 {
    if whole > 0.0 { part / whole } else { 0.0 }
}
fn attack_of(u: &Units, which: impl Fn(&UnitDef) -> bool) -> f64 {
    u.0.iter().zip(&UNITS).filter(|(_, d)| which(d)).map(|(n, d)| n * d.attack).sum()
}
/// Why an approach can't be used with these troops, if it can't.
pub fn approach_blocker(a: Approach, u: &Units) -> Option<&'static str> {
    let blocked = match a {
        Approach::Frontal => false,
        Approach::Flank => share(attack_of(u, |d| d.mounted), u.attack()) < 0.25,
        Approach::Night => u.total() > NIGHT_RAID_MAX_UNITS,
        Approach::Siege => u[Unit::Ram] < 1.0,
    };
    blocked.then(|| APPROACH_NEEDS[a.i()])
}
pub fn opening_blocker(o: Opening, u: &Units) -> Option<&'static str> {
    let blocked = match o {
        Opening::Advance => false,
        Opening::Volley => share(u[Unit::Archer] + u[Unit::MountedArcher], u.total()) < 0.2,
        Opening::Charge => share(attack_of(u, |d| d.class == UnitClass::Cavalry), u.attack()) < 0.15,
        Opening::Feint => u[Unit::Axe] + u[Unit::LightCav] < 5.0,
        Opening::Shield => share(u[Unit::Spear] + u[Unit::Sword], u.total()) < 0.2,
    };
    blocked.then(|| OPENING_NEEDS[o.i()])
}
/// Problems with a whole plan; none when it is valid.
pub fn plan_problems(p: &BattlePlan, u: &Units) -> Vec<String> {
    let a = approach_blocker(p.approach, u).map(|why| format!("{}: {why}", APPROACH_NAMES[p.approach.i()]));
    let o = opening_blocker(p.opening, u).map(|why| format!("{}: {why}", OPENING_NAMES[p.opening.i()]));
    a.into_iter().chain(o).collect()
}
pub fn default_plan(mission: March) -> BattlePlan {
    BattlePlan { approach: Approach::Frontal, opening: Opening::Advance, retreat_at: if mission == March::Raid { 0.5 } else { 1.0 }, catapult_target: None }
}

/// What the Hero adds to an army they lead.
#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Leader {
    pub att: f64,
    pub loot: f64,
    /// Defense multiplier in the opening.
    pub opening_def: f64,
    pub att_loss: f64,
    /// Defending archers' multiplier in the opening and after.
    pub ranged_def_opening: f64,
    pub ranged_def: f64,
}
pub fn apply_leader(e: &mut Effects, b: &Leader) {
    let ranged = UnitClass::Ranged.i();
    e.all.att *= b.att;
    e.loot_factor *= b.loot;
    e.opening.def *= b.opening_def;
    e.all.att_loss *= b.att_loss;
    e.opening.def_class[ranged] *= b.ranged_def_opening;
    e.all.def_class[ranged] *= b.ranged_def;
}

/// Everything a plan, the defender's traits and the defender's doctrine do to a battle. `traits` are those that
/// count: the real ones in a battle, only the known ones in a forecast.
pub fn plan_effects(plan: &BattlePlan, traits: &[Trait], doctrine: Doctrine) -> Effects {
    let mut e = Effects::neutral();
    let has = |t: Trait| traits.contains(&t);
    let mut triggered = Vec::new();
    let mut trigger = |t: Trait, result: Outcome| triggered.push(Triggered { r#trait: t, result });
    use Outcome::*;

    if has(Trait::Veterans) {
        e.all.def *= 1.15;
        trigger(Trait::Veterans, Punished);
    }
    match plan.approach {
        Approach::Frontal => {
            if has(Trait::Moat) {
                e.all.def *= 1.3;
                trigger(Trait::Moat, Punished);
            }
        }
        Approach::Flank => {
            e.wall_factor *= 0.5;
            if has(Trait::WeakFlankGate) {
                e.all.att *= 1.25;
                trigger(Trait::WeakFlankGate, Exploited);
            }
            if has(Trait::Watchful) {
                e.all.att *= 0.8;
                trigger(Trait::Watchful, Punished);
            }
        }
        Approach::Night => {
            e.all.def *= 0.9;
            e.all.att *= 0.95;
            if has(Trait::RevellingGarrison) {
                e.all.def *= 0.65;
                trigger(Trait::RevellingGarrison, Exploited);
            }
            if has(Trait::Watchful) {
                e.all.att *= 0.75;
                trigger(Trait::Watchful, Punished);
            }
            if has(Trait::Moat) {
                e.all.def *= 1.3;
                trigger(Trait::Moat, Punished);
            }
        }
        Approach::Siege => {
            e.extra_hours += 1.0;
            e.ram_factor *= 2.0;
            if has(Trait::RottenPalisade) {
                e.wall_factor = 0.0;
                e.all.def *= 0.85;
                trigger(Trait::RottenPalisade, Exploited);
            }
            if has(Trait::LowStores) {
                e.all.def *= 0.7;
                trigger(Trait::LowStores, Exploited);
            }
        }
    }
    let (ranged, cavalry) = (UnitClass::Ranged.i(), UnitClass::Cavalry.i());
    match plan.opening {
        Opening::Advance => {}
        Opening::Volley => e.opening.att_class[ranged] *= 1.5,
        Opening::Charge => {
            if has(Trait::BristlingSpears) {
                e.opening.att_class[cavalry] *= 0.6;
                trigger(Trait::BristlingSpears, Punished);
            } else {
                e.opening.att_class[cavalry] *= 1.3;
            }
            if has(Trait::ExposedArchers) {
                e.opening.def_class[ranged] *= 0.5;
                e.all.def_class[ranged] *= 0.85;
                trigger(Trait::ExposedArchers, Exploited);
            }
        }
        Opening::Feint => {
            if has(Trait::RashCommander) {
                e.wall_factor = 0.0;
                e.all.def *= 0.85;
                trigger(Trait::RashCommander, Exploited);
            } else if has(Trait::Veterans) {
                e.opening.att *= 0.85;
                e.seen_through = true;
            } else {
                e.opening.att *= 0.9;
            }
        }
        Opening::Shield => {
            e.opening.att_loss *= 0.6;
            e.opening.att *= 0.85;
        }
    }
    match doctrine {
        Doctrine::Hold => {}
        Doctrine::Sally => {
            e.wall_factor = 0.0;
            e.opening.def *= 1.25;
        }
        Doctrine::Evacuate => {
            e.loot_factor = 0.4;
            e.all.def *= 0.85;
        }
        Doctrine::Hide => e.defenders_fight = false,
    }
    e.triggered = triggered;
    e
}

// ---------- the fight ----------

/// Attackers break when this share of the army is left.
const ATTACKER_BREAKS_AT: f64 = 0.15;

/// How hard each round hits, when defenders break, and how long a battle can last. Raiders want loot, not a
/// slaughter: lighter rounds, and defenders flee early. Total losses depend on the power ratio, not on intensity.
struct Rules {
    intensity: f64,
    defender_breaks_at: f64,
    max_rounds: usize,
}
const RAID: Rules = Rules { intensity: 0.15, defender_breaks_at: 0.4, max_rounds: 10 };
const ASSAULT: Rules = Rules { intensity: 0.2, defender_breaks_at: 0.15, max_rounds: 16 };

static WALLS: LazyLock<[f64; 64]> = LazyLock::new(|| std::array::from_fn(|l| pow(1.035, l as f64)));
/// Defense multiplier of a wall.
pub fn wall_bonus(level: f64) -> f64 {
    if level.fract() == 0.0 && (0.0..64.0).contains(&level) { WALLS[level as usize] } else { pow(1.035, level) }
}

/// Attack by kind: infantry (with siege and beasts), cavalry, archers.
type Parts = [f64; 3];
pub fn attack_parts(u: &Units, mods: &Mods) -> Parts {
    let mut out = [0.0; 3];
    for (i, n) in u.0.iter().enumerate().filter(|(_, n)| **n != 0.0) {
        let d = &UNITS[i];
        let kind = match d.class {
            UnitClass::Cavalry => 1,
            UnitClass::Ranged => 2,
            _ => 0,
        };
        out[kind] += n * d.attack * mods.att_class[d.class.i()] * mods.att_unit.0[i] * if d.mounted { mods.att_mounted } else { 1.0 };
    }
    out.map(|p| p * mods.att)
}
/// Defense of the units alone. Each defender's three values are weighted by how the attack is made up.
fn unit_defense(defender: &Units, attacker: &Units, mods: &Mods) -> f64 {
    let p = attack_parts(attacker, &NEUTRAL);
    let total = p[0] + p[1] + p[2];
    let w = if total > 0.0 { p.map(|x| x / total) } else { [1.0, 0.0, 0.0] };
    let mut sum = 0.0;
    for (i, n) in defender.0.iter().enumerate().filter(|(_, n)| **n != 0.0) {
        let d = &UNITS[i];
        sum += n * (d.def_inf * w[0] + d.def_cav * w[1] + d.def_arch * w[2]) * mods.def_class[d.class.i()] * mods.def_unit.0[i];
    }
    sum * mods.def
}
fn combine(a: &Mods, b: &Mods) -> Mods {
    let times = |a: [f64; 6], b: [f64; 6]| std::array::from_fn(|i| a[i] * b[i]);
    let units = |a: Units, b: Units| Units(std::array::from_fn(|i| a.0[i] * b.0[i]));
    Mods {
        att: a.att * b.att,
        def: a.def * b.def,
        att_class: times(a.att_class, b.att_class),
        def_class: times(a.def_class, b.def_class),
        att_mounted: a.att_mounted * b.att_mounted,
        att_loss: a.att_loss * b.att_loss,
        att_unit: units(a.att_unit, b.att_unit),
        def_unit: units(a.def_unit, b.def_unit),
    }
}

/// Wall levels a number of Rams knock down. Higher walls take more Rams per level.
pub fn ram_damage(rams: f64, wall: f64, factor: f64) -> f64 {
    if wall <= 0.0 || rams <= 0.0 { 0.0 } else { wall.min((rams * factor) / (10.0 + 2.5 * wall)) }
}
/// Building levels surviving Catapults knock down. Bigger buildings take more.
pub fn catapult_damage(catapults: f64, level: f64) -> f64 {
    if level <= 0.0 || catapults <= 0.0 { 0.0 } else { level.min((catapults / (15.0 + 2.5 * level)).floor()) }
}
/// Defense power of a village (units and base, times the wall), plainly reckoned.
pub fn defense_power(defender: &Units, attacker: &Units, wall: f64) -> f64 {
    let left = (wall - ram_damage(attacker[Unit::Ram], wall, 1.0)).max(0.0);
    (BASE_VILLAGE_DEFENSE + unit_defense(defender, attacker, &NEUTRAL)) * wall_bonus(left)
}

/// Losses for a fraction. The loser's are rounded at random, so small armies still lose whole units fairly;
/// the winner's to the nearest unit, so an overwhelming win costs nobody.
fn losses_for(u: &Units, lost: f64, rng: Option<&mut Rng>) -> Units {
    let f = lost.clamp(0.0, 1.0);
    match rng {
        Some(rng) => Units(std::array::from_fn(|i| {
            let exact = u.0[i] * f;
            let whole = exact.floor();
            u.0[i].min(whole + if rng.next() < exact - whole { 1.0 } else { 0.0 })
        })),
        None => u.map(|n| n.min(round(n * f))),
    }
}
/// Tops losses up to a share of the army, taking the extra dead from the units with the most still standing.
fn at_least(mut losses: Units, army: &Units, share: f64) -> Units {
    if share <= 0.0 {
        return losses;
    }
    let mut missing = round(army.total() * share) - losses.total();
    while missing > 0.0 {
        let left = |i: usize| army.0[i] - losses.0[i];
        let mut most: Option<usize> = None;
        for i in 0..army.0.len() {
            if left(i) > most.map_or(0.0, left) {
                most = Some(i);
            }
        }
        let Some(i) = most else { break };
        losses.0[i] += 1.0;
        missing -= 1.0;
    }
    losses
}

/// Everything about a battle that chance does not touch, so a forecast of many battles works it out once.
pub struct Battle {
    raid: bool,
    attacker: Units,
    defenders: Units,
    defender_count: f64,
    defender_cavalry: f64,
    retreat_at: f64,
    wall_knocked: f64,
    /// Defense multiplier of what is left of the wall.
    wall: f64,
    /// The attacker's loss multiplier, and each side's full strength, in the opening and in the clashes.
    att_loss: [f64; 2],
    attack: [f64; 2],
    defense: [f64; 2],
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fight {
    pub attacker_won: bool,
    /// Wall levels the Rams knocked down (fractional).
    pub wall_knocked: f64,
    pub result: BattleResult,
    pub rounds: Vec<BattleRound>,
    /// Power in the first round, for reports.
    pub attack_power: f64,
    pub defense_power: f64,
    pub luck: f64,
    pub attacker_losses: Units,
    pub defender_losses: Units,
}
/// How a battle ran, in shares of each side; whole troops come later.
struct Clash {
    result: BattleResult,
    won: bool,
    /// Share of each side still standing.
    a: f64,
    d: f64,
    /// The least share of itself the winner loses.
    attacker_floor: f64,
    defender_floor: f64,
    first_a: f64,
    first_d: f64,
    luck: f64,
}
/// What a clan's captains expect: the chance to win and the middle share each side loses.
pub struct Reckoning {
    pub win_chance: f64,
    pub loss: f64,
    pub killed: f64,
}

impl Battle {
    pub fn new(mission: March, attacker: &Units, defender: &Units, wall_level: i32, e: &Effects, retreat_at: f64) -> Battle {
        let defenders = if e.defenders_fight { *defender } else { Units::NONE };
        // Rams batter the wall before the lines meet; what is left counts (times plan and culture).
        let level = wall_level as f64;
        let wall_knocked = ram_damage(attacker[Unit::Ram], level, e.ram_factor);
        let opening = combine(&e.all, &e.opening);
        let defender_count = defenders.total();
        let mounted: f64 = defenders.0.iter().zip(&UNITS).filter(|(_, d)| d.mounted).map(|(n, _)| n).sum();
        // The troop mixes never change inside a battle (losses are tracked as shares).
        let stages = [&opening, &e.all];
        let sum = |p: Parts| p[0] + p[1] + p[2];
        Battle {
            raid: mission == March::Raid,
            attacker: *attacker,
            defenders,
            defender_count,
            defender_cavalry: if defender_count > 0.0 { mounted / defender_count } else { 0.0 },
            retreat_at,
            wall_knocked,
            wall: wall_bonus((level - wall_knocked).max(0.0) * e.wall_factor),
            att_loss: stages.map(|m| m.att_loss),
            attack: stages.map(|m| sum(attack_parts(attacker, m))),
            defense: stages.map(|m| unit_defense(&defenders, attacker, m)),
        }
    }

    /// Round 1 is the opening, then clashes. Each round both sides lose a share of their remaining troops: with
    /// s = A^k / (A^k + D^k), the defender 2·w·s and the attacker 2·w·(1−s), where w is the round's intensity.
    /// It ends when a side breaks, the attacker reaches the retreat point, or time runs out.
    fn clash(&self, rng: &mut Rng, mut rounds: Option<&mut Vec<BattleRound>>) -> Clash {
        use BattleResult::*;
        let rules = if self.raid { RAID } else { ASSAULT };
        let luck = (rng.next() * 2.0 - 1.0) * MAX_LUCK;
        let (mut a, mut d) = (1.0, 1.0);
        let (mut first_a, mut first_d) = (0.0, 0.0);
        let mut result = None;
        if self.defender_count <= 0.0 {
            result = Some(Undefended);
        } else if !self.attacker.any() || self.attack[1] == 0.0 {
            result = Some(AttackerRouted);
            a = 0.0;
        }
        let mut round_no = 0;
        while result.is_none() && round_no < rules.max_rounds {
            let phase = round_no.min(1);
            let noise = 1.0 + (rng.next() * 2.0 - 1.0) * ROUND_NOISE;
            let att = a * self.attack[phase] * (1.0 + luck) * noise;
            let def = (BASE_VILLAGE_DEFENSE + d * self.defense[phase]) * self.wall;
            if round_no == 0 {
                (first_a, first_d) = (att, def);
            }
            let w = pow15(att);
            let s = w / (w + pow15(def));
            a *= 1.0 - (2.0 * rules.intensity * (1.0 - s) * self.att_loss[phase]).min(1.0);
            d *= 1.0 - (2.0 * rules.intensity * s).min(1.0);
            if let Some(rounds) = &mut rounds {
                let phase = if phase == 0 { RoundPhase::Opening } else { RoundPhase::Clash };
                rounds.push(BattleRound { phase, attack_power: round(att), defense_power: round(def), attacker_alive: a, defender_alive: d });
            }
            if d <= rules.defender_breaks_at {
                result = Some(if self.raid { DefendersRouted } else { DefendersWiped });
            } else if a <= ATTACKER_BREAKS_AT {
                result = Some(AttackerRouted);
            } else if 1.0 - a >= self.retreat_at {
                result = Some(AttackerRetreated);
            }
            round_no += 1;
        }
        // Out of time: a raid simply withdraws; an assault is decided by who is ahead.
        let result = result.unwrap_or(if self.raid {
            Stalemate
        } else if a >= d {
            DefendersWiped
        } else {
            AttackerRouted
        });
        // Aftermath and pursuit.
        match result {
            DefendersWiped => d = 0.0,
            AttackerRouted => a = if self.raid { a * (1.0 - (0.2 + 0.4 * self.defender_cavalry) * d) } else { 0.0 },
            // Defending riders cut down part of the retreating army.
            AttackerRetreated => a *= 1.0 - (0.1 + 0.3 * self.defender_cavalry) * d,
            _ => {}
        }
        let won = matches!(result, Undefended | DefendersRouted | DefendersWiped);
        // Natural casualties: whoever wins still pays for it. The winner loses at least x = (loser ÷ winner)^1.5 of
        // its army in an assault, and x ÷ (1 + x) of it in a raid. An empty village costs nothing.
        let (mut attacker_floor, mut defender_floor) = (0.0, 0.0);
        if !matches!(result, Undefended | Stalemate) {
            let (att, def) = self.strengths(first_a, first_d);
            if att > 0.0 && def > 0.0 {
                let x = pow15(if won { def / att } else { att / def });
                let share = (if self.raid { x / (1.0 + x) } else { x }).min(1.0);
                *(if won { &mut attacker_floor } else { &mut defender_floor }) = share;
            }
        }
        Clash { result, won, a, d, attacker_floor, defender_floor, first_a, first_d, luck }
    }
    /// Both powers as they first met, or as they would have.
    fn strengths(&self, a: f64, d: f64) -> (f64, f64) {
        (if a != 0.0 { a } else { self.attack[1] }, if d != 0.0 { d } else { BASE_VILLAGE_DEFENSE * self.wall })
    }
    pub fn fight(&self, rng: &mut Rng, write: bool) -> Fight {
        let mut rounds = Vec::new();
        let c = self.clash(rng, write.then_some(&mut rounds));
        let (att, def) = self.strengths(c.first_a, c.first_d);
        let attackers = losses_for(&self.attacker, 1.0 - c.a, (!c.won).then_some(&mut *rng));
        let defenders = losses_for(&self.defenders, 1.0 - c.d, (c.won || c.result == BattleResult::Stalemate).then_some(rng));
        Fight {
            attacker_won: c.won,
            wall_knocked: self.wall_knocked,
            result: c.result,
            rounds,
            attack_power: round(att),
            defense_power: round(def),
            luck: c.luck,
            attacker_losses: at_least(attackers, &self.attacker, c.attacker_floor),
            defender_losses: at_least(defenders, &self.defenders, c.defender_floor),
        }
    }
    /// Fights a number of times in shares only: much faster than counting every soldier.
    pub fn reckon(&self, samples: usize, rng: &mut Rng) -> Reckoning {
        let mut wins = 0.0;
        let (mut loss, mut killed) = (Vec::with_capacity(samples), Vec::with_capacity(samples));
        for _ in 0..samples {
            let c = self.clash(rng, None);
            wins += f64::from(c.won);
            loss.push((1.0 - c.a).max(c.attacker_floor));
            killed.push(if self.defender_count > 0.0 { (1.0 - c.d).max(c.defender_floor) } else { 1.0 });
        }
        let middle = |xs: &mut Vec<f64>| *xs.select_nth_unstable_by(samples / 2, |x, y| by(*x, *y)).1;
        Reckoning { win_chance: wins / samples as f64, loss: middle(&mut loss), killed: middle(&mut killed) }
    }
}

/// Takes as much as the survivors can carry, spread evenly over the four resources.
pub fn take_loot(stock: &Res, survivors: &Units, loot_factor: f64, carry_factor: f64, hidden: f64) -> Res {
    let available = stock.map(|x| ((x - hidden).max(0.0) * loot_factor).floor());
    let mut loot = Res::NONE;
    let mut capacity = (survivors.carry() * carry_factor).floor();
    for _ in 0..4 {
        let open: Vec<usize> = (0..4).filter(|k| available.0[*k] - loot.0[*k] > 0.0).collect();
        if capacity <= 0.0 || open.is_empty() {
            break;
        }
        let share = (capacity / open.len() as f64).floor();
        if share == 0.0 {
            break;
        }
        for k in open {
            let take = share.min(available.0[k] - loot.0[k]);
            loot.0[k] += take;
            capacity -= take;
        }
    }
    loot
}
