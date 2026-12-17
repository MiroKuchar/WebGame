import { wallBonus } from '../../data/buildings';
import { RESOURCE_KEYS, zeroResources, type Resources } from '../../data/resources';
import { attackKind, emptyUnits, UNIT_IDS, UNITS, type AttackKind, type UnitClass, type UnitCounts } from '../../data/units';
import { carryCapacity, totalUnits } from '../army';
import type { Rng } from '../rng';
import type { BattleMission, BattleResult, BattleRound } from '../types';
import { NEUTRAL_MODS, neutralEffects, type BattleEffects, type Mods } from './modifiers';

/** Every village defends a little on its own (militia, terrain). Multiplied by the wall. */
export const BASE_VILLAGE_DEFENSE = 10;
/** Exponent of the power ratio. Higher = the stronger side loses less. */
export const LOSS_EXPONENT = 1.5;
export const MAX_LUCK = 0.1;
/** Random swing of each round on top of the battle's luck. */
export const ROUND_NOISE = 0.05;

/** How hard each round hits, when defenders break, and how long a battle can last. */
const RULES: Record<BattleMission, { intensity: number; defenderBreaksAt: number; maxRounds: number }> = {
  // Raiders want loot, not a slaughter: lighter rounds, and defenders flee early.
  // Total losses depend on the power ratio, not on intensity; intensity only sets how
  // finely the battle is cut into rounds (and so how precisely a retreat point is hit).
  raid: { intensity: 0.15, defenderBreaksAt: 0.4, maxRounds: 10 },
  assault: { intensity: 0.2, defenderBreaksAt: 0.15, maxRounds: 16 },
};
/** Attackers break when this share of the army is left. */
const ATTACKER_BREAKS_AT = 0.15;

export interface BattleInput {
  mission: BattleMission;
  attacker: UnitCounts;
  defender: UnitCounts;
  wallLevel: number;
  effects?: BattleEffects;
  /** Attacker pulls back once this share is lost (1 = never). */
  retreatAt?: number;
}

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

const fighting = (u: UnitCounts) => UNIT_IDS.some((id) => u[id] > 0);

const combine = (a: Mods, b: Mods): Mods => ({
  att: a.att * b.att,
  def: a.def * b.def,
  attMounted: a.attMounted * b.attMounted,
  attLoss: a.attLoss * b.attLoss,
  attClass: Object.fromEntries(Object.keys(a.attClass).map((k) => [k, a.attClass[k as UnitClass] * b.attClass[k as UnitClass]])) as Mods['attClass'],
  defClass: Object.fromEntries(Object.keys(a.defClass).map((k) => [k, a.defClass[k as UnitClass] * b.defClass[k as UnitClass]])) as Mods['defClass'],
  attUnit: Object.fromEntries(UNIT_IDS.map((k) => [k, a.attUnit[k] * b.attUnit[k]])) as Mods['attUnit'],
  defUnit: Object.fromEntries(UNIT_IDS.map((k) => [k, a.defUnit[k] * b.defUnit[k]])) as Mods['defUnit'],
});

type Parts = Record<AttackKind, number>;
const sumParts = (p: Parts) => p.inf + p.cav + p.arch;

/** Attack of an army by kind: infantry (with siege and beasts), cavalry and archers. */
export function attackParts(u: UnitCounts, mods: Mods): Parts {
  const out: Parts = { inf: 0, cav: 0, arch: 0 };
  for (const id of UNIT_IDS) {
    const def = UNITS[id];
    out[attackKind(def.class)] += u[id] * def.attack * mods.attClass[def.class] * mods.attUnit[id] * (def.mounted ? mods.attMounted : 1);
  }
  return { inf: out.inf * mods.att, cav: out.cav * mods.att, arch: out.arch * mods.att };
}

/**
 * Defense of the units alone (no wall, no base). Each defender's three defense values are
 * weighted by how the attack is made up: against pure cavalry only defense against cavalry counts.
 */
function unitDefense(defender: UnitCounts, attacker: UnitCounts, mods: Mods): number {
  const p = attackParts(attacker, NEUTRAL_MODS);
  const total = sumParts(p);
  const w = total > 0 ? { inf: p.inf / total, cav: p.cav / total, arch: p.arch / total } : { inf: 1, cav: 0, arch: 0 };
  let d = 0;
  for (const id of UNIT_IDS) {
    const def = UNITS[id];
    d += defender[id] * (def.defInf * w.inf + def.defCav * w.cav + def.defArch * w.arch) * mods.defClass[def.class] * mods.defUnit[id];
  }
  return d * mods.def;
}

/** Wall levels a number of Rams knock down during a battle. Higher walls take more Rams per level. */
export const ramDamage = (rams: number, wallLevel: number, factor = 1): number =>
  wallLevel <= 0 || rams <= 0 ? 0 : Math.min(wallLevel, (rams * factor) / (2 + 0.5 * wallLevel));

/** Building levels surviving Catapults knock down. Bigger buildings take more. */
export const catapultDamage = (catapults: number, level: number): number =>
  level <= 0 || catapults <= 0 ? 0 : Math.min(level, Math.floor(catapults / (3 + 0.5 * level)));

/** Defense power of a village (units + base, times the wall). Used for display, the AI and tests. */
export function defensePower(defender: UnitCounts, attacker: UnitCounts, wallLevel: number): number {
  const wall = Math.max(0, wallLevel - ramDamage(attacker.ram, wallLevel));
  return (BASE_VILLAGE_DEFENSE + unitDefense(defender, attacker, NEUTRAL_MODS)) * wallBonus(wall);
}

const mountedCount = (u: UnitCounts) => UNIT_IDS.reduce((s, id) => s + (UNITS[id].mounted ? u[id] : 0), 0);

/** Losses for a fraction, with stochastic rounding so small armies still lose whole units fairly. */
function lossesFor(u: UnitCounts, lostFraction: number, rng: Rng): UnitCounts {
  const out = emptyUnits();
  const f = Math.min(1, Math.max(0, lostFraction));
  for (const id of UNIT_IDS) {
    const exact = u[id] * f;
    const whole = Math.floor(exact);
    out[id] = Math.min(u[id], whole + (rng.next() < exact - whole ? 1 : 0));
  }
  return out;
}

/**
 * Resolves a battle in rounds. Round 1 is the opening (opening modifiers apply), then clashes.
 * Each round both sides lose a share of their *remaining* troops. With s = A^k / (A^k + D^k),
 * the defender loses 2·w·s and the attacker 2·w·(1−s), where w is the round intensity.
 * The battle ends when a side breaks, the attacker reaches its retreat point, or time runs out.
 */
export function simulateBattle(input: BattleInput, rng: Rng): BattleOutcome {
  const effects = input.effects ?? neutralEffects();
  const rules = RULES[input.mission];
  const retreatAt = input.retreatAt ?? 1;
  const luck = (rng.next() * 2 - 1) * MAX_LUCK;
  const defenders = effects.defendersFight ? input.defender : emptyUnits();
  // Rams batter the wall before the lines meet; what is left counts (times plan and culture).
  const wallKnocked = ramDamage(input.attacker.ram, input.wallLevel, effects.ramFactor);
  const wall = wallBonus(Math.max(0, input.wallLevel - wallKnocked) * effects.wallFactor);
  const openingMods = combine(effects.all, effects.opening);
  // The troop mixes never change inside a battle (losses are tracked as shares), so each side's full
  // strength is worked out once for the opening and once for the clashes, not again every round.
  const fullAttack = [sumParts(attackParts(input.attacker, openingMods)), sumParts(attackParts(input.attacker, effects.all))];
  const fullDefense = [unitDefense(defenders, input.attacker, openingMods), unitDefense(defenders, input.attacker, effects.all)];

  let a = 1; // share of the attacker still fighting
  let d = 1; // share of the defender still fighting
  const rounds: BattleRound[] = [];
  let result: BattleResult | null = null;
  let firstA = 0;
  let firstD = 0;

  if (!fighting(defenders)) {
    result = 'undefended';
  } else if (!fighting(input.attacker) || fullAttack[1] === 0) {
    result = 'attackerRouted';
    a = 0;
  }

  for (let r = 0; result === null && r < rules.maxRounds; r++) {
    const mods = r === 0 ? openingMods : effects.all;
    const noise = 1 + (rng.next() * 2 - 1) * ROUND_NOISE;
    const phase = r === 0 ? 0 : 1;
    const A = a * fullAttack[phase] * (1 + luck) * noise;
    const D = (BASE_VILLAGE_DEFENSE + d * fullDefense[phase]) * wall;
    if (r === 0) {
      firstA = A;
      firstD = D;
    }
    const s = Math.pow(A, LOSS_EXPONENT) / (Math.pow(A, LOSS_EXPONENT) + Math.pow(D, LOSS_EXPONENT));
    a *= 1 - Math.min(1, 2 * rules.intensity * (1 - s) * mods.attLoss);
    d *= 1 - Math.min(1, 2 * rules.intensity * s);
    rounds.push({ phase: r === 0 ? 'opening' : 'clash', attackPower: Math.round(A), defensePower: Math.round(D), attackerAlive: a, defenderAlive: d });

    if (d <= rules.defenderBreaksAt) result = input.mission === 'assault' ? 'defendersWiped' : 'defendersRouted';
    else if (a <= ATTACKER_BREAKS_AT) result = 'attackerRouted';
    else if (1 - a >= retreatAt) result = 'attackerRetreated';
  }

  if (result === null) {
    // Out of time. A raid simply withdraws; an assault is decided by who is ahead.
    if (input.mission === 'raid') result = 'stalemate';
    else result = a >= d ? 'defendersWiped' : 'attackerRouted';
  }

  // Aftermath and pursuit.
  const defenderCavShare = totalUnits(defenders) > 0 ? mountedCount(defenders) / totalUnits(defenders) : 0;
  switch (result) {
    case 'defendersWiped':
      d = 0;
      break;
    case 'attackerRouted':
      a = input.mission === 'assault' ? 0 : a * (1 - (0.2 + 0.4 * defenderCavShare) * d);
      break;
    case 'attackerRetreated':
      // Defending riders cut down part of the retreating army.
      a *= 1 - (0.1 + 0.3 * defenderCavShare) * d;
      break;
  }

  const attackerWon = result === 'undefended' || result === 'defendersRouted' || result === 'defendersWiped';
  return {
    attackerWon,
    wallKnocked,
    result,
    rounds,
    attackPower: Math.round(firstA || fullAttack[1]),
    defensePower: Math.round(firstD || BASE_VILLAGE_DEFENSE * wall),
    luck,
    attackerLosses: lossesFor(input.attacker, 1 - a, rng),
    defenderLosses: lossesFor(defenders, 1 - d, rng),
  };
}

/** Takes as much as the survivors can carry, spread evenly over the four resources. */
export function takeLoot(stock: Resources, survivors: UnitCounts, lootFactor = 1, carryFactor = 1, hidden = 0): Resources {
  const available = { ...stock };
  for (const k of RESOURCE_KEYS) available[k] = Math.floor(Math.max(0, stock[k] - hidden) * lootFactor);
  const loot = zeroResources();
  let capacity = Math.floor(carryCapacity(survivors) * carryFactor);
  for (let pass = 0; pass < 4 && capacity > 0; pass++) {
    const open = RESOURCE_KEYS.filter((k) => available[k] - loot[k] > 0);
    if (open.length === 0) break;
    const share = Math.floor(capacity / open.length);
    if (share === 0) break;
    for (const k of open) {
      const take = Math.min(share, available[k] - loot[k]);
      loot[k] += take;
      capacity -= take;
    }
  }
  return loot;
}
