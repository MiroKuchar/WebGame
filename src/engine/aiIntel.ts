import { mapResources, RESOURCE_KEYS, type Resources } from '../data/resources';
import { emptyUnits, UNIT_IDS, UNITS, type UnitCounts } from '../data/units';
import { storageCapacity } from '../data/buildings';
import type { BattleReport, ClanPlan, ClanSighting, FarmRecord, GameState, IntelSnapshot, Owner, Tribe, Village, VillageId } from './types';
import { garrisonOf } from './guests';
import { grossProduction } from './village';
import { BARBARIAN_TIERS } from './worldgen';

/*
 * What rival clans know. A clan judges another clan's village only by what its Scouts and battles showed,
 * so it can be fooled; barbarian camps it judges by their size and by earlier raids, without scouting.
 */

/** Older sightings are too stale to strike on: scout again first. */
export const SIGHTING_FRESH = 12;
/** Sightings are forgotten after this many game hours. */
export const SIGHTING_KEPT = 72;
/** A camp that cost more than it brought is left alone this long. */
export const FARM_REST = 24;
/** Camps differ from their tier's usual garrison by up to 30%: allow for a strong one until it has been met. */
const UNKNOWN_CAMP_MARGIN = 1.25;

export const newClanPlan = (): ClanPlan => ({ phase: 'opening', plannedAt: -1000, roles: {}, sightings: {}, farms: {}, loans: [], attackedBy: {} });

/** The clan's plan, made on first use. */
export const planOf = (tribe: Tribe): ClanPlan => (tribe.ai ??= newClanPlan());

const clan = (state: GameState, owner: Owner): Tribe | undefined => (owner === 'player' || owner === 'barbarian' ? undefined : state.tribes[owner]);

export const sumResources = (r: Resources): number => RESOURCE_KEYS.reduce((s, k) => s + r[k], 0);

/** What an army cost to train. */
export const armyWorth = (u: UnitCounts): number => UNIT_IDS.reduce((s, id) => s + (u[id] > 0 ? u[id] * sumResources(UNITS[id].cost) : 0), 0);

export const isFresh = (state: GameState, s: ClanSighting | undefined): s is ClanSighting => !!s && s.failedAt === undefined && state.time - s.at <= SIGHTING_FRESH;

/** A clan's Scouts came home (or did not: `seen` null). */
export function recordClanScouting(state: GameState, owner: Owner, target: Village, seen: IntelSnapshot | null): void {
  const tribe = clan(state, owner);
  if (!tribe) return;
  const sightings = planOf(tribe).sightings;
  if (!seen) {
    const old = sightings[target.id];
    sightings[target.id] = { ...(old ?? { at: state.time, troops: emptyUnits(), wall: 0, loyalty: 100 }), failedAt: state.time };
    return;
  }
  sightings[target.id] = {
    at: seen.at,
    // A rough count is taken at its worst.
    troops: { ...seen.troopsMax },
    wall: seen.wall,
    loyalty: seen.loyalty,
    resources: seen.resources,
    buildings: seen.buildings,
  };
}

/** Both sides of a battle learn from it. Runs after losses, loot and damage are settled. */
export function recordClanBattle(state: GameState, attacker: Owner, target: Village, defenderOwner: Owner, met: UnitCounts, loot: Resources, losses: UnitCounts): void {
  const victim = clan(state, defenderOwner);
  if (victim && attacker !== 'barbarian') planOf(victim).attackedBy[attacker] = state.time;
  const tribe = clan(state, attacker);
  if (!tribe || target.oasis) return;
  const plan = planOf(tribe);
  if (defenderOwner === 'barbarian') {
    const garrison = emptyUnits();
    const old = plan.farms[target.id]?.garrison;
    for (const u of UNIT_IDS) garrison[u] = Math.max(met[u], old?.[u] ?? 0);
    const record: FarmRecord = { hitAt: state.time, left: sumResources(target.resources), garrison };
    if (armyWorth(losses) > sumResources(loot)) record.restUntil = state.time + FARM_REST;
    plan.farms[target.id] = record;
  }
  plan.sightings[target.id] = {
    at: state.time,
    troops: { ...garrisonOf(target) },
    wall: target.buildings.wall,
    loyalty: target.loyalty,
    resources: { ...target.resources },
    buildings: plan.sightings[target.id]?.buildings,
  };
}

/** A village changed hands: whatever clans believed about it no longer holds. */
export function forgetVillage(state: GameState, id: VillageId): void {
  for (const t of state.tribeOrder) {
    const plan = state.tribes[t].ai;
    if (!plan) continue;
    delete plan.sightings[id];
    delete plan.farms[id];
    if (plan.turnedDown) delete plan.turnedDown[id];
    delete plan.roles[id];
    plan.loans = plan.loans.filter((l) => l.fromId !== id && l.toId !== id);
  }
}

export function pruneSightings(state: GameState, plan: ClanPlan): void {
  for (const id of Object.keys(plan.turnedDown ?? {})) if (state.time - plan.turnedDown![id] > SIGHTING_FRESH) delete plan.turnedDown![id];
  for (const id of Object.keys(plan.sightings)) {
    const s = plan.sightings[id];
    if (state.time - Math.max(s.at, s.failedAt ?? 0) > SIGHTING_KEPT) delete plan.sightings[id];
  }
}

/** The garrison a clan expects at a barbarian village: the biggest it has met there, or what a camp of that size usually has. */
export function campGarrison(plan: ClanPlan, camp: Village): UnitCounts {
  // Everyone hears how strong the guard of a relic shrine is.
  if (camp.relic && camp.barbarian) return camp.barbarian.garrison;
  const met = plan.farms[camp.id]?.garrison;
  if (met) return met;
  const usual = BARBARIAN_TIERS[camp.barbarian?.tier ?? 1].garrison;
  const out = emptyUnits();
  for (const u of UNIT_IDS) out[u] = Math.ceil(usual[u] * UNKNOWN_CAMP_MARGIN);
  return out;
}

export const campWall = (camp: Village): number => (camp.relic ? camp.buildings.wall : BARBARIAN_TIERS[camp.barbarian?.tier ?? 1].wall);

/** What a camp should hold when raiders get there: what the last raid left, and what its fields made since. */
export function campStores(plan: ClanPlan, camp: Village, at: number): number {
  const cap = storageCapacity(BARBARIAN_TIERS[camp.barbarian?.tier ?? 1].storage) * RESOURCE_KEYS.length;
  const farm = plan.farms[camp.id];
  if (!farm) return cap * 0.4;
  return Math.min(cap, farm.left + sumResources(grossProduction(camp)) * Math.max(0, at - farm.hitAt));
}

/** The defenders, wall and stores a clan reckons with at a village, or null when it must scout first. */
export function believed(state: GameState, plan: ClanPlan, target: Village, at = state.time): { troops: UnitCounts; wall: number; resources: Resources } | null {
  if (target.owner === 'barbarian') {
    const each = campStores(plan, target, at) / RESOURCE_KEYS.length;
    return { troops: campGarrison(plan, target), wall: campWall(target), resources: mapResources(target.resources, () => each) };
  }
  const s = plan.sightings[target.id];
  if (!isFresh(state, s)) return null;
  const guess = storageCapacity(4) * 0.4;
  return { troops: s.troops, wall: s.wall, resources: s.resources ?? mapResources(target.resources, () => guess) };
}

/** The tag of a joint strike's army, for its report. */
export const waveLabel = (w: NonNullable<BattleReport['wave']>): string => (w.noble ? `Noble train, army ${w.n} of ${w.of}` : `Joint strike, army ${w.n} of ${w.of}`);
