import { mapResources, RESOURCE_KEYS, zeroResources, type Resources } from '../data/resources';
import { UNIT_IDS } from '../data/units';
import { ownedTroops, totalUnits } from './army';
import { MAX_HISTORY, STAT_EVERY } from './chronicle';
import { standing } from './diplomacy';
import { villagesOf } from './lookup';
import type { BattleReport, ClanPoint, ClanTotals, GameState, Owner, TribeId, WorldPoint } from './types';
import { grainUpkeep, netProduction, population, storageCaps } from './village';

/**
 * What an observer can follow over time: battle tallies per owner, and every few game hours a point of
 * history for each clan and for the land as a whole. Only observer worlds keep these.
 */

export const zeroTotals = (): ClanTotals => ({
  attacksWon: 0,
  attacksLost: 0,
  defensesHeld: 0,
  defensesLost: 0,
  lootTaken: 0,
  lootLost: 0,
  slain: 0,
  lost: 0,
  captured: 0,
  villagesLost: 0,
});

const addResources = (a: Resources, b: Resources): Resources => mapResources(a, (x, k) => x + b[k]);
const sum = (r: Record<string, number>) => Object.values(r).reduce((t, x) => t + x, 0);

/** An owner's battle tallies (zeros when it has none yet). */
export const totalsOf = (state: GameState, owner: Owner): ClanTotals => state.clanTotals?.[owner] ?? zeroTotals();

/** Counts one battle for both sides. */
export function tallyBattle(state: GameState, r: BattleReport): void {
  const all = (state.clanTotals ??= {});
  const att = (all[r.attackerOwner] ??= zeroTotals());
  const def = (all[r.defenderOwner] ??= zeroTotals());
  const loot = sum(r.loot);
  const attLost = totalUnits(r.attackerLosses);
  const defLost = totalUnits(r.defenderLosses);
  if (r.attackerWon) {
    att.attacksWon += 1;
    def.defensesLost += 1;
  } else {
    att.attacksLost += 1;
    def.defensesHeld += 1;
  }
  att.lootTaken += loot;
  def.lootLost += loot;
  att.slain += defLost;
  att.lost += attLost;
  def.slain += attLost;
  def.lost += defLost;
  if (r.captured) {
    att.captured += 1;
    def.villagesLost += 1;
  }
}

/** A clan right now. */
export function clanPoint(state: GameState, owner: Owner): ClanPoint {
  let people = 0;
  let army = 0;
  let production = zeroResources();
  let stores = zeroResources();
  const vs = villagesOf(state, owner);
  for (const v of vs) {
    people += population(v);
    army += totalUnits(ownedTroops(state, v));
    production = addResources(production, netProduction(state, v));
    stores = addResources(stores, v.resources);
  }
  const levels = state.research[owner]?.levels ?? {};
  const research = UNIT_IDS.reduce((n, u) => n + (levels[u] ?? 0), 0);
  return { at: state.time, people, army, villages: vs.length, production, stores, research };
}

/**
 * Every STAT_EVERY game hours in an observer world: a point for each living clan and one for the land, with the
 * battles, loot and captures since the last point (read from the day reports of the period).
 */
export function recordWorld(state: GameState, turn: number): void {
  if (!state.observer || turn % STAT_EVERY !== 0) return;
  const hist = (state.clanHistory ??= {});
  let world: WorldPoint = { at: turn, people: 0, army: 0, production: zeroResources(), stores: zeroResources(), battles: 0, loot: 0, captures: 0 };
  for (const id of state.tribeOrder) {
    if (state.tribes[id].fallen !== undefined) continue;
    const p = { ...clanPoint(state, id), at: turn };
    hist[id] = [...(hist[id] ?? []), p].slice(-MAX_HISTORY);
    world = { ...world, people: world.people + p.people, army: world.army + p.army, production: addResources(world.production, p.production), stores: addResources(world.stores, p.stores) };
  }
  const since = turn - STAT_EVERY;
  for (const r of state.reports) {
    if (r.kind !== 'battle' || r.at <= since || r.at > turn) continue;
    world.battles += 1;
    world.loot += sum(r.loot);
    if (r.captured) world.captures += 1;
  }
  state.worldHistory = [...(state.worldHistory ?? []), world].slice(-MAX_HISTORY);
}

/**
 * How many hours of output the land holds in store, per resource: low means it is spent as fast as it is
 * made (scarce), high means it piles up. A resource made at a loss (grain eaten faster than grown) is 0.
 */
export function stockDays(production: Resources, stores: Resources): Resources {
  const out = zeroResources();
  for (const k of RESOURCE_KEYS) out[k] = production[k] > 0 ? stores[k] / production[k] : 0;
  return out;
}

/** One clan's line in the observer's ledger. */
export interface LedgerRow {
  id: TribeId;
  villages: number;
  people: number;
  might: number;
  score: number;
  /** Net per hour (grain after upkeep). */
  production: Resources;
  stores: Resources;
  caps: Resources;
  /** Grain eaten an hour by people and troops. */
  upkeep: number;
  troopsHome: number;
  troopsAway: number;
  research: number;
  totals: ClanTotals;
}

export function ledgerRow(state: GameState, id: TribeId): LedgerRow {
  const vs = villagesOf(state, id);
  const own = new Set(vs.map((v) => v.id));
  let production = zeroResources();
  let stores = zeroResources();
  let caps = zeroResources();
  let upkeep = 0;
  let troopsHome = 0;
  for (const v of vs) {
    production = addResources(production, netProduction(state, v));
    stores = addResources(stores, v.resources);
    caps = addResources(caps, storageCaps(v));
    upkeep += grainUpkeep(state, v);
    troopsHome += totalUnits(v.troops);
  }
  const troopsAway = state.movements.reduce((n, m) => n + (own.has(m.homeId) && m.kind !== 'trade' ? totalUnits(m.troops) : 0), 0);
  const st = standing(state, id);
  const levels = state.research[id]?.levels ?? {};
  return {
    id,
    villages: vs.length,
    people: st.population,
    might: st.might,
    score: st.score,
    production,
    stores,
    caps,
    upkeep,
    troopsHome,
    troopsAway,
    research: UNIT_IDS.reduce((n, u) => n + (levels[u] ?? 0), 0),
    totals: totalsOf(state, id),
  };
}
