import { GUARD_RANGE } from '../data/relics';
import { DIFFICULTIES, type PersonalityDef } from '../data/tribes';
import { emptyUnits, UNIT_IDS, type UnitCounts } from '../data/units';
import { planOf } from './aiIntel';
import { defenseOf } from './aiPlan';
import { clearingArmies, launch, MAX_NOBLE_WAVES, NOBLE_ESCORT, readyArmies, type NobleArmy } from './aiWar';
import { allianceOf } from './alliance';
import { addUnits, attackStrength, ownedTroops, subUnits, totalUnits } from './army';
import { whenText } from './calendar';
import { defensePower } from './combat/simulate';
import { guardedBy, guardHost, hasRelicLand, middleOf } from './guardians';
import { garrisonOf, sendGuestsHome, stationedAbroad } from './guests';
import { marchesFrom, marchesTo, shrinesOf, villagesNear, villagesOf } from './lookup';
import { checkSend, sendArmy } from './movement';
import type { ClanPlan, GameState, Operation, Owner, Tribe, Village } from './types';
import { distance } from './world';

/*
 * How alliances win relics. No clan can do it alone: one member near the relic land takes a village there and
 * holds it as the base, the others send it defenders, and their attack armies meet before the shrine.
 */

/** Allies march this far to defend a base or to storm a shrine (tiles). */
export const HELP_RANGE = 45;
/** An alliance smaller than this keeps out of the relic land. */
const CAMPAIGN_MEMBERS = 3;
/** Bases an alliance holds in the relic land at a time, captured shrines left out. */
const MOST_BASES = 1;
/** Most armies that storm one shrine together. */
export const RELIC_ARMIES = 8;
/** For a base, Nobles walk further than for a farm. */
export const BASE_RANGE = 18;
/** Loyalty a clan counts on each Noble to take, and the least Nobles worth a storm. */
const NOBLE_HIT = 27;
const LEAST_NOBLES = 2;
/** Of its defenders, a village lends its allies this share. */
const LENT = 0.6;
/** Help is not sent in smaller bands than this. */
const LEAST_HELP = 200;
/** Defenders a base should have for each attacker's strength it must face. */
const SAFE_ODDS = 2;
/** An alliance dares to take a base with this much of it at home. */
const BOLD_ODDS = 1.2;
/** Strength a captured shrine should stand against, its guardians gone. */
const SHRINE_WATCH = 60000;

const guardedShrines = (state: GameState): Village[] => (hasRelicLand(state) ? shrinesOf(state).filter((s) => s.owner === 'barbarian') : []);

/** Villages of these owners in sight of a guarded shrine: from there their Nobles can win it. */
function basesOf(state: GameState, owners: readonly Owner[]): Village[] {
  const out = new Set<Village>();
  for (const s of guardedShrines(state)) for (const v of villagesNear(state, [s], GUARD_RANGE)) if (owners.includes(v.owner)) out.add(v);
  return [...out];
}

const campaigning = (state: GameState): boolean => state.time >= DIFFICULTIES[state.difficulty].relicStart;

/** Should this clan take a village in sight of a shrine now, as its alliance's base? */
export function wantsBase(state: GameState, tribe: Tribe): boolean {
  const a = allianceOf(state, tribe.id);
  if (!a || a.members.length < CAMPAIGN_MEMBERS || !campaigning(state) || !guardedShrines(state).length) return false;
  const bases = basesOf(state, a.members).filter((v) => !v.relic);
  return bases.length < MOST_BASES && !bases.some((v) => v.owner === tribe.id);
}

/** Have the allies in reach enough defenders between them to stand the guardians' next host? */
export function couldHoldBase(state: GameState, tribe: Tribe): boolean {
  const middle = middleOf(state);
  const host = guardHost(state.time);
  let troops = emptyUnits();
  for (const o of allianceOf(state, tribe.id)!.members) {
    if (o === 'player') continue;
    for (const v of villagesOf(state, o)) if (distance(v, middle) <= HELP_RANGE) troops = addUnits(troops, defenseOf(v.troops));
  }
  for (const u of UNIT_IDS) troops[u] *= LENT;
  return defensePower(troops, host, 3) >= BOLD_ODDS * attackStrength(host);
}

/** The member of an alliance that wants a base and lives nearest to the middle of the land: the one to work its way there. */
export function leadsTheWay(state: GameState, tribe: Tribe): boolean {
  if (!wantsBase(state, tribe)) return false;
  const middle = middleOf(state);
  const reach = (o: Owner) => villagesOf(state, o).reduce((d, v) => Math.min(d, distance(v, middle)), Infinity);
  const mine = reach(tribe.id);
  return allianceOf(state, tribe.id)!.members.every((o) => o === 'player' || o === tribe.id || reach(o) >= mine);
}

/** Is this village one of a clan's bases, so that its Nobles wait for the shrine? */
export const isBase = (state: GameState, v: Village): boolean => campaigning(state) && !!guardedBy(state, v);

/** The nearest shrine a base can win, with the villages it can win it from. */
function goalFrom(state: GameState, bases: readonly Village[]): Village | undefined {
  let best: Village | undefined;
  let bestD = Infinity;
  for (const s of guardedShrines(state)) {
    for (const b of bases) {
      const d = distance(b, s);
      if (d <= GUARD_RANGE && d < bestD) [best, bestD] = [s, d];
    }
  }
  return best;
}

/** The clan that leads the way brings its Nobles to its village nearest to a possible base, once that is near enough. */
export function gatherForBase(state: GameState, tribe: Tribe): void {
  if (!leadsTheWay(state, tribe)) return;
  const mine = villagesOf(state, tribe.id);
  let front: Village | undefined;
  let frontD = BASE_RANGE;
  for (const v of mine) {
    for (const t of villagesNear(state, [v], BASE_RANGE)) {
      if (t.owner !== 'barbarian' || t.oasis || t.relic || distance(v, t) >= frontD || !guardedBy(state, t)) continue;
      [front, frontD] = [v, distance(v, t)];
    }
  }
  if (front) gatherNobles(state, mine, front);
}

/** Attack armies of the whole alliance that can march into the relic land (the player commands their own). */
export const alliedArmies = (state: GameState, owners: readonly Owner[], goal: Village) => {
  // Reckon with a little more than the eye can see: a storm that fails costs the whole alliance dearly.
  const guard = emptyUnits();
  for (const u of UNIT_IDS) guard[u] = Math.ceil(goal.troops[u] * 1.15);
  const belief = { troops: guard, wall: goal.buildings.wall, resources: goal.resources };
  const armies = owners.flatMap((o) => (o === 'player' || o === 'barbarian' ? [] : readyArmies(state, state.tribes[o], planOf(state.tribes[o]), goal, belief, HELP_RANGE, true)));
  return { belief, armies };
};

/** Nobles gather at the base, a guard with each. */
function gatherNobles(state: GameState, mine: readonly Village[], base: Village): void {
  const coming = marchesTo(state, base.id).reduce((n, m) => n + (m.kind === 'reinforce' ? m.troops.noble : 0), 0);
  let have = base.troops.noble + coming;
  for (const v of mine) {
    if (have >= MAX_NOBLE_WAVES) return;
    if (v === base || !v.troops.noble || guardedBy(state, v) || distance(v, base) > HELP_RANGE) continue;
    const guard = v.troops.axe >= NOBLE_ESCORT ? 'axe' : v.troops.spear >= NOBLE_ESCORT ? 'spear' : null;
    if (!guard) continue;
    const nobles = Math.min(v.troops.noble, MAX_NOBLE_WAVES - have, Math.floor(v.troops[guard] / NOBLE_ESCORT));
    const troops = { ...emptyUnits(), noble: nobles, [guard]: nobles * NOBLE_ESCORT };
    if (!checkSend(state, v.id, base.id, troops, 'reinforce').ok) continue;
    sendArmy(state, v.id, base.id, troops, 'reinforce');
    have += nobles;
  }
}

/** The clan with a base leads the storm on its shrine; its allies' armies come along. True when one is under way. */
export function planRelic(state: GameState, tribe: Tribe, plan: ClanPlan, def: PersonalityDef): boolean {
  if (!campaigning(state)) return false;
  const members = allianceOf(state, tribe.id)?.members ?? [tribe.id];
  const bases = basesOf(state, [tribe.id]);
  const goal = goalFrom(state, bases);
  if (!goal) return clearForPlayer(state, tribe, plan, def, members);
  const mine = villagesOf(state, tribe.id);
  const near = bases.filter((b) => distance(b, goal) <= GUARD_RANGE);
  // Nobles only come to a base that can stand the next host.
  if (near.every((b) => shortOf(state, b).missing > 0 && !b.troops.noble)) return false;
  const court = near.reduce((a, b) => (b.troops.noble > a.troops.noble ? b : a));
  gatherNobles(state, mine, court);
  if (plan.operation) return false;
  const nobles: NobleArmy[] = [];
  for (const b of near) {
    const guard = (['axe', 'spear', 'sword'] as const).find((u) => b.troops[u] >= NOBLE_ESCORT);
    if (!guard) continue;
    const n = Math.min(b.troops.noble, Math.floor(b.troops[guard] / NOBLE_ESCORT), MAX_NOBLE_WAVES - nobles.length);
    for (let i = 0; i < n; i++) nobles.push({ village: b, troops: { ...emptyUnits(), noble: 1, [guard]: NOBLE_ESCORT } });
  }
  if (nobles.length < Math.min(LEAST_NOBLES, Math.ceil(goal.loyalty / NOBLE_HIT))) return false;
  const { belief, armies } = alliedArmies(state, members, goal);
  // The escorts are not there to clear the way.
  const free = armies
    .map((a) => ({ ...a, troops: nobles.filter((n) => n.village === a.village).reduce((u, n) => subUnits(u, { ...n.troops, noble: 0 }), a.troops) }))
    .filter((a) => totalUnits(a.troops) > 0);
  const clearing = clearingArmies(state, tribe.id, def, free, goal, belief, Math.max(def.maxLoss, 0.6), RELIC_ARMIES);
  return !!clearing && launch(state, plan, goal, clearing, nobles);
}

/** When the player holds the base, their allies break the guard of the shrine, and leave the Nobles to the player. */
function clearForPlayer(state: GameState, tribe: Tribe, plan: ClanPlan, def: PersonalityDef, members: readonly Owner[]): boolean {
  if (plan.operation || members.find((o) => o !== 'player') !== tribe.id || !members.includes('player')) return false;
  const goal = goalFrom(state, basesOf(state, ['player']));
  if (!goal || totalUnits(goal.troops) < 0.4 * totalUnits(goal.barbarian!.garrison)) return false;
  if (marchesTo(state, goal.id).some((m) => m.kind === 'assault')) return false;
  const { belief, armies } = alliedArmies(state, members, goal);
  const clearing = clearingArmies(state, tribe.id, def, armies, goal, belief, Math.max(def.maxLoss, 0.6), RELIC_ARMIES);
  if (!clearing || !launch(state, plan, goal, clearing, [])) return false;
  state.log.push({ at: state.time, kind: 'diplomacy', villageId: goal.id, text: `Your allies storm ${goal.name} on ${whenText((plan.operation as Operation | undefined)?.landAt ?? state.time)} with ${clearing.length} ${clearing.length === 1 ? 'army' : 'armies'}. Send your Nobles in right behind them.` });
  return true;
}

/** How much more defense a base or a captured shrine needs, against these attackers. 0 = it stands, or is nobody's worry. */
function shortOf(state: GameState, v: Village): { missing: number; against: UnitCounts } {
  const against = v.wrathAt !== undefined ? guardHost(v.wrathAt) : { ...emptyUnits(), axe: 700, lightCav: 380 };
  const strength = v.wrathAt !== undefined ? attackStrength(against) : SHRINE_WATCH;
  const coming = marchesTo(state, v.id).reduce((s, m) => (m.kind === 'support' || m.kind === 'reinforce' ? addUnits(s, m.troops) : s), garrisonOf(v));
  return { missing: SAFE_ODDS * strength - defensePower(coming, against, v.buildings.wall), against };
}

const needsHelp = (state: GameState, v: Village): boolean => hasRelicLand(state) && (v.wrathAt !== undefined || (!!v.relic && v.owner !== 'barbarian'));

/** Sends defenders to the alliance's villages in the relic land, and calls them home when nothing is left to guard. */
export function helpAllies(state: GameState, tribe: Tribe): void {
  const mine = villagesOf(state, tribe.id);
  for (const v of mine) for (const { host } of stationedAbroad(state, v)) if (!needsHelp(state, host)) sendGuestsHome(state, host, v.id);
  const members = allianceOf(state, tribe.id)?.members ?? [tribe.id];
  // The base that already stands best comes first: help spread thin saves none of them.
  const hosts = members.flatMap((o) => villagesOf(state, o).filter((v) => needsHelp(state, v))).sort((a, b) => totalUnits(garrisonOf(b)) - totalUnits(garrisonOf(a)));
  for (const host of hosts) {
    let { missing, against } = shortOf(state, host);
    if (missing <= 0) continue;
    const donors = mine.filter((v) => v !== host && !needsHelp(state, v) && distance(v, host) <= HELP_RANGE).sort((a, b) => distance(a, host) - distance(b, host));
    for (const v of donors) {
      if (missing <= 0) break;
      const all = defenseOf(ownedTroops(state, v));
      const away = marchesFrom(state, v.id).filter((m) => m.kind === 'support').reduce((s, m) => addUnits(s, m.troops), stationedAbroad(state, v).reduce((s, x) => addUnits(s, x.troops), emptyUnits()));
      const troops = emptyUnits();
      for (const u of UNIT_IDS) troops[u] = Math.max(0, Math.min(v.troops[u], Math.floor(LENT * all[u]) - away[u]));
      if (totalUnits(troops) < LEAST_HELP || !checkSend(state, v.id, host.id, troops, 'support').ok) continue;
      sendArmy(state, v.id, host.id, troops, 'support');
      missing -= defensePower(troops, against, host.buildings.wall);
    }
  }
}
