import type { CultureId } from '../data/cultures';
import type { Resources } from '../data/resources';
import { SIGHTING_FRESH } from '../data/rules';
import { PERSONALITY_IDS, PERSONALITIES, type Personality, type PersonalityDef } from '../data/tribes';
import { UNIT_IDS, UNITS, type UnitCounts } from '../data/units';
import type { BattleEffects, BattleOutcome, LeaderBonus } from './battle';
import { drill, rule, toss } from './core';
import { cultureMods, type RealmMods } from './realm';
import type { Rng } from './rng';
import type { Alliance, BattleMission, ClanPlan, ClanSighting, ConstructionTarget, GameEvent, GameState, Owner, Tribe, Village, VillageId, VillageRole } from './types';

/*
 * Single steps of the engine, for the tests and the scripts that measure the balance. They change the state
 * they are given. The game itself only ever uses `applyAction`.
 */

const idOf = (def: PersonalityDef): Personality => PERSONALITY_IDS.find((id) => PERSONALITIES[id] === def)!;

// ---------- time and villages ----------

/** Lets time pass up to a game hour. */
export const advance = (state: GameState, to: number): void => drill(state, 'advance', [to]);
export const settle = (state: GameState, v: Village, time: number, events: GameEvent[]): void => drill(state, 'settle', [v.id, time], events);
export const enqueueUpgrade = (state: GameState, v: Village, target: ConstructionTarget): void => drill(state, 'enqueueUpgrade', [v.id, target]);
/** Puts goods into a village's stores. Says what went in. */
export const store = (state: GameState, v: Village, goods: Resources): Resources => drill(state, 'store', [v.id, goods]);
export const captureVillage = (state: GameState, v: Village, owner: Owner, garrison: UnitCounts, rng: Rng, events: GameEvent[]): void =>
  drill(state, 'captureVillage', [v.id, owner, garrison, rng.state], events, rng);
export const barbarianTurn = (state: GameState, rng: Rng): void => drill(state, 'barbarianTurn', [rng.state], undefined, rng);
export const addGuests = (state: GameState, host: Village, home: VillageId, troops: UnitCounts): void => drill(state, 'addGuests', [host.id, home, troops]);
export const loseTroops = (state: GameState, v: Village, losses: UnitCounts): void => drill(state, 'loseTroops', [v.id, losses]);
export const reveal = (state: GameState, x: number, y: number, radius: number): void => drill(state, 'reveal', [x, y, radius]);
/** Drops the oldest farming and scouting reports of an observed world. */
export const trimWorldReports = (state: GameState): void => drill(state, 'trimWorldReports', []);
/** Gives the Hero experience. Says how many levels it brought. */
export const gainXp = (state: GameState, amount: number, events: GameEvent[]): number => drill(state, 'gainXp', [amount], events);
export const checkVictory = (state: GameState, events: GameEvent[]): void => drill(state, 'checkVictory', [], events);

// ---------- battle ----------

export interface BattleInput {
  mission: BattleMission;
  attacker: UnitCounts;
  defender: UnitCounts;
  wallLevel: number;
  effects?: BattleEffects;
  /** Attacker pulls back once this share is lost (1 = never). */
  retreatAt?: number;
}
/** One battle. */
export function simulateBattle(b: BattleInput, rng: Rng): BattleOutcome {
  const [outcome, chance] = toss<[BattleOutcome, number]>('fight', b.mission, b.attacker, b.defender, b.wallLevel, b.effects ?? null, b.retreatAt ?? 1, rng.state);
  rng.state = chance;
  return outcome;
}
export const neutralEffects = (): BattleEffects => structuredClone(rule<BattleEffects>('neutralEffects'));
/** A battle's effects with the Hero's bonuses, or both sides' cultures and relics, folded in. */
export const withLeader = (e: BattleEffects, bonus: LeaderBonus): BattleEffects => rule('applyLeader', e, bonus);
export const withRealm = (e: BattleEffects, mods: RealmMods): BattleEffects => rule('applyRealm', e, mods);
export const cultureClash = (e: BattleEffects, attacker: CultureId | null, defender: CultureId | null): BattleEffects => withRealm(e, cultureMods(attacker, defender));
/** Tiles per game hour of the slowest unit in the group (mounted units get the culture's bonus). */
export const armySpeed = (u: UnitCounts, mountedBonus = 0): number => rule('armySpeed', u, mountedBonus);

// ---------- alliances ----------

export function foundAlliance(state: GameState, founder: Owner, name: string): Alliance {
  drill(state, 'foundAlliance', [founder, name]);
  return Object.values(state.alliances).find((a) => a.members[0] === founder)!;
}
export const joinAlliance = (state: GameState, a: Alliance, owner: Owner, submitted = false, from?: string): void => drill(state, 'joinAlliance', [a.id, owner, submitted, from ?? null]);
export const leaveAlliance = (state: GameState, owner: Owner, how: 'left' | 'sentAway' | 'fell' = 'left'): void => drill(state, 'leaveAlliance', [owner, how]);
export const allianceTurn = (state: GameState, events: GameEvent[]): void => drill(state, 'allianceTurn', [], events);
export const diplomacyTurn = (state: GameState, events: GameEvent[]): void => drill(state, 'diplomacyTurn', [], events);

// ---------- the clans ----------

export const newClanPlan = (): ClanPlan => ({ phase: 'opening', plannedAt: -1000, roles: {}, sightings: {}, farms: {}, loans: [], attackedBy: {} });
export const planOf = (tribe: Tribe): ClanPlan => (tribe.ai ??= newClanPlan());
export const isFresh = (state: GameState, s: ClanSighting | undefined): s is ClanSighting => !!s && s.failedAt === undefined && state.time - s.at <= SIGHTING_FRESH;
export const sumResources = (r: Resources): number => r.timber + r.clay + r.ore + r.grain;
/** What an army cost to train. */
export const armyWorth = (u: UnitCounts): number => UNIT_IDS.reduce((s, id) => s + (u[id] > 0 ? u[id] * sumResources(UNITS[id].cost) : 0), 0);

/** Builds in a village as a clan would. Says what it is saving up for, if anything. */
export const aiBuild = (state: GameState, v: Village, def: PersonalityDef): Resources | null => drill(state, 'aiBuild', [v.id, idOf(def)]);
export const aiTrain = (state: GameState, v: Village, def: PersonalityDef, saving: Resources | null = null): void => drill(state, 'aiTrain', [v.id, idOf(def), saving]);
export const aiSupply = (state: GameState, clan: Owner): void => drill(state, 'aiSupply', [clan]);
/** Sends out a clan's farming parties. Says how many left. */
export const farmCamps = (state: GameState, v: Village): number => drill(state, 'farmCamps', [v.id]);
/** The same for the player's village, by a plan kept elsewhere: returns the plan with the farms as they are now. */
export const farmAs = (state: GameState, v: Village, plan: ClanPlan): ClanPlan => drill(state, 'farmAs', [v.id, plan]);
export const scoutRivals = (state: GameState, tribe: Tribe, def: PersonalityDef): void => drill(state, 'scoutRivals', [tribe.id, idOf(def)]);
/** Plans an attack on a rival. Says on whom. */
export function planStrike(state: GameState, tribe: Tribe, def: PersonalityDef): Village | null {
  const target = drill<VillageId | null>(state, 'planStrike', [tribe.id, idOf(def)]);
  return target ? state.villages[target] : null;
}
export const planConquest = (state: GameState, tribe: Tribe, def: PersonalityDef): boolean => drill(state, 'planConquest', [tribe.id, idOf(def)]);
export const defendVillages = (state: GameState, tribe: Tribe): void => drill(state, 'defendVillages', [tribe.id]);
export const reviewPlan = (state: GameState, tribe: Tribe, def: PersonalityDef): void => drill(state, 'reviewPlan', [tribe.id, idOf(def)]);
export const mayAttack = (state: GameState, clan: Owner, def: PersonalityDef, target: Village, odds: number): boolean => drill(state, 'mayAttack', [clan, idOf(def), target.id, odds]);
/** What a clan takes a village's defenders to be. */
export const believed = (state: GameState, clan: Owner, target: Village): { troops: UnitCounts; wall: number; resources: Resources } | null => drill(state, 'believed', [clan, target.id]);
export const campGarrison = (state: GameState, clan: Owner, camp: Village): UnitCounts => drill(state, 'campGarrison', [clan, camp.id]);
export const nukeReadiness = (state: GameState, v: Village, role: VillageRole, troops: UnitCounts = v.troops): number => drill(state, 'nukeReadiness', [v.id, role, troops]);
export const defensiveCount = (villages: number, def: PersonalityDef): number => rule('defensiveCount', villages, idOf(def));
