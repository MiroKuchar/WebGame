import { APPROACHES, NIGHT_RAID_MAX_UNITS, OPENINGS, type ApproachId, type BattlePlan, type DoctrineId, type OpeningId } from '../../data/tactics';
import { TRAITS, type TraitId } from '../../data/traits';
import { emptyUnits, UNIT_IDS, UNITS, type UnitClass, type UnitCounts, type UnitId } from '../../data/units';
import { totalUnits } from '../army';
import type { TriggeredTrait } from '../types';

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

const ones = (): Record<UnitClass, number> => ({ infantry: 1, ranged: 1, cavalry: 1, siege: 1, scout: 1, beast: 1 });
const unitOnes = (): Record<UnitId, number> => {
  const out = emptyUnits();
  for (const id of UNIT_IDS) out[id] = 1;
  return out;
};
const neutralMods = (): Mods => ({ att: 1, def: 1, attClass: ones(), defClass: ones(), attMounted: 1, attLoss: 1, attUnit: unitOnes(), defUnit: unitOnes() });

/** Read-only neutral modifiers, for maths that must not allocate (never mutate it). */
export const NEUTRAL_MODS: Readonly<Mods> = Object.freeze(neutralMods());

export const neutralEffects = (): BattleEffects => ({
  all: neutralMods(),
  opening: neutralMods(),
  wallFactor: 1,
  ramFactor: 1,
  lootFactor: 1,
  carryFactor: 1,
  defendersFight: true,
  extraHours: 0,
  triggered: [],
  notes: [],
});

// ---------- troop mix ----------

/** Attack of a troop mix: in total, by mounted units, and by class. */
function attackMix(u: UnitCounts): { total: number; mounted: number; byClass: Record<UnitClass, number> } {
  const byClass: Record<UnitClass, number> = { infantry: 0, ranged: 0, cavalry: 0, siege: 0, scout: 0, beast: 0 };
  let total = 0;
  let mounted = 0;
  for (const id of UNIT_IDS) {
    const a = u[id] * UNITS[id].attack;
    byClass[UNITS[id].class] += a;
    total += a;
    if (UNITS[id].mounted) mounted += a;
  }
  return { total, mounted, byClass };
}

const share = (part: number, whole: number) => (whole > 0 ? part / whole : 0);

/** Why an approach can't be used with these troops, or null if it can. */
export function approachBlocker(approach: ApproachId, troops: UnitCounts): string | null {
  const a = attackMix(troops);
  if (approach === 'flank' && share(a.mounted, a.total) < 0.25) return APPROACHES.flank.needs!;
  if (approach === 'night' && totalUnits(troops) > NIGHT_RAID_MAX_UNITS) return APPROACHES.night.needs!;
  if (approach === 'siege' && troops.ram < 1) return APPROACHES.siege.needs!;
  return null;
}

export function openingBlocker(opening: OpeningId, troops: UnitCounts): string | null {
  const a = attackMix(troops);
  const n = totalUnits(troops);
  if (opening === 'volley' && share(troops.archer + troops.mountedArcher, n) < 0.2) return OPENINGS.volley.needs!;
  if (opening === 'charge' && share(a.byClass.cavalry, a.total) < 0.15) return OPENINGS.charge.needs!;
  if (opening === 'feint' && troops.axe + troops.lightCav < 5) return OPENINGS.feint.needs!;
  if (opening === 'shield' && share(troops.spear + troops.sword, n) < 0.2) return OPENINGS.shield.needs!;
  return null;
}

/** Problems with a whole plan, or [] if it is valid. */
export function planProblems(plan: BattlePlan, troops: UnitCounts): string[] {
  const problems: string[] = [];
  const a = approachBlocker(plan.approach, troops);
  if (a) problems.push(`${APPROACHES[plan.approach].name}: ${a}`);
  const o = openingBlocker(plan.opening, troops);
  if (o) problems.push(`${OPENINGS[plan.opening].name}: ${o}`);
  return problems;
}

// ---------- the Hero ----------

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

export const neutralLeader = (): LeaderBonus => ({ att: 1, loot: 1, openingDef: 1, attLoss: 1, rangedDefOpening: 1, rangedDef: 1 });

/** Folds the Hero's bonuses into a battle's effects. Mutates them. */
export function applyLeader(e: BattleEffects, b: LeaderBonus | undefined): void {
  if (!b) return;
  e.all.att *= b.att;
  e.lootFactor *= b.loot;
  e.opening.def *= b.openingDef;
  e.all.attLoss *= b.attLoss;
  e.opening.defClass.ranged *= b.rangedDefOpening;
  e.all.defClass.ranged *= b.rangedDef;
}

// ---------- effects ----------

/**
 * Everything a plan, the defender's traits and the defender's doctrine do to a battle.
 * `traits` are the traits that count: the real ones for an actual battle,
 * or only the known ones for a prediction.
 */
export function planEffects(plan: BattlePlan, traits: readonly TraitId[], doctrine: DoctrineId = 'hold'): BattleEffects {
  const e = neutralEffects();
  const has = (t: TraitId) => traits.includes(t);
  const trigger = (trait: TraitId, result: 'exploited' | 'punished') => {
    e.triggered.push({ trait, result });
    e.notes.push(`${result === 'exploited' ? '✓' : '✗'} ${TRAITS[trait].name}: ${TRAITS[trait].effect}`);
  };

  // Strength that always applies.
  if (has('veterans')) {
    e.all.def *= 1.15;
    e.triggered.push({ trait: 'veterans', result: 'punished' });
    e.notes.push(`✗ Veterans: defenders +15%`);
  }

  switch (plan.approach) {
    case 'frontal':
      if (has('moat')) {
        e.all.def *= 1.3;
        trigger('moat', 'punished');
      }
      break;
    case 'flank':
      e.wallFactor *= 0.5;
      if (has('weakFlankGate')) {
        e.all.att *= 1.25;
        trigger('weakFlankGate', 'exploited');
      }
      if (has('watchful')) {
        e.all.att *= 0.8;
        trigger('watchful', 'punished');
      }
      break;
    case 'night':
      e.all.def *= 0.9;
      e.all.att *= 0.95;
      if (has('revellingGarrison')) {
        e.all.def *= 0.65;
        trigger('revellingGarrison', 'exploited');
      }
      if (has('watchful')) {
        e.all.att *= 0.75;
        trigger('watchful', 'punished');
      }
      if (has('moat')) {
        e.all.def *= 1.3;
        trigger('moat', 'punished');
      }
      break;
    case 'siege':
      e.extraHours += 1;
      e.ramFactor *= 2;
      if (has('rottenPalisade')) {
        e.wallFactor = 0;
        e.all.def *= 0.85;
        trigger('rottenPalisade', 'exploited');
      }
      if (has('lowStores')) {
        e.all.def *= 0.7;
        trigger('lowStores', 'exploited');
      }
      break;
  }

  switch (plan.opening) {
    case 'advance':
      break;
    case 'volley':
      e.opening.attClass.ranged *= 1.5;
      break;
    case 'charge':
      if (has('bristlingSpears')) {
        e.opening.attClass.cavalry *= 0.6;
        trigger('bristlingSpears', 'punished');
      } else {
        e.opening.attClass.cavalry *= 1.3;
      }
      if (has('exposedArchers')) {
        e.opening.defClass.ranged *= 0.5;
        e.all.defClass.ranged *= 0.85;
        trigger('exposedArchers', 'exploited');
      }
      break;
    case 'feint':
      if (has('rashCommander')) {
        e.wallFactor = 0;
        e.all.def *= 0.85;
        trigger('rashCommander', 'exploited');
      } else if (has('veterans')) {
        e.opening.att *= 0.85;
        e.notes.push('✗ Veterans see through the feint: −15% attack in the opening');
      } else {
        e.opening.att *= 0.9;
      }
      break;
    case 'shield':
      e.opening.attLoss *= 0.6;
      e.opening.att *= 0.85;
      break;
  }

  switch (doctrine) {
    case 'hold':
      break;
    case 'sally':
      e.wallFactor = 0;
      e.opening.def *= 1.25;
      break;
    case 'evacuate':
      e.lootFactor = 0.4;
      e.all.def *= 0.85;
      break;
    case 'hide':
      e.defendersFight = false;
      break;
  }

  return e;
}
