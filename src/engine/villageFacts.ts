import type { BuildingId } from '../data/buildings';
import type { ResourceKey, Resources } from '../data/resources';
import type { TraitId } from '../data/traits';
import type { UnitCounts, UnitId } from '../data/units';
import { intelFor } from './intel';
import { oasesHeldBy } from './lookup';
import type { GameState, Movement, Terrain, Village, VillageId } from './types';
import { netProduction, population, storageCaps } from './village';
import { terrainAt } from './world';

/** A fact the viewer knows, possibly from an old look (`asOf` is the game hour it was seen). */
export type Known<T> = { known: true; value: T; asOf?: number } | { known: false };

const exact = <T>(value: T): Known<T> => ({ known: true, value });
const seen = <T>(value: T, asOf: number): Known<T> => ({ known: true, value, asOf });
const unknown: Known<never> = { known: false };

/** Everything a viewer may know about one village. */
export interface VillageFacts {
  village: Village;
  terrain: Terrain;
  /** The viewer sees this village as it is (their own, or any village to an observer). */
  exact: boolean;
  /** Public: anyone can count a village's houses. */
  population: number;
  loyalty: Known<number>;
  fields: Known<Record<ResourceKey, number>>;
  buildings: Known<Partial<Record<BuildingId, number>>>;
  wall: Known<number>;
  stores: Known<Resources>;
  caps: Known<Resources>;
  production: Known<Resources>;
  /** At home. From scouts as a range (min = max when counted exactly). */
  troops: Known<{ min: UnitCounts; max: UnitCounts }>;
  traits: Known<{ list: TraitId[]; complete: boolean }>;
  research: Known<Partial<Record<UnitId, number>>>;
  /** Armies that left this village and are still out. */
  outgoing: Movement[];
  /** Armies on their way here that the viewer knows about. */
  incoming: Movement[];
  /** Oases this village holds (public: the map shows it). */
  oases: readonly Village[];
}

/**
 * What `viewer` knows about a village. An observer ('all') sees everything; a player sees their own villages
 * exactly and the rest only through intel: scouts and battles, each with the day it was learned.
 */
export function knownVillage(state: GameState, id: VillageId, viewer: 'all' | 'player'): VillageFacts | null {
  const v = state.villages[id];
  if (!v) return null;
  const terrain = terrainAt(state.world, v.x, v.y);
  const isExact = viewer === 'all' || v.owner === 'player';
  const base = { village: v, terrain, exact: isExact, population: population(v), oases: oasesHeldBy(state, v.id) };

  if (isExact) {
    const research = v.owner === 'barbarian' ? {} : (state.research[v.owner]?.levels ?? {});
    return {
      ...base,
      loyalty: exact(v.loyalty),
      fields: v.oasis ? unknown : exact(v.fields),
      buildings: v.oasis ? unknown : exact(v.buildings),
      wall: exact(v.buildings.wall),
      stores: v.oasis ? unknown : exact(v.resources),
      caps: v.oasis ? unknown : exact(storageCaps(v)),
      production: v.oasis || v.owner === 'barbarian' ? unknown : exact(netProduction(state, v)),
      troops: exact({ min: v.troops, max: v.troops }),
      traits: exact({ list: v.traits, complete: true }),
      research: exact(research),
      outgoing: state.movements.filter((m) => m.homeId === v.id && m.kind !== 'return'),
      incoming: state.movements.filter((m) => m.toId === v.id && m.homeId !== v.id),
    };
  }

  // Someone else's village, seen through the player's intel.
  const intel = intelFor(state, v.id);
  return {
    ...base,
    loyalty: intel.loyalty ? seen(intel.loyalty.value, intel.loyalty.at) : unknown,
    fields: unknown,
    buildings: intel.buildings ? seen(intel.buildings.levels, intel.buildings.at) : unknown,
    wall: intel.wall ? seen(intel.wall.level, intel.wall.at) : unknown,
    stores: intel.resources ? seen(intel.resources.amount, intel.resources.at) : unknown,
    caps: unknown,
    production: unknown,
    troops: intel.troops ? seen({ min: intel.troops.min, max: intel.troops.max }, intel.troops.at) : unknown,
    traits: intel.traits.length || intel.traitsComplete ? exact({ list: intel.traits, complete: intel.traitsComplete }) : unknown,
    research: unknown,
    outgoing: [],
    // The player's own armies on the way, and attacks on it the player could not know about stay hidden.
    incoming: state.movements.filter((m) => m.toId === v.id && state.villages[m.homeId]?.owner === 'player'),
  };
}
