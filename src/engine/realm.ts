import type { BuildingId } from '../data/buildings';
import { CULTURES, type CultureDef } from '../data/cultures';
import type { Resources } from '../data/resources';
import { DOMINION_MIN_POP, DOMINION_SHARE, RELIC_HOLD_HOURS, RELIC_IDS, RELICS_TO_WIN, type RelicId } from '../data/relics';
import { UNIT_IDS, UNITS, type TrainingBuilding, type UnitClass, type UnitId } from '../data/units';
import type { BattleEffects } from './combat/modifiers';
import { aliveTribes, ownerName, villagesOf } from './diplomacy';
import type { GameEvent, GameState, Owner, Village, VillageId } from './types';
import { researchMods } from './research';
import { population } from './village';

// ---------- cultures ----------

/** The culture of a village's owner. Barbarians have none. */
export function cultureOf(state: GameState, owner: Owner): CultureDef | null {
  if (owner === 'player') return CULTURES[state.culture];
  if (owner === 'barbarian') return null;
  return CULTURES[state.tribes[owner]?.culture] ?? null;
}

/** What one unit costs this owner. */
export const unitCost = (_state: GameState, _owner: Owner, unitId: UnitId): Resources => ({ ...UNITS[unitId].cost });

/** Multiplier on a building's cost for this owner. */
export const buildingCostFactor = (state: GameState, owner: Owner, id: BuildingId): number =>
  id === 'wall' ? (cultureOf(state, owner)?.wallCost ?? 1) : 1;

/** Multiplier on construction time for this owner. */
export const buildTimeFactor = (state: GameState, owner: Owner): number => cultureOf(state, owner)?.buildTime ?? 1;

/** Extra tiles per game hour for this owner's mounted units. */
export const mountedSpeedBonus = (state: GameState, owner: Owner): number => cultureOf(state, owner)?.mountedSpeed ?? 0;

/** Strength of this owner's scouts in the scout clash. */
export const scoutPower = (state: GameState, owner: Owner): number => cultureOf(state, owner)?.scoutPower ?? 1;

// ---------- relics ----------

/** Which villages are shrines never changes, so each world state's list is looked up once. */
const shrineCache = new WeakMap<VillageId[], VillageId[]>();
function shrines(state: GameState): VillageId[] {
  let list = shrineCache.get(state.villageOrder);
  if (!list || list.some((id) => !state.villages[id]?.relic)) {
    list = state.villageOrder.filter((id) => state.villages[id].relic);
    shrineCache.set(state.villageOrder, list);
  }
  return list;
}

/** Relics an owner holds: the shrines it owns. */
export function relicsOf(state: GameState, owner: Owner): RelicId[] {
  const out: RelicId[] = [];
  for (const id of shrines(state)) {
    const v = state.villages[id];
    if (v.relic && v.owner === owner) out.push(v.relic);
  }
  return out;
}

export const holdsRelic = (state: GameState, owner: Owner, relic: RelicId): boolean =>
  owner !== 'barbarian' && relicsOf(state, owner).includes(relic);

/** Production multiplier from relics. */
export const relicProduction = (state: GameState, owner: Owner): number => (holdsRelic(state, owner, 'crown') ? 1.1 : 1);

/** Training points multiplier from relics. */
export const trainingSpeed = (state: GameState, owner: Owner, _building?: TrainingBuilding): number => (holdsRelic(state, owner, 'loom') ? 1.2 : 1);

/** Noble loyalty hits multiplier: culture and relics. */
export const envoyPower = (state: GameState, owner: Owner): number =>
  (cultureOf(state, owner)?.noblePower ?? 1) * (holdsRelic(state, owner, 'antlers') ? 1.3 : 1);

// ---------- battle ----------

/** What cultures and relics add to a battle between an attacking owner and a defending village. */
export interface RealmMods {
  att: number;
  def: number;
  /** Attack multiplier per unit class. */
  attClass: Partial<Record<UnitClass, number>>;
  /** Attack multiplier for mounted units. */
  attMounted: number;
  /** Defense multiplier per unit class (the defender's culture). */
  defClass: Partial<Record<UnitClass, number>>;
  /** Multiplies the effective wall level. */
  wallFactor: number;
  /** Multiplies the loyalty the attacker's Nobles take away. */
  envoy: number;
  /** Multiplies what the attackers carry home. */
  carry: number;
  /** Smithy research: attack per attacking unit, defense per defending unit. */
  attUnit: Partial<Record<UnitId, number>>;
  defUnit: Partial<Record<UnitId, number>>;
}

/** What the two sides' cultures alone add to a battle (no relics). Also used by the balance backtest. */
export function cultureMods(a: CultureDef | null, d: CultureDef | null): RealmMods {
  return {
    att: 1,
    def: 1,
    attClass: { ...(a?.classAttack ?? {}) },
    attMounted: a?.mountedAttack ?? 1,
    defClass: { ...(d?.classDefense ?? {}) },
    wallFactor: d?.wallStrength ?? 1,
    envoy: a?.noblePower ?? 1,
    carry: a?.carry ?? 1,
    attUnit: {},
    defUnit: {},
  };
}

export function realmMods(state: GameState, attacker: Owner, defender: Village): RealmMods {
  return {
    ...cultureMods(cultureOf(state, attacker), cultureOf(state, defender.owner)),
    att: holdsRelic(state, attacker, 'horn') ? 1.1 : 1,
    def: holdsRelic(state, defender.owner, 'seal') ? 1.15 : 1,
    envoy: envoyPower(state, attacker),
    attUnit: researchMods(state, attacker),
    defUnit: researchMods(state, defender.owner),
  };
}

/** Folds realm modifiers into a battle's effects. Mutates them. */
export function applyRealm(e: BattleEffects, r: RealmMods | undefined): void {
  if (!r) return;
  e.all.att *= r.att;
  e.all.def *= r.def;
  e.wallFactor *= r.wallFactor;
  e.carryFactor *= r.carry;
  e.all.attMounted *= r.attMounted;
  for (const [cls, f] of Object.entries(r.attClass)) e.all.attClass[cls as UnitClass] *= f ?? 1;
  for (const [cls, f] of Object.entries(r.defClass)) e.all.defClass[cls as UnitClass] *= f ?? 1;
  for (const id of UNIT_IDS) {
    e.all.attUnit[id] *= r.attUnit[id] ?? 1;
    e.all.defUnit[id] *= r.defUnit[id] ?? 1;
  }
}

// ---------- victory ----------

/** Share of all tribes' people (player included) living in an owner's villages. */
export function peopleShare(state: GameState, owner: Owner): { mine: number; total: number } {
  const owners: Owner[] = ['player', ...aliveTribes(state).map((t) => t.id)];
  let total = 0;
  let mine = 0;
  for (const o of owners) {
    const pop = villagesOf(state, o).reduce((s, v) => s + population(v), 0);
    total += pop;
    if (o === owner) mine = pop;
  }
  return { mine, total };
}

/** Who holds enough relics to be on the way to a relic victory. */
export function relicLeader(state: GameState): Owner | null {
  const counts = new Map<Owner, number>();
  for (const id of RELIC_IDS) {
    const shrine = state.villageOrder.map((v) => state.villages[v]).find((v) => v.relic === id);
    if (!shrine || shrine.owner === 'barbarian') continue;
    counts.set(shrine.owner, (counts.get(shrine.owner) ?? 0) + 1);
  }
  for (const [owner, n] of counts) if (n >= RELICS_TO_WIN) return owner;
  return null;
}

/** Game hours left before the relic leader wins, or null. */
export const relicCountdown = (state: GameState): number | null =>
  state.relicRace ? Math.max(0, RELIC_HOLD_HOURS - (state.time - state.relicRace.since)) : null;

/** Updates the relic race and checks both victories. Runs every game hour. Mutates state. */
export function checkVictory(state: GameState, events: GameEvent[]): void {
  if (state.outcome || state.playOn) {
    // After a victory the player may keep playing: no more endings, but the race is still tracked.
    trackRelics(state, events);
    return;
  }
  trackRelics(state, events);
  const race = state.relicRace;
  if (race && state.time - race.since >= RELIC_HOLD_HOURS) {
    state.outcome = { kind: race.owner === 'player' ? 'relicWin' : 'relicLoss', at: state.time, by: race.owner };
    events.push({
      at: state.time,
      kind: race.owner === 'player' ? 'conquest' : 'warning',
      text:
        race.owner === 'player'
          ? `Your tribe has held ${RELICS_TO_WIN} relics for ${RELIC_HOLD_HOURS} hours. The land bows to you!`
          : `${ownerName(state, race.owner)} held ${RELICS_TO_WIN} relics for ${RELIC_HOLD_HOURS} hours and rules the land.`,
    });
    return;
  }
  if (state.observer) return;
  const { mine, total } = peopleShare(state, 'player');
  if (mine >= DOMINION_MIN_POP && total > 0 && mine / total >= DOMINION_SHARE) {
    state.outcome = { kind: 'dominion', at: state.time, by: 'player' };
    events.push({ at: state.time, kind: 'conquest', text: `${Math.round(DOMINION_SHARE * 100)}% of all people in the land now live under your banner. Dominion is yours!` });
  }
}

function trackRelics(state: GameState, events: GameEvent[]): void {
  const leader = relicLeader(state);
  const was = state.relicRace?.owner ?? null;
  if (leader === was) return;
  if (leader) {
    state.relicRace = { owner: leader, since: state.time };
    events.push({
      at: state.time,
      kind: leader === 'player' ? 'conquest' : 'warning',
      text:
        leader === 'player'
          ? `You hold ${RELICS_TO_WIN} relics! Keep them for ${RELIC_HOLD_HOURS} hours to win.`
          : `${ownerName(state, leader)} holds ${RELICS_TO_WIN} relics! If they keep them for ${RELIC_HOLD_HOURS} hours, they rule the land.`,
    });
  } else {
    state.relicRace = undefined;
    events.push({ at: state.time, kind: 'info', text: `${ownerName(state, was!)} no longer holds ${RELICS_TO_WIN} relics. The race is open again.` });
  }
}

/** A short description of a relic's holder for the UI. */
export const relicHolder = (state: GameState, relic: RelicId): Village | undefined =>
  state.villageOrder.map((id) => state.villages[id]).find((v) => v.relic === relic);

