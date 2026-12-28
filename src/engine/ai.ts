import { checkResearch, RESEARCHABLE, researchOf, startResearch } from './research';
import { BUILDINGS, MERCHANT_CAPACITY, type BuildingId } from '../data/buildings';
import { fieldOutput } from '../data/fields';
import { mapResources, RESOURCE_KEYS, type Resources } from '../data/resources';
import { PERSONALITIES, ROLE_MIX, type PersonalityDef } from '../data/tribes';
import { UNITS, type UnitId } from '../data/units';
import { planOf } from './aiIntel';
import { GRAIN_RESERVE, nukeReadiness, phaseAtLeast, reviewPlan, roleOf } from './aiPlan';
import { warTurn } from './aiWar';
import { checkTrain, enqueueTraining, freeExpansionSlots, MAX_TRAIN_QUEUE, ownedTroops, totalUnits, trainingHoursLeft } from './army';
import { checkUpgrade, enqueueUpgrade, MAX_QUEUE, pendingLevel } from './construction';
import { isBase, wantsBase } from './aiRelic';
import { aliveTribes, isTribe } from './diplomacy';
import { marchesTo, villagesOf } from './lookup';
import { checkExchange, checkSendResources, exchange, exchangeLeft, merchantsAvailable, sendResources } from './market';
import type { ClanPlan, ConstructionTarget, GameState, Tribe, TribeId, Village } from './types';
import { cultureOf, unitCost } from './realm';
import { netProduction, spareGrain, storageCaps } from './village';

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
/** Warehouse and Granary level past which a full store is no reason to build a bigger one. */
const ENOUGH_STORAGE = 14;
const grossGrain = (v: Village) => fieldOutput('grain', v.fields.grain);

/** What the village would like to build next, most wanted first. */
export function buildWishes(state: GameState, v: Village, def: PersonalityDef, plan: ClanPlan, spare = spareGrain(state, v)): Wish[] {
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
    const hungry = kind === 'grain' && spare < 8 + 0.25 * grossGrain(v);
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

  // What the clan's stage of the game and the village's job call for.
  if (plan.phase !== 'opening') {
    const role = roleOf(plan, v);
    const least: Partial<Record<BuildingId, number>> =
      role === 'defense'
        ? { barracks: 5, wall: 4, watchtower: 3 }
        : phaseAtLeast(plan, 'buildup')
          ? { barracks: 6, stable: 4, watchtower: 1, ...(role === 'offense' ? { workshop: 1 } : {}) }
          : { barracks: 3, stable: 2 };
    if (phaseAtLeast(plan, 'buildup') && avg >= 4) least.smithy = 2;
    // A full Noble train needs more than one Noble, and a second expansion slot comes at Academy level 5.
    if (plan.phase === 'expansion' && avg >= 6 && role !== 'defense') least.lodge = avg >= 8 && isTribe(v.owner) && (wantsBase(state, state.tribes[v.owner]) || isBase(state, v)) ? 10 : 5;
    // Fields nearly done: the income goes into armies, and into carts for the younger villages.
    if (avg >= 8) {
      Object.assign(least, role === 'defense' ? { barracks: 12, wall: 10, watchtower: 6 } : { barracks: 12, stable: 8, watchtower: 3 });
      least.smithy = 5;
      if (Object.keys(plan.roles).length > 1) least.market = 8;
    }
    if (avg >= 9.5) least.smithy = 10;
    // The base before a shrine lives or dies by its wall.
    if (v.wrathAt !== undefined) least.wall = 10;
    for (const [id, level] of Object.entries(least) as [BuildingId, number][]) {
      if (pendingLevel(v, { type: 'building', id }) >= level) continue;
      wantBuilding(id, 9);
      for (const [req, need] of Object.entries(BUILDINGS[id].requires ?? {}) as [BuildingId, number][]) {
        if (pendingLevel(v, { type: 'building', id: req }) < need) wantBuilding(req, 9);
      }
    }
  }

  const fullness = (k: (typeof RESOURCE_KEYS)[number]) => v.resources[k] / caps[k];
  // Bigger stores than this only hoard what armies and younger villages could use.
  if (Math.max(fullness('timber'), fullness('clay'), fullness('ore')) >= 0.8 && v.buildings.warehouse < ENOUGH_STORAGE) wantBuilding('warehouse', 12);
  if (fullness('grain') >= 0.8 && v.buildings.granary < ENOUGH_STORAGE) wantBuilding('granary', 12);
  // Anything that no longer fits in storage calls for a bigger store.
  for (const w of wishes) {
    const c = checkUpgrade(state, v, w.target, spare);
    if (c.toLevel > 1 && RESOURCE_KEYS.some((k) => c.cost[k] > caps[k])) {
      wantBuilding(c.cost.grain > caps.grain ? 'granary' : 'warehouse', 15);
      break;
    }
  }
  return wishes.sort((a, b) => b.score - a.score);
}

/**
 * Queues the best affordable wish. Wishes far below the top one are not worth spending on: then the
 * village saves up instead. Returns what the top wish costs while it is still out of reach.
 */
export function aiBuild(state: GameState, v: Village, def: PersonalityDef, plan: ClanPlan): Resources | null {
  if (v.queue.length >= MAX_QUEUE) return null;
  const spare = spareGrain(state, v);
  const wishes = buildWishes(state, v, def, plan, spare);
  const top = wishes[0]?.score ?? 0;
  let saving: Resources | null = null;
  for (const w of wishes) {
    if (w.score < top * 0.45) break;
    const check = checkUpgrade(state, v, w.target, spare);
    if (check.ok) {
      enqueueUpgrade(state, v, w.target);
      return null;
    }
    saving ??= check.cost;
  }
  return saving;
}

// ---------- training ----------

/** A village drafts troops every this many game hours, from what it earned since. */
export const DRAFT_EVERY = 3;

/** Grain kept back for a hard winter, and the hours the rest of the store should last a bigger army. */
const GRANARY_CUSHION = 5000;
const GRANARY_HOURS = 60;

/** Does the village save for a Noble now: room for another village, and an attack army to clear the way? */
export function wantsNoble(state: GameState, v: Village, def: PersonalityDef, plan: ClanPlan): boolean {
  return (
    def.expands &&
    v.buildings.lodge >= 1 &&
    phaseAtLeast(plan, 'buildup') &&
    v.training.lodge.length === 0 &&
    freeExpansionSlots(state, v.owner) > 0 &&
    villagesOf(state, v.owner).some((o) => nukeReadiness(state, o, roleOf(plan, o), ownedTroops(state, o)) >= 0.5)
  );
}

/**
 * Spends the village's share for troops, following the mix of its job. Troops get a steady part of the
 * income plus part of whatever is not being saved for the next building, so neither starves the other.
 */
export function aiTrain(state: GameState, v: Village, def: PersonalityDef, plan: ClanPlan, saving: Resources | null = null): void {
  const opening = plan.phase === 'opening';
  const net = netProduction(state, v, false);
  // Troops may use only part of the grain surplus while the village is young; later the land feeds as many as it can.
  let toFeed = spareGrain(state, v) - (4 + (opening ? 0.2 : GRAIN_RESERVE) * grossGrain(v));
  // A full granary feeds an army beyond what the fields yield, for a few days at least.
  if (!opening) toFeed += Math.max(0, v.resources.grain - GRANARY_CUSHION) / GRANARY_HOURS;
  if (toFeed <= 0) return;
  const share = opening ? def.troopShare : Math.min(0.75, def.troopShare * 1.5);
  const budget = { ...v.resources };
  for (const k of RESOURCE_KEYS) {
    const spare = Math.max(0, v.resources[k] - (saving?.[k] ?? 0));
    budget[k] = Math.floor(Math.min(v.resources[k], share * (Math.max(0, net[k]) * DRAFT_EVERY + spare)));
  }

  const owned = ownedTroops(state, v);
  const total = Math.max(1, totalUnits(owned));
  const mix = armyMix(state, v, plan);
  const mixTotal = Object.values(mix).reduce((s, x) => s + (x ?? 0), 0);
  const trainable = (Object.keys(mix) as UnitId[]).filter((u) => {
    const d = UNITS[u];
    return v.buildings[d.building] >= d.buildingLevel && v.training[d.building].length < MAX_TRAIN_QUEUE && trainingHoursLeft(state, v, d.building) <= DRAFT_EVERY + 1;
  });
  // The most under-represented units get this draft's budget, the second what the first leaves.
  const ranked = trainable.sort((a, b) => mix[b]! / mixTotal - owned[b] / total - (mix[a]! / mixTotal - owned[a] / total));
  for (const [i, u] of ranked.slice(0, 3).entries()) {
    const d = UNITS[u];
    const cost = unitCost(state, v.owner, u);
    const byCost = Math.min(...RESOURCE_KEYS.map((k) => Math.floor(budget[k] / cost[k])));
    // No more of the first than brings it to its share, so the army stays balanced as it grows.
    const missing = Math.ceil((mix[u]! / mixTotal) * (total + byCost) - owned[u]);
    const n = Math.min(byCost, Math.floor(toFeed / d.upkeep), i === 0 ? Math.max(1, missing) : byCost);
    if (n < 1 || !checkTrain(state, v, u, n).ok) continue;
    enqueueTraining(state, v, u, n);
    for (const k of RESOURCE_KEYS) budget[k] -= cost[k] * n;
    toFeed -= d.upkeep * n;
  }
}

/** What the village trains for its job, tilted towards what the clan's culture does best. */
function armyMix(state: GameState, v: Village, plan: ClanPlan): Partial<Record<UnitId, number>> {
  const mix = { ...ROLE_MIX[roleOf(plan, v)] };
  const c = cultureOf(state, v.owner);
  if (!c) return mix;
  for (const [u, f] of Object.entries(c.aiTilt) as [UnitId, number][]) if (mix[u]) mix[u] = mix[u]! * f;
  return mix;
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

/** A village sends carts only from stores above this (of each resource). */
const SUPPLY_KEEPS = 2500;
/** Carts are not sent half empty. */
const SUPPLY_LEAST = 1000;

/** Grown villages send what they have to spare to the young ones, poorest first, as players feed their new villages. */
export function aiSupply(state: GameState, villages: readonly Village[]): void {
  if (villages.length < 2) return;
  const fields = (v: Village) => RESOURCE_KEYS.reduce((s, k) => s + v.fields[k], 0);
  const young = [...villages].sort((a, b) => fields(a) - fields(b));
  for (const from of villages) {
    let carts = merchantsAvailable(state, from);
    if (carts * MERCHANT_CAPACITY < SUPPLY_LEAST) continue;
    for (const to of young) {
      if (to.id === from.id || fields(to) >= fields(from) - 4) continue;
      if (carts * MERCHANT_CAPACITY < SUPPLY_LEAST) break;
      const caps = storageCaps(to);
      const onTheWay = marchesTo(state, to.id).filter((m) => m.kind === 'trade');
      const each = (carts * MERCHANT_CAPACITY) / RESOURCE_KEYS.length;
      const goods = mapResources(from.resources, (have, k) => {
        const room = caps[k] * 0.9 - to.resources[k] - onTheWay.reduce((s, m) => s + m.loot[k], 0);
        return Math.max(0, Math.floor(Math.min(each, room, have - SUPPLY_KEEPS)));
      });
      if (RESOURCE_KEYS.reduce((s, k) => s + goods[k], 0) < SUPPLY_LEAST) continue;
      const check = checkSendResources(state, from.id, to.id, goods);
      if (!check.ok) continue;
      sendResources(state, from.id, to.id, goods);
      carts -= check.merchants;
    }
  }
}

/**
 * A clan researches the soldiers it uses most, from the village with the biggest Smithy,
 * and only with resources to spare (half again the price), so building does not stall.
 */
function aiResearch(state: GameState, owner: Tribe['id'], plan: ClanPlan): void {
  if (researchOf(state, owner).job) return;
  const smithies = villagesOf(state, owner).filter((v) => v.buildings.smithy > 0);
  if (smithies.length === 0) return;
  const lab = smithies.reduce((a, b) => (b.buildings.smithy > a.buildings.smithy ? b : a));
  // Axes and riders win wars, unless most villages are there to defend.
  const roles = Object.values(plan.roles);
  const mix = ROLE_MIX[roles.filter((r) => r === 'defense').length * 2 > roles.length ? 'defense' : 'offense'];
  const wanted = (Object.entries(mix) as [UnitId, number][]).filter(([u]) => RESEARCHABLE.includes(u)).sort((a, b) => b[1] - a[1]);
  for (const [unit] of wanted) {
    const c = checkResearch(state, lab.id, unit);
    if (!c.ok) continue;
    if (RESOURCE_KEYS.some((k) => lab.resources[k] < c.cost[k] * 1.5)) return;
    startResearch(state, lab.id, unit);
    return;
  }
}

/** The hour has this many turns; every clan has its own, so the work is spread over the hour. */
export const CLAN_SLOTS = 12;

/** The clans whose turn it is review their plans, build, trade and train, then farm, scout and fight. Mutates state and names them. */
export function clansTurn(state: GameState, slot: number, settle: (id: TribeId) => void): TribeId[] {
  const hour = Math.floor(state.time + 1e-9);
  const clans = aliveTribes(state).filter((t) => Number(t.id.slice(1)) % CLAN_SLOTS === slot);
  for (const tribe of clans) {
    settle(tribe.id);
    const def = PERSONALITIES[tribe.personality];
    const plan = planOf(tribe);
    reviewPlan(state, tribe, plan, def);
    aiResearch(state, tribe.id, plan);
    const villages = villagesOf(state, tribe.id);
    aiSupply(state, villages);
    // Clans draft in different hours, so no hour is much busier than another.
    const turn = hour + Number(tribe.id.slice(1));
    for (const [i, v] of villages.entries()) {
      aiTrade(v);
      // A Noble is worth waiting for: until it is paid, the village builds nothing else.
      if (wantsNoble(state, v, def, plan)) {
        if (checkTrain(state, v, 'noble', 1).ok) enqueueTraining(state, v, 'noble', 1);
        else {
          if ((turn + i) % DRAFT_EVERY === 0) aiTrain(state, v, def, plan, UNITS.noble.cost);
          continue;
        }
      }
      const saving = aiBuild(state, v, def, plan);
      if ((turn + i) % DRAFT_EVERY === 0) aiTrain(state, v, def, plan, saving);
    }
    warTurn(state, tribe);
  }
  return clans.map((t) => t.id);
}
