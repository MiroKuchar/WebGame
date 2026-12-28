import type { Resources } from '../data/resources';
import { ADVISOR_SAMPLES, DEFAULT_SAMPLES } from '../data/rules';
import { defaultPlan, type ApproachId, type BattlePlan, type DoctrineId, type OpeningId } from '../data/tactics';
import type { TraitId } from '../data/traits';
import type { UnitClass, UnitCounts, UnitId } from '../data/units';
import { rule } from './core';
import type { DefenderEstimate } from './intel';
import type { RealmMods } from './realm';
import type { BattleMission, BattleResult, BattleRound, Owner, TriggeredTrait } from './types';

// ---------- plans ----------

/** Multipliers for one stage of a battle. */
export interface Mods {
  att: number;
  def: number;
  attClass: Record<UnitClass, number>;
  defClass: Record<UnitClass, number>;
  /** Attack multiplier for mounted units (on top of their class). */
  attMounted: number;
  /** Multiplies the attacker's losses. */
  attLoss: number;
  /** Attack and defense multiplier per unit (Smithy research). */
  attUnit: Record<UnitId, number>;
  defUnit: Record<UnitId, number>;
}

export interface BattleEffects {
  /** Applies to every round. */
  all: Mods;
  /** Applies on top of `all` in the opening round only. */
  opening: Mods;
  /** Multiplies the wall level (0 = wall ignored). */
  wallFactor: number;
  /** Multiplies how many wall levels the attacker's Rams knock down. */
  ramFactor: number;
  /** Share of the defender's stock that can be looted. */
  lootFactor: number;
  /** Multiplies what the attackers can carry. */
  carryFactor: number;
  /** False when the defenders hide and do not fight. */
  defendersFight: boolean;
  /** Extra turns before the army arrives. */
  extraHours: number;
  triggered: TriggeredTrait[];
  /** Human-readable list of what the plan does here. */
  notes: string[];
}

/** What the Hero adds to an army they lead. */
export interface LeaderBonus {
  att: number;
  loot: number;
  /** Defense multiplier in the opening (Ambusher). */
  openingDef: number;
  /** Attacker loss multiplier (Warcaller). */
  attLoss: number;
  /** Defending archers' multiplier in the opening and after (Trickster). */
  rangedDefOpening: number;
  rangedDef: number;
}

/** Why an approach or an opening can't be used with these troops, or null if it can. */
export const approachBlocker = (approach: ApproachId, troops: UnitCounts): string | null => rule('approachBlocker', approach, troops);
export const openingBlocker = (opening: OpeningId, troops: UnitCounts): string | null => rule('openingBlocker', opening, troops);
/** What a plan does against a village with these traits and this doctrine. */
export const planEffects = (plan: BattlePlan, traits: readonly TraitId[], doctrine: DoctrineId = 'hold'): BattleEffects => rule('planEffects', plan, traits, doctrine);

// ---------- battle ----------

export interface BattleOutcome {
  attackerWon: boolean;
  /** Wall levels the Rams knocked down during the battle (fractional). */
  wallKnocked: number;
  result: BattleResult;
  rounds: BattleRound[];
  /** Power in the first round, for reports. */
  attackPower: number;
  defensePower: number;
  luck: number;
  attackerLosses: UnitCounts;
  defenderLosses: UnitCounts;
}

/** Wall levels that Rams knock down, and building levels that Catapults do (fractional). */
export const ramDamage = (rams: number, wallLevel: number, factor = 1): number => rule('ramDamage', rams, wallLevel, factor);
export const catapultDamage = (catapults: number, level: number): number => rule('catapultDamage', catapults, level);
/** How strongly these defenders stand against these attackers, behind a wall. */
export const defensePower = (defender: UnitCounts, attacker: UnitCounts, wallLevel: number): number => rule('defensePower', defender, attacker, wallLevel);
/** What the survivors carry home. */
export const takeLoot = (stock: Resources, survivors: UnitCounts, lootFactor = 1, carryFactor = 1, hidden = 0): Resources => rule('takeLoot', stock, survivors, lootFactor, carryFactor, hidden);
/** Attack multiplier of a tribe that sets upon a much smaller one. */
export const morale = (attackerPeople: number, defenderPeople: number, defender: Owner): number => rule('morale', attackerPeople, defenderPeople, defender);

// ---------- forecasts ----------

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
  defenders: Pick<DefenderEstimate, 'belief'>;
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

const forecast = <T extends Partial<PredictParams>>(p: T) => ({ ...p, defenders: p.defenders?.belief });

/** Fights the battle many times over, against what the defenders might be. */
export const predictBattle = (p: PredictParams, samples = DEFAULT_SAMPLES, seed = 1): Prediction => rule('predict', forecast(p), samples, seed);

export interface Advice {
  plan: BattlePlan;
  prediction: Prediction;
  score: number;
}

/** The best plan these troops allow, going by what the player knows. With `screenSamples`, plans are first weighed with that few battles. */
export const advise = (p: Omit<PredictParams, 'plan'>, retreatAt = defaultPlan(p.mission).retreatAt, samples = ADVISOR_SAMPLES, screenSamples?: number): Advice =>
  rule('advise', forecast(p), retreatAt, samples, screenSamples ?? null);
