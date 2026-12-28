//! Forecasts: the real battle fought many times against what is known of the defenders, and the Advisor who
//! compares the plans that way.
use crate::battle::*;
use crate::conquest::noble_loyalty_hit;
use crate::data::*;
use crate::intel::Belief;
use crate::kit::*;
use crate::oasis::spoils_for;
use crate::realm::{RealmMods, apply_realm};
use crate::state::*;
use crate::world::Rng;

#[derive(Clone, Copy, serde::Serialize)]
pub struct Quantiles {
    pub p10: f64,
    pub p50: f64,
    pub p90: f64,
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Prediction {
    pub samples: usize,
    pub win_chance: f64,
    /// Share of the attacking army lost, and how many units.
    pub attacker_loss: Quantiles,
    pub attacker_loss_units: Quantiles,
    pub defender_loss: Quantiles,
    pub loot: Quantiles,
    /// How often each result happened.
    pub results: Map<BattleResult, f64>,
    /// Chance the village changes hands (assaults with Nobles).
    pub capture_chance: f64,
    pub morale: f64,
    pub effects: Effects,
}
/// What a forecast is about; the plan comes separately, so that plans can be compared.
pub struct Prospect<'a> {
    pub mission: March,
    pub attacker: Units,
    pub defenders: &'a Belief,
    /// Traits to account for (for the player: only the known ones).
    pub traits: &'a [Trait],
    pub doctrine: Doctrine,
    /// Expected loyalty of the target.
    pub loyalty: f64,
    pub morale: f64,
    pub leader: Option<Leader>,
    pub realm: Option<RealmMods>,
    /// Of each resource, what the target's Hiding Place keeps from raiders.
    pub hidden: f64,
}

fn quantiles(mut v: Vec<f64>) -> Quantiles {
    v.sort_unstable_by(|a, b| by(*a, *b));
    let at = |q: f64| v.get((v.len().max(1) - 1).min((q * v.len() as f64).floor() as usize)).copied().unwrap_or(0.0);
    Quantiles { p10: at(0.1), p50: at(0.5), p90: at(0.9) }
}

impl Prospect<'_> {
    fn effects(&self, plan: &BattlePlan) -> Effects {
        let mut e = plan_effects(plan, self.traits, self.doctrine);
        if let Some(realm) = &self.realm {
            apply_realm(&mut e, realm);
        }
        e.all.att *= self.morale;
        if let Some(leader) = &self.leader {
            apply_leader(&mut e, leader);
        }
        e
    }
    /// Fights many battles. Poor or old intel shows up as wider ranges.
    pub fn predict(&self, plan: &BattlePlan, samples: usize, seed: u32) -> Prediction {
        let mut rng = Rng(seed);
        let effects = self.effects(plan);
        let total = self.attacker.total();
        let (mut wins, mut captures) = (0.0, 0.0);
        let mut attacker_loss = Vec::with_capacity(samples);
        let mut attacker_loss_units = Vec::with_capacity(samples);
        let mut defender_loss = Vec::with_capacity(samples);
        let mut loot = Vec::with_capacity(samples);
        let mut results: Map<BattleResult, f64> = Map::default();
        let prepare = |d: &crate::intel::Defenders| Battle::new(self.mission, &self.attacker, &d.troops, d.wall, &effects, plan.retreat_at);
        // Defenders that are always the same are prepared for once.
        let fixed = match self.defenders {
            Belief::Fixed(d) => Some((*d, prepare(d))),
            Belief::Guess(_) => None,
        };
        for _ in 0..samples {
            let drawn;
            let (d, battle) = match (&fixed, self.defenders) {
                (Some((d, battle)), _) => (d, battle),
                (None, Belief::Guess(g)) => {
                    let d = g.sample(&mut rng);
                    drawn = (d, prepare(&d));
                    (&drawn.0, &drawn.1)
                }
                (None, Belief::Fixed(_)) => unreachable!(),
            };
            let o = battle.fight(&mut rng, false);
            wins += f64::from(o.attacker_won);
            *results.entry(o.result).or_default() += 1.0 / samples as f64;
            let lost = o.attacker_losses.total();
            attacker_loss_units.push(lost);
            attacker_loss.push(if total > 0.0 { lost / total } else { 0.0 });
            let defenders = d.troops.total();
            defender_loss.push(if defenders > 0.0 { o.defender_losses.total() / defenders } else { 1.0 });
            let survivors = self.attacker.less(&o.attacker_losses);
            let nobles = survivors[Unit::Noble];
            let captured =
                self.mission == March::Assault && o.attacker_won && nobles > 0.0 && self.loyalty - noble_loyalty_hit(&mut rng, nobles, self.realm.map_or(1.0, |r| r.noble)) <= 0.0;
            captures += f64::from(captured);
            let mut taken = 0.0;
            if o.attacker_won && !captured {
                taken = take_loot(&d.resources, &survivors, effects.loot_factor, effects.carry_factor, self.hidden).sum();
            }
            // Slain beasts leave hides and meat, as much as the survivors can still carry.
            let spoils = spoils_for(&o.defender_losses).sum();
            if spoils > 0.0 {
                taken += spoils.min(((survivors.carry() * effects.carry_factor).floor() - taken).max(0.0));
            }
            loot.push(taken);
        }
        Prediction {
            samples,
            win_chance: wins / samples as f64,
            attacker_loss: quantiles(attacker_loss),
            attacker_loss_units: quantiles(attacker_loss_units),
            defender_loss: quantiles(defender_loss),
            loot: quantiles(loot),
            results,
            capture_chance: captures / samples as f64,
            morale: self.morale,
            effects,
        }
    }
    /// Tries every approach and opening the troops allow, and returns the plan with the best expected result.
    /// With `screen`, every plan gets a few battles first and only the best one the full count.
    pub fn advise(&self, retreat_at: f64, samples: usize, screen: Option<usize>) -> Advice {
        if let Some(few) = screen.filter(|n| *n > 0 && *n < samples) {
            let Advice { plan, .. } = self.advise(retreat_at, few, None);
            let prediction = self.predict(&plan, samples, 7);
            return Advice { plan, score: prediction.score(), prediction };
        }
        // Frontal and steady advance are always allowed. Same seed for every plan, so differences come from the plan.
        let plans = Approach::ALL.iter().filter(|a| approach_blocker(**a, &self.attacker).is_none()).flat_map(|approach| {
            let openings = Opening::ALL.iter().filter(|o| opening_blocker(**o, &self.attacker).is_none());
            openings.map(|opening| BattlePlan { approach: *approach, opening: *opening, retreat_at, catapult_target: None })
        });
        let mut best: Option<Advice> = None;
        for plan in plans {
            let prediction = self.predict(&plan, samples, 7);
            let score = prediction.score();
            if best.as_ref().is_none_or(|b| score > b.score + 1e-9) {
                best = Some(Advice { plan, prediction, score });
            }
        }
        best.expect("a frontal advance is always allowed")
    }
}
#[derive(serde::Serialize)]
pub struct Advice {
    pub plan: BattlePlan,
    pub prediction: Prediction,
    pub score: f64,
}
impl Prediction {
    /// How much the Advisor likes it: winning matters most, then keeping troops alive, then speed.
    pub fn score(&self) -> f64 {
        self.win_chance * 100.0 - self.attacker_loss.p50 * 70.0 - self.effects.extra_hours * 4.0
    }
}
