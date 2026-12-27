import { RESOURCE_KEYS } from '../../data/resources';
import type { BattlePlan, DoctrineId } from '../../data/tactics';
import type { TraitId } from '../../data/traits';
import type { UnitCounts } from '../../data/units';
import { carryCapacity, subUnits, totalUnits } from '../army';
import { spoilsFor } from '../oasis';
import { envoyLoyaltyHit } from '../conquest';
import { applyRealm, type RealmMods } from '../realm';
import type { DefenderEstimate } from '../intel';
import { createRng } from '../rng';
import type { BattleMission, BattleResult } from '../types';
import { applyLeader, planEffects, type BattleEffects, type LeaderBonus } from './modifiers';
import { fight, prepareBattle, takeLoot, type PreparedBattle } from './simulate';

export const DEFAULT_SAMPLES = 200;

export interface Quantiles {
  p10: number;
  p50: number;
  p90: number;
}

export interface Prediction {
  samples: number;
  /** 0..1 */
  winChance: number;
  /** Share of the attacking army lost. */
  attackerLoss: Quantiles;
  /** Units lost by the attacker. */
  attackerLossUnits: Quantiles;
  /** Share of the defenders lost. */
  defenderLoss: Quantiles;
  loot: Quantiles;
  /** How often each result happened (0..1). */
  results: Partial<Record<BattleResult, number>>;
  /** Chance the village changes hands (assaults with Nobles). */
  captureChance: number;
  /** Attack multiplier from morale. */
  morale: number;
  /** What the plan does, given the known traits. */
  effects: BattleEffects;
}

export interface PredictParams {
  mission: BattleMission;
  attacker: UnitCounts;
  plan: BattlePlan;
  defenders: Pick<DefenderEstimate, 'sample'>;
  /** Traits to account for (for the player: only the known ones). */
  traits: readonly TraitId[];
  doctrine?: DoctrineId;
  /** Expected loyalty of the target (for Nobles). Default 100. */
  loyalty?: number;
  /** Attack multiplier from morale. Default 1. */
  morale?: number;
  /** The Hero leads the army. */
  leader?: LeaderBonus;
  /** Cultures and relics of both sides. */
  realm?: RealmMods;
  /** Of each resource, what the target's Hiding Place keeps from raiders. */
  hidden?: number;
}

function quantiles(values: number[]): Quantiles {
  const v = [...values].sort((a, b) => a - b);
  const at = (q: number) => v[Math.min(v.length - 1, Math.floor(q * v.length))] ?? 0;
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}

/**
 * Monte Carlo over the real battle simulation. Every sample draws a plausible version
 * of the defenders from the intel, so poor or old intel shows up as wider ranges.
 */
export function predictBattle(p: PredictParams, samples = DEFAULT_SAMPLES, seed = 1): Prediction {
  const rng = createRng(seed);
  const effects = planEffects(p.plan, p.traits, p.doctrine ?? 'hold');
  applyRealm(effects, p.realm);
  const moraleFactor = p.morale ?? 1;
  effects.all.att *= moraleFactor;
  applyLeader(effects, p.leader);
  const total = totalUnits(p.attacker);
  let wins = 0;
  let captures = 0;
  const attLoss: number[] = [];
  const attLossUnits: number[] = [];
  const defLoss: number[] = [];
  const loot: number[] = [];
  const results: Partial<Record<BattleResult, number>> = {};

  let battle: PreparedBattle | null = null;
  for (let i = 0; i < samples; i++) {
    const d = p.defenders.sample(rng);
    // The same defenders as in the last sample (a clan's fixed belief) need no new preparation.
    if (!battle || battle.input.defender !== d.troops || battle.input.wallLevel !== d.wall) {
      battle = prepareBattle({ mission: p.mission, attacker: p.attacker, defender: d.troops, wallLevel: d.wall, effects, retreatAt: p.plan.retreatAt });
    }
    const o = fight(battle, rng);
    if (o.attackerWon) wins++;
    results[o.result] = (results[o.result] ?? 0) + 1 / samples;
    const lost = totalUnits(o.attackerLosses);
    attLossUnits.push(lost);
    attLoss.push(total > 0 ? lost / total : 0);
    const defTotal = totalUnits(d.troops);
    defLoss.push(defTotal > 0 ? totalUnits(o.defenderLosses) / defTotal : 1);
    const survivors = subUnits(p.attacker, o.attackerLosses);
    const captured =
      p.mission === 'assault' && o.attackerWon && survivors.noble > 0 && (p.loyalty ?? 100) - envoyLoyaltyHit(rng, survivors.noble, p.realm?.envoy) <= 0;
    if (captured) captures++;
    let taken = 0;
    if (o.attackerWon && !captured) {
      const l = takeLoot(d.resources, survivors, effects.lootFactor, effects.carryFactor, p.hidden ?? 0);
      taken = RESOURCE_KEYS.reduce((s, k) => s + l[k], 0);
    }
    // Slain beasts leave hides and meat, as much as the survivors can still carry (as in the real battle).
    const slain = spoilsFor(o.defenderLosses);
    const spoils = RESOURCE_KEYS.reduce((s, k) => s + slain[k], 0);
    if (spoils > 0) taken += Math.min(spoils, Math.max(0, Math.floor(carryCapacity(survivors) * effects.carryFactor) - taken));
    loot.push(taken);
  }

  return {
    samples,
    winChance: wins / samples,
    attackerLoss: quantiles(attLoss),
    attackerLossUnits: quantiles(attLossUnits),
    defenderLoss: quantiles(defLoss),
    loot: quantiles(loot),
    results,
    captureChance: captures / samples,
    morale: moraleFactor,
    effects,
  };
}
