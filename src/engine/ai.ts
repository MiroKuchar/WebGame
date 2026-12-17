import { checkResearch, RESEARCHABLE, researchOf, startResearch } from './research';
import { seasonTravel } from '../data/seasons';
import { cellarCapacity, BUILDINGS, type BuildingId } from '../data/buildings';
import { fieldOutput } from '../data/fields';
import { RESOURCE_KEYS } from '../data/resources';
import { PERSONALITIES, DIFFICULTIES, type PersonalityDef } from '../data/tribes';
import { emptyUnits, UNITS, type UnitCounts, type UnitId } from '../data/units';
import {
  attackStrength,
  carryCapacity,
  checkTrain,
  enqueueTraining,
  freeExpansionSlots,
  MAX_TRAIN_QUEUE,
  ownedTroops,
  totalUnits,
  trainingTurnsLeft,
} from './army';
import { advise } from './combat/advisor';
import { defensePower } from './combat/simulate';
import { morale, realmPopulation } from './conquest';
import { checkUpgrade, enqueueUpgrade, MAX_QUEUE, pendingLevel } from './construction';
import { aliveTribes, attitude, hasPact, villagesOf } from './diplomacy';
import { checkExchange, exchange, exchangeLeft } from './market';
import { checkSend, sendArmy } from './movement';
import type { BattleMission, ConstructionTarget, GameState, Owner, Tribe, Village } from './types';
import { cultureOf, realmMods, unitCost } from './realm';
import { netProduction, storageCaps } from './village';
import { distance, travelTurns } from './world';

// ---------- building ----------

interface Wish {
  target: ConstructionTarget;
  score: number;
}

/**
 * Average field level on the old scale (one level then = two levels now), so the
 * personalities' building curves keep their meaning.
 */
const avgFieldLevel = (v: Village) => RESOURCE_KEYS.reduce((s, k) => s + v.fields[k], 0) / RESOURCE_KEYS.length / 2;
const grossGrain = (v: Village) => fieldOutput('grain', v.fields.grain);

/** What the village would like to build next, most wanted first. */
export function buildWishes(state: GameState, v: Village, def: PersonalityDef): Wish[] {
  const avg = avgFieldLevel(v);
  const net = netProduction(state, v, false);
  const caps = storageCaps(v);
  const wishes: Wish[] = [];
  // Fields of a scarce resource are worth more: stock plus a few turns of output, against the average.
  const supply = (k: (typeof RESOURCE_KEYS)[number]) => v.resources[k] + 5 * Math.max(1, net[k]) + 50;
  const meanSupply = RESOURCE_KEYS.reduce((s, k) => s + supply(k), 0) / RESOURCE_KEYS.length;
  const scarcity = (k: (typeof RESOURCE_KEYS)[number]) => Math.min(3, Math.max(0.5, meanSupply / supply(k)));

  for (const kind of RESOURCE_KEYS) {
    const target: ConstructionTarget = { type: 'field', kind };
    const lvl = pendingLevel(v, target);
    // Every new level and every new soldier eats grain: keep a healthy surplus.
    const hungry = kind === 'grain' && net.grain < 8 + 0.25 * grossGrain(v);
    const weight = hungry ? 4 : scarcity(kind);
    wishes.push({ target, score: (weight * 10) / (lvl / 2 + 1) });
  }

  const wantBuilding = (id: BuildingId, score: number) => {
    const existing = wishes.find((w) => w.target.type === 'building' && w.target.id === id);
    if (existing) existing.score = Math.max(existing.score, score);
    else wishes.push({ target: { type: 'building', id }, score });
  };

  for (const [id, [slope, offset]] of Object.entries(def.build) as [BuildingId, [number, number]][]) {
    if (id === 'lodge' && (!def.expands || avg < 4)) continue;
    const desired = Math.floor(slope * avg + offset) + (id === 'lodge' ? 1 : 0);
    const lvl = pendingLevel(v, { type: 'building', id });
    if (desired <= lvl) continue;
    const score = (6 * (desired - lvl)) / Math.sqrt(lvl + 1);
    wantBuilding(id, score);
    // Unmet requirements become wishes of their own.
    for (const [req, need] of Object.entries(BUILDINGS[id].requires ?? {}) as [BuildingId, number][]) {
      if (pendingLevel(v, { type: 'building', id: req }) < need) wantBuilding(req, score);
    }
  }

  const fullness = (k: (typeof RESOURCE_KEYS)[number]) => v.resources[k] / caps[k];
  if (Math.max(fullness('timber'), fullness('clay'), fullness('ore')) >= 0.8) wantBuilding('warehouse', 12);
  if (fullness('grain') >= 0.8) wantBuilding('granary', 12);
  // Anything that no longer fits in storage calls for a bigger store.
  for (const w of wishes) {
    const c = checkUpgrade(state, v, w.target);
    if (c.toLevel > 1 && RESOURCE_KEYS.some((k) => c.cost[k] > caps[k])) {
      wantBuilding(c.cost.grain > caps.grain ? 'granary' : 'warehouse', 15);
      break;
    }
  }
  return wishes.sort((a, b) => b.score - a.score);
}

/**
 * Queues the best affordable wish. Wishes far below the top one are not worth spending on:
 * then the village saves up instead.
 */
export function aiBuild(state: GameState, v: Village, def: PersonalityDef): void {
  if (v.queue.length >= MAX_QUEUE) return;
  const wishes = buildWishes(state, v, def);
  const top = wishes[0]?.score ?? 0;
  for (const w of wishes) {
    if (w.score < top * 0.45) return;
    const check = checkUpgrade(state, v, w.target);
    if (check.ok) {
      enqueueUpgrade(state, v, w.target);
      return;
    }
  }
}

// ---------- training ----------

/** Spends a share of the stores on troops, following the tribe's preferred army mix. */
export function aiTrain(state: GameState, v: Village, def: PersonalityDef): void {
  // An expanding tribe saves up for a Noble when it has room for another village.
  const wantsNoble =
    def.expands &&
    v.buildings.lodge >= 1 &&
    freeExpansionSlots(state, v.owner) > 0 &&
    v.troops.noble === 0 &&
    v.training.lodge.length === 0;
  if (wantsNoble) {
    if (checkTrain(state, v, 'noble', 1).ok) enqueueTraining(state, v, 'noble', 1);
    else return;
  }

  // Troops may use only part of the grain surplus; the rest feeds the village's growth.
  let spareGrain = netProduction(state, v, false).grain - (4 + 0.2 * grossGrain(v));
  if (spareGrain <= 0) return;
  const budget = { ...v.resources };
  const share = relicGoal(state, v) ? Math.min(0.7, def.troopShare * 1.6) : def.troopShare;
  for (const k of RESOURCE_KEYS) budget[k] = Math.floor(budget[k] * share);

  const owned = ownedTroops(state, v);
  const total = Math.max(1, totalUnits(owned));
  const mix = armyMix(state, v, def);
  const mixTotal = Object.values(mix).reduce((s, x) => s + (x ?? 0), 0);
  const trainable = (Object.keys(mix) as UnitId[]).filter((u) => {
    const d = UNITS[u];
    return (
      v.buildings[d.building] >= d.buildingLevel &&
      v.training[d.building].length < MAX_TRAIN_QUEUE &&
      trainingTurnsLeft(v, d.building) <= 2
    );
  });
  // The two most under-represented units get this turn's budget.
  const ranked = trainable.sort((a, b) => mix[b]! / mixTotal - owned[b] / total - (mix[a]! / mixTotal - owned[a] / total));
  for (const u of ranked.slice(0, 2)) {
    const d = UNITS[u];
    const cost = unitCost(state, v.owner, u);
    const byCost = Math.min(...RESOURCE_KEYS.map((k) => Math.floor(budget[k] / cost[k])));
    const n = Math.min(byCost, Math.floor(spareGrain / d.upkeep));
    if (n < 1 || !checkTrain(state, v, u, n).ok) continue;
    enqueueTraining(state, v, u, n);
    for (const k of RESOURCE_KEYS) budget[k] -= cost[k] * n;
    spareGrain -= d.upkeep * n;
  }
}

/** The personality's army mix, tilted towards what the tribe's culture does best. */
function armyMix(state: GameState, v: Village, def: PersonalityDef): Partial<Record<UnitId, number>> {
  const mix = { ...def.armyMix };
  const c = cultureOf(state, v.owner);
  if (!c) return mix;
  for (const [u, f] of Object.entries(c.aiTilt) as [UnitId, number][]) if (mix[u]) mix[u] = mix[u]! * f;
  return mix;
}

// ---------- war ----------

/** Camps are raided this far away; other tribes' villages further (that is where rivals live). Nobles, being slow, look closer. */
export const AI_RAID_RANGE = 14;
export const AI_WAR_RANGE = 21;
export const AI_CONQUEST_RANGE = 11;
/** Relic shrines are worth a longer march. */
export const AI_RELIC_RANGE = 18;
/** A strike force needs at least this much attack to set out. */
export const AI_MIN_STRIKE = 250;
/** Rough worth of one lost soldier, in resources, when a tribe judges if a raid pays. */
export const AI_UNIT_VALUE = 200;
/** Forecast samples per plan when a tribe weighs an attack. */
export const AI_SAMPLES = 24;
/** Battles per plan when the AI first screens its plans (the best is then forecast with AI_SAMPLES). */
export const AI_SCREEN_SAMPLES = 6;
/** A clan village plans an attack every this many days, staggered across villages. */
export const AI_WAR_EVERY = 2;

/** Attack needed against a shrine's defense before a campaign strikes. */
export const RELIC_ODDS = 1.4;

/**
 * The shrine this village's tribe is going for: the nearest in reach that it does not hold,
 * from the turn relics matter on this difficulty. A relic racer's shrines come first.
 */
export function relicGoal(state: GameState, v: Village): Village | null {
  if (v.owner === 'player' || v.owner === 'barbarian' || state.turn < DIFFICULTIES[state.difficulty].relicStart) return null;
  let best: Village | null = null;
  let bestScore = Infinity;
  for (const id of state.villageOrder) {
    const t = state.villages[id];
    if (!t.relic || t.owner === v.owner || hasPact(state, v.owner, t.owner)) continue;
    if (t.owner === 'player' && state.turn < DIFFICULTIES[state.difficulty].peaceTurns) continue;
    const d = distance(v, t);
    if (d > AI_RELIC_RANGE) continue;
    const score = d * (state.relicRace?.owner === t.owner ? 0.3 : 1);
    if (score < bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}

/** Troops that go on the attack; the rest stay home to defend. */
function strikeForce(v: Village, def: PersonalityDef): UnitCounts {
  const out = emptyUnits();
  for (const u of ['axe', 'lightCav', 'mountedArcher', 'heavyCav', 'ram', 'catapult', 'noble'] as const) out[u] = v.troops[u];
  if (def.id === 'aggressor') out.spear = Math.floor(v.troops.spear / 2);
  return out;
}

/** May this owner attack that village at all (peace period, pacts, attitude)? */
export function mayAttack(state: GameState, owner: Owner, def: PersonalityDef, target: Village, odds: number): boolean {
  if (target.owner === owner || hasPact(state, owner, target.owner)) return false;
  if (target.owner === 'barbarian') return true;
  // Whoever races for a relic victory must be stopped, whatever the feelings (after the peace period).
  if (target.relic && state.relicRace?.owner === target.owner && (target.owner !== 'player' || state.turn >= DIFFICULTIES[state.difficulty].peaceTurns)) {
    return true;
  }
  if (owner === 'player' || owner === 'barbarian') return false;
  const tribe = state.tribes[owner];
  if (target.owner === 'player' && state.turn < DIFFICULTIES[state.difficulty].peaceTurns) return false;
  if (target.owner !== 'player' && state.turn < 15) return false;
  const feeling = attitude(tribe, target.owner);
  // Cunning tribes cannot resist easy prey.
  return feeling < def.hostility || (def.id === 'opportunist' && odds >= 2.5 && feeling < 30);
}

interface Option {
  target: Village;
  mission: BattleMission;
  troops: UnitCounts;
  value: number;
}

/**
 * Picks the most tempting target within reach and attacks it if its own forecast
 * (exact troop counts, but not the target's hidden traits) is good enough.
 * One operation at a time per village. Returns the chosen target, if any.
 */
export function aiMilitary(state: GameState, v: Village, def: PersonalityDef): Village | null {
  if (state.movements.some((m) => m.homeId === v.id && (m.kind === 'raid' || m.kind === 'assault'))) return null;
  const strike = strikeForce(v, def);
  const fighters = { ...strike, noble: 0 };
  const attack = attackStrength(fighters);
  if (attack < AI_MIN_STRIKE) return null;
  const conquering = strike.noble > 0;
  // A relic campaign: once the age of relics begins, the village masses its army for the nearest shrine it could take.
  const goal = relicGoal(state, v);
  const massing = !!goal && attack < RELIC_ODDS * defensePower(goal.troops, fighters, goal.buildings.wall);
  const range = AI_CONQUEST_RANGE;
  const busy = new Set(state.movements.filter((m) => state.villages[m.homeId]?.owner === v.owner).map((m) => m.toId));
  const attackerPop = realmPopulation(state, v.owner, v);

  const options: Option[] = [];
  for (const id of state.villageOrder) {
    const target = state.villages[id];
    if (target.oasis || target.owner === v.owner) continue;
    const d = distance(v, target);
    if (d > AI_RELIC_RANGE && d > range && d > AI_RAID_RANGE && d > AI_WAR_RANGE) continue;
    const reach = target.relic ? AI_RELIC_RANGE : conquering ? range : target.owner === 'barbarian' ? AI_RAID_RANGE : AI_WAR_RANGE;
    if (busy.has(id) || d > reach) continue;
    // While massing, the troops stay home: no camp raids, no conquest elsewhere.
    if (massing && target.owner === 'barbarian') continue;
    if (goal && conquering && target.id !== goal.id) continue;
    const moraleF = morale(attackerPop, realmPopulation(state, target.owner, target), target.owner);
    const odds = (attack * moraleF) / defensePower(target.troops, fighters, target.buildings.wall);
    if (odds < 1.3 || !mayAttack(state, v.owner, def, target, odds)) continue;
    const travel = travelTurns(distance(v, target), conquering ? UNITS.noble.speed : 3) + seasonTravel(state.turn);
    const stores = RESOURCE_KEYS.reduce((s, k) => s + target.resources[k], 0);
    const loot = Math.min(carryCapacity(fighters), stores);
    if (conquering) {
      // Nobles go for villages they can win over: weakly held, loyalty already shaken.
      const value = ((1000 + (100 - target.loyalty) * 20 + (target.owner === 'barbarian' ? 0 : 500)) * (target.relic ? 4 : 1)) / travel;
      options.push({ target, mission: 'assault', troops: strike, value });
    } else {
      const enemy = target.owner !== 'barbarian';
      const hated = enemy ? Math.max(0, -attitude(state.tribes[v.owner as Tribe['id']], target.owner)) * 10 : 0;
      const smash = def.id === 'aggressor' && enemy && odds > 2.5;
      // Relic shrines are worth wearing down before the Nobles come; a relic racer's shrines most of all.
      const relicWorth = target.relic ? (state.relicRace?.owner === target.owner ? 4000 : 800) : 0;
      const value = ((loot + hated + relicWorth) / travel) * (enemy ? def.warlust : 1);
      options.push({ target, mission: smash ? 'assault' : 'raid', troops: fighters, value });
    }
  }
  // The three most tempting targets, best first: attack the first one the forecast approves of.
  for (const best of options.sort((a, b) => b.value - a.value).slice(0, 3)) {
    const t = best.target;
    const exact = { sample: () => ({ troops: { ...t.troops }, wall: t.buildings.wall, resources: { ...t.resources } }) };
    const moraleF = morale(attackerPop, realmPopulation(state, t.owner, t), t.owner);
    const advice = advise(
      { mission: best.mission, attacker: best.troops, defenders: exact, traits: [], loyalty: t.loyalty, morale: moraleF, realm: realmMods(state, v.owner, t), hidden: cellarCapacity(t.buildings.cellar) },
      best.mission === 'raid' ? 0.5 : 0.75,
      AI_SAMPLES,
      AI_SCREEN_SAMPLES,
    );
    const p = advice.prediction;
    const needed = best.troops.noble > 0 ? Math.max(0.8, def.minWin) : def.minWin;
    // A relic is worth heavy losses.
    const maxLoss = t.relic ? Math.max(def.maxLoss, 0.6) : def.maxLoss;
    if (p.winChance < needed || p.attackerLoss.p50 > maxLoss) continue;
    // Raiding a camp must pay for the troops it costs.
    if (t.owner === 'barbarian' && !t.relic && best.mission === 'raid' && p.loot.p50 < p.attackerLossUnits.p50 * AI_UNIT_VALUE) continue;
    if (!checkSend(state, v.id, t.id, best.troops, best.mission, advice.plan).ok) continue;
    sendArmy(state, v.id, t.id, best.troops, best.mission, advice.plan);
    return t;
  }
  return null;
}

// ---------- trade ----------

/** Swaps the most plentiful resource for the scarcest at its Marketplace, when stores are lopsided. */
export function aiTrade(v: Village): void {
  const left = exchangeLeft(v);
  if (left <= 0) return;
  const keys = [...RESOURCE_KEYS].sort((a, b) => v.resources[b] - v.resources[a]);
  const [rich, poor] = [keys[0], keys[keys.length - 1]];
  if (v.resources[rich] < 2 * v.resources[poor] + 200) return;
  const amount = Math.min(left, Math.floor((v.resources[rich] - v.resources[poor]) / 2));
  if (checkExchange(v, rich, poor, amount).ok) exchange(v, rich, poor, amount);
}

/** Every rival tribe builds, trades, trains and maybe strikes. Mutates state. */
/**
 * A clan researches the soldiers it uses most, from the village with the biggest Smithy,
 * and only with resources to spare (half again the price), so building does not stall.
 */
function aiResearch(state: GameState, owner: Tribe['id'], def: PersonalityDef): void {
  if (researchOf(state, owner).job) return;
  const smithies = villagesOf(state, owner).filter((v) => v.buildings.smithy > 0);
  if (smithies.length === 0) return;
  const lab = smithies.reduce((a, b) => (b.buildings.smithy > a.buildings.smithy ? b : a));
  const wanted = (Object.entries(def.armyMix) as [UnitId, number][]).filter(([u]) => RESEARCHABLE.includes(u)).sort((a, b) => b[1] - a[1]);
  for (const [unit] of wanted) {
    const c = checkResearch(state, lab.id, unit);
    if (!c.ok) continue;
    if (RESOURCE_KEYS.some((k) => lab.resources[k] < c.cost[k] * 1.5)) return;
    startResearch(state, lab.id, unit);
    return;
  }
}

export function aiTurn(state: GameState): void {
  for (const tribe of aliveTribes(state)) {
    const def = PERSONALITIES[tribe.personality];
    aiResearch(state, tribe.id, def);
    for (const v of villagesOf(state, tribe.id)) {
      aiTrade(v);
      aiBuild(state, v, def);
      aiTrain(state, v, def);
      if ((state.turn + stagger(v.id)) % AI_WAR_EVERY === 0) aiMilitary(state, v, def);
    }
  }
}

/** A stable small number per village, so clans don't all plan on the same day. */
const stagger = (id: string): number => [...id].reduce((s, c) => s + c.charCodeAt(0), 0);
