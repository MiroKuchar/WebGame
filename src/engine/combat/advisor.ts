import { APPROACH_IDS, defaultPlan, OPENING_IDS, type BattlePlan } from '../../data/tactics';
import { approachBlocker, openingBlocker } from './modifiers';
import { predictBattle, type PredictParams, type Prediction } from './predict';

export const ADVISOR_SAMPLES = 80;

export interface Advice {
  plan: BattlePlan;
  prediction: Prediction;
  score: number;
}

/** How much the Advisor likes an outcome: winning matters most, then keeping troops alive, then speed. */
export function scorePrediction(p: Prediction): number {
  return p.winChance * 100 - p.attackerLoss.p50 * 70 - p.effects.extraTurns * 4;
}

/**
 * Tries every approach and opening the troops allow
 * and returns the plan with the best expected result. It only knows what the player knows.
 */
export function advise(params: Omit<PredictParams, 'plan'>, retreatAt = defaultPlan(params.mission).retreatAt, samples = ADVISOR_SAMPLES, screenSamples?: number): Advice {
  // A quick screen: every plan with a few battles, then only the best one with the full count.
  if (screenSamples && screenSamples < samples) {
    const { plan } = advise(params, retreatAt, screenSamples);
    const prediction = predictBattle({ ...params, plan }, samples, 7);
    return { plan, prediction, score: scorePrediction(prediction) };
  }
  let best: Advice | null = null;
  for (const approach of APPROACH_IDS) {
    if (approachBlocker(approach, params.attacker)) continue;
    for (const opening of OPENING_IDS) {
      if (openingBlocker(opening, params.attacker)) continue;
      const plan: BattlePlan = { approach, opening, retreatAt };
      // Same seed for every plan, so differences come from the plan, not from luck.
      const prediction = predictBattle({ ...params, plan }, samples, 7);
      const score = scorePrediction(prediction);
      if (!best || score > best.score + 1e-9) best = { plan, prediction, score };
    }
  }
  // Frontal + steady advance is always allowed, so best is set.
  return best!;
}
