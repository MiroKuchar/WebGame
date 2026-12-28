import { RESOURCE_KEYS } from '../data/resources';
import type { PersonalityDef } from '../data/tribes';
import { emptyUnits, UNITS, type UnitCounts, type UnitId } from '../data/units';
import { fieldOutput } from '../data/fields';
import { ownedTroops } from './army';
import { pruneSightings } from './aiIntel';
import { hasPact } from './diplomacy';
import { settledVillages, villagesNear, villagesOf } from './lookup';
import type { ClanPhase, ClanPlan, GameState, Owner, Tribe, Village, VillageRole } from './types';
import { population, productionBonus } from './village';
import { distance } from './world';

/*
 * A clan's long view: how far along it is and what each village is for. Strong players open with their
 * economy, live off farming, then turn villages into specialists and expand behind a full attack army.
 */

/** A clan looks at its plan again every this many game hours. */
export const PLAN_EVERY = 6;
/** Share of a village's gross grain kept free: food for new buildings and a cushion for winter. */
export const GRAIN_RESERVE = 0.08;
/** The attack army an offensive village aims for, as a share of all the troops its land can feed. */
export const NUKE_SHARE: Record<VillageRole, number> = { offense: 0.75, hybrid: 0.4, defense: 0 };
/** An attack army this complete may strike. */
export const NUKE_READY = 0.7;
/** No attack army is planned smaller than this (grain upkeep, about 400 troops), however poor the land. */
export const NUKE_MIN = 60;
export const OFFENSE_UNITS: readonly UnitId[] = ['axe', 'lightCav', 'mountedArcher', 'heavyCav', 'ram', 'catapult'];
export const DEFENSE_UNITS: readonly UnitId[] = ['spear', 'sword', 'archer'];

const PHASES: ClanPhase[] = ['opening', 'farming', 'buildup', 'expansion'];
export const phaseAtLeast = (plan: ClanPlan, phase: ClanPhase): boolean => PHASES.indexOf(plan.phase) >= PHASES.indexOf(phase);

export const roleOf = (plan: ClanPlan, v: Village): VillageRole => plan.roles[v.id] ?? 'hybrid';

export const averageField = (v: Village): number => RESOURCE_KEYS.reduce((s, k) => s + v.fields[k], 0) / RESOURCE_KEYS.length;

/** Grain left for troops when the village keeps its reserve: the size of army its land can feed. */
export function armyCapacity(state: GameState, v: Village): number {
  const gross = fieldOutput('grain', v.fields.grain) * productionBonus(state, v);
  return Math.max(0, gross * (1 - GRAIN_RESERVE) - population(v));
}

const pick = (troops: UnitCounts, ids: readonly UnitId[]): UnitCounts => {
  const out = emptyUnits();
  for (const u of ids) out[u] = troops[u];
  return out;
};
/** The attack troops among these. */
export const offenseOf = (troops: UnitCounts): UnitCounts => pick(troops, OFFENSE_UNITS);
export const defenseOf = (troops: UnitCounts): UnitCounts => pick(troops, DEFENSE_UNITS);

const upkeepOf = (troops: UnitCounts, ids: readonly UnitId[]): number => ids.reduce((s, u) => s + troops[u] * UNITS[u].upkeep, 0);

/** How complete a village's attack army is (1 = as big as planned). `troops` defaults to those at home. */
export function nukeReadiness(state: GameState, v: Village, role: VillageRole, troops: UnitCounts = v.troops): number {
  if (NUKE_SHARE[role] === 0) return 0;
  return upkeepOf(troops, OFFENSE_UNITS) / Math.max(NUKE_MIN, NUKE_SHARE[role] * armyCapacity(state, v));
}

/** Defensive villages a clan of this nature wants among n. The first village stays a bit of both until there is a second. */
export const defensiveCount = (villages: number, def: PersonalityDef): number => (villages < 2 ? 0 : Math.floor((villages + 1) / (def.offensePerDefense + 1)));

/** How exposed a village is: closer to a possible enemy is worse. */
function exposure(state: GameState, owner: Owner, v: Village): number {
  // Look close by first; only the lonely search the whole land.
  for (const range of [12, 30, 80, Infinity]) {
    let nearest = Infinity;
    for (const o of range < Infinity ? villagesNear(state, [v], range) : settledVillages(state)) {
      if (o.owner === owner || o.owner === 'barbarian' || hasPact(state, owner, o.owner)) continue;
      nearest = Math.min(nearest, distance(o, v));
    }
    if (nearest < Infinity) return -nearest;
  }
  return -Infinity;
}

/** Gives every village a job. A village keeps the job it has, so its army is not wasted. */
export function assignRoles(state: GameState, tribe: Tribe, plan: ClanPlan, def: PersonalityDef): void {
  const vs = villagesOf(state, tribe.id);
  const old = plan.roles;
  plan.roles = {};
  if (vs.length === 1) {
    plan.roles[vs[0].id] = 'hybrid';
    return;
  }
  const wanted = defensiveCount(vs.length, def);
  const ranked = vs
    .map((v) => ({ v, was: old[v.id] === 'defense' ? 1 : 0, risk: exposure(state, tribe.id, v) }))
    .sort((a, b) => b.was - a.was || b.risk - a.risk);
  ranked.forEach(({ v }, i) => (plan.roles[v.id] = i < wanted ? 'defense' : 'offense'));
}

function nextPhase(state: GameState, tribe: Tribe, plan: ClanPlan): ClanPhase {
  const vs = villagesOf(state, tribe.id);
  const best = Math.max(...vs.map(averageField));
  const top = (id: 'barracks' | 'stable' | 'smithy' | 'lodge') => Math.max(...vs.map((v) => v.buildings[id]));
  const ready = vs.some((v) => nukeReadiness(state, v, roleOf(plan, v), ownedTroops(state, v)) >= NUKE_READY);
  if (top('lodge') >= 1 && ready) return 'expansion';
  if (top('smithy') >= 1 && top('stable') >= 1 && best >= 10) return 'buildup';
  if (top('barracks') >= 2 && best >= 6) return 'farming';
  return 'opening';
}

/** Looks at the clan's phase and its villages' jobs again. A clan never falls back to an earlier phase. */
export function reviewPlan(state: GameState, tribe: Tribe, plan: ClanPlan, def: PersonalityDef): void {
  const known = villagesOf(state, tribe.id).every((v) => plan.roles[v.id]);
  if (known && state.time - plan.plannedAt < PLAN_EVERY) return;
  // The first look sets the hour of the later ones: each clan its own, so they don't all plan at once.
  plan.plannedAt = plan.plannedAt < 0 ? state.time - (Number(tribe.id.slice(1)) % PLAN_EVERY) : state.time;
  assignRoles(state, tribe, plan, def);
  const next = nextPhase(state, tribe, plan);
  if (PHASES.indexOf(next) > PHASES.indexOf(plan.phase)) plan.phase = next;
  pruneSightings(state, plan);
}

export const PHASE_NAME: Record<ClanPhase, string> = { opening: 'Opening', farming: 'Farming', buildup: 'Building up', expansion: 'Expanding' };
export const ROLE_NAME: Record<VillageRole, string> = { offense: 'Offense', defense: 'Defense', hybrid: 'Mixed' };
