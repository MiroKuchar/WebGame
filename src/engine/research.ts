import { factorOf } from '../data/speed';
import { BUILDINGS } from '../data/buildings';
import { RESEARCH_MAX, researchCap, researchCost, researchHours, researchFactor } from '../data/research';
import { mapResources, RESOURCE_KEYS, type Resources } from '../data/resources';
import { FIGHTER_IDS, UNITS, type UnitId } from '../data/units';
import { villagesOf } from './diplomacy';
import type { GameEvent, GameState, Owner, ResearchState, VillageId } from './types';
import { storageCaps } from './village';

/*
 * Smithy research belongs to the whole tribe: each level makes one kind of soldier stronger
 * in attack and defense, wherever it fights. One research at a time; the biggest Smithy sets the limit.
 */

const EMPTY: ResearchState = { levels: {} };

export const researchOf = (state: GameState, owner: Owner): ResearchState => state.research[owner] ?? EMPTY;

export const researchLevel = (state: GameState, owner: Owner, unit: UnitId): number => researchOf(state, owner).levels[unit] ?? 0;

/** The tribe's biggest Smithy. */
export const smithyLevel = (state: GameState, owner: Owner): number => Math.max(0, ...villagesOf(state, owner).map((v) => v.buildings.smithy));

/** Units the Smithy can research. */
export const RESEARCHABLE: readonly UnitId[] = FIGHTER_IDS;

export type ResearchCheck = { cost: Resources; toLevel: number; /** Game hours at this world's building speed. */ hours: number } & ({ ok: true } | { ok: false; reason: string });

export function checkResearch(state: GameState, villageId: VillageId, unit: UnitId): ResearchCheck {
  const v = state.villages[villageId];
  const owner = v?.owner ?? 'player';
  const toLevel = researchLevel(state, owner, unit) + 1;
  const smithy = smithyLevel(state, owner);
  const capped = Math.min(toLevel, RESEARCH_MAX);
  const base = { cost: researchCost(unit, capped), toLevel, hours: researchHours(capped, smithy) / factorOf(state.speed, 'build') };
  const fail = (reason: string): ResearchCheck => ({ ok: false, reason, ...base });
  if (!v || v.owner === 'barbarian') return fail('Unknown village');
  if (!RESEARCHABLE.includes(unit)) return fail(`${UNITS[unit].plural} cannot be researched`);
  if (toLevel > RESEARCH_MAX) return fail('Fully researched');
  if (smithy === 0) return fail(`Build a ${BUILDINGS.smithy.name} first`);
  if (toLevel > researchCap(smithy)) return fail(`Needs a ${BUILDINGS.smithy.name} of level ${[1, 5, 10][toLevel - 1]}`);
  if (researchOf(state, owner).job) return fail('The smiths are busy with another research');
  const caps = storageCaps(v);
  const big = RESOURCE_KEYS.find((k) => base.cost[k] > caps[k]);
  if (big) return fail(`Costs more than ${v.name} can store. Build a bigger ${big === 'grain' ? 'Granary' : 'Warehouse'}`);
  if (RESOURCE_KEYS.some((k) => v.resources[k] < base.cost[k])) return fail('Not enough resources');
  return { ok: true, ...base };
}

/** Pays and starts a research. Assumes checkResearch passed. Mutates the state. */
export function startResearch(state: GameState, villageId: VillageId, unit: UnitId): void {
  const v = state.villages[villageId];
  const c = checkResearch(state, villageId, unit);
  v.resources = mapResources(v.resources, (have, k) => have - c.cost[k]);
  const r = (state.research[v.owner] ??= { levels: {} });
  r.job = { unit, toLevel: c.toLevel, finishAt: state.time + c.hours, totalHours: c.hours, villageId, cost: c.cost };
}

/** Cancels the research under way and refunds it in full (up to storage). Mutates the state. */
export function cancelResearch(state: GameState, owner: Owner): boolean {
  const r = state.research[owner];
  if (!r?.job) return false;
  const v = state.villages[r.job.villageId];
  if (v && v.owner === owner) {
    const caps = storageCaps(v);
    const cost = r.job.cost;
    v.resources = mapResources(v.resources, (have, k) => Math.min(caps[k], have + cost[k]));
  }
  r.job = undefined;
  return true;
}

/** The game hour the next research finishes, or Infinity. */
export const nextResearchAt = (state: GameState): number =>
  Object.values(state.research).reduce((t, r) => (r?.job && r.job.finishAt < t ? r.job.finishAt : t), Infinity);

/** Completes every research finished by now. Mutates the state. */
export function completeResearch(state: GameState, events: GameEvent[]): void {
  for (const [owner, r] of Object.entries(state.research) as [Owner, ResearchState][]) {
    if (!r.job || r.job.finishAt > state.time + 1e-9) continue;
    const { unit, toLevel } = r.job;
    r.levels[unit] = toLevel;
    r.job = undefined;
    if (owner === 'player') {
      state.stats.totals.researched += 1;
      events.push({ at: state.time, kind: 'research', text: `The smiths finished their work: ${UNITS[unit].plural} are now at research level ${toLevel} (+${Math.round((researchFactor(toLevel) - 1) * 100)}% attack and defense).` });
    }
  }
}

/** Attack and defense multipliers per unit from an owner's research. */
export function researchMods(state: GameState, owner: Owner): Partial<Record<UnitId, number>> {
  const out: Partial<Record<UnitId, number>> = {};
  for (const [unit, level] of Object.entries(researchOf(state, owner).levels) as [UnitId, number][]) if (level > 0) out[unit] = researchFactor(level);
  return out;
}
