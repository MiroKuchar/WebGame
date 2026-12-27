import type { BuildingId } from '../data/buildings';
import { CULTURES, type CultureDef } from '../data/cultures';
import type { Resources } from '../data/resources';
import { DOMINION_HOLD_HOURS, DOMINION_SHARE } from '../data/alliances';
import { RELIC_HOLD_HOURS, RELICS_TO_WIN, type RelicId } from '../data/relics';
import { UNIT_IDS, UNITS, type TrainingBuilding, type UnitClass, type UnitId } from '../data/units';
import type { BattleEffects } from './combat/modifiers';
import { membersOf, onSide, sideOf, sideStandings, villagesToRule } from './alliance';
import { ownerName } from './diplomacy';
import { shrinesOf } from './lookup';
import type { GameEvent, GameState, Owner, Side, Village } from './types';
import { researchMods } from './research';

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

/** Relics an owner holds: the shrines it owns. */
export function relicsOf(state: GameState, owner: Owner): RelicId[] {
  const out: RelicId[] = [];
  for (const v of shrinesOf(state)) if (v.owner === owner) out.push(v.relic!);
  return out;
}

export const holdsRelic = (state: GameState, owner: Owner, relic: RelicId): boolean =>
  owner !== 'barbarian' && shrinesOf(state).some((v) => v.relic === relic && v.owner === owner);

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

/** The side that holds enough relics to be on the way to a relic victory. */
export function relicLeader(state: GameState): Side | null {
  const counts = new Map<Side, number>();
  for (const v of shrinesOf(state)) {
    if (v.owner === 'barbarian') continue;
    const side = sideOf(state, v.owner);
    counts.set(side, (counts.get(side) ?? 0) + 1);
  }
  for (const [side, n] of counts) if (n >= RELICS_TO_WIN) return side;
  return null;
}

/** Relics a side holds together. */
export const sideRelics = (state: GameState, side: Side): RelicId[] => membersOf(state, side).flatMap((o) => relicsOf(state, o));

/** Game hours left before the relic leader wins, or null. */
export const relicCountdown = (state: GameState): number | null =>
  state.relicRace ? Math.max(0, RELIC_HOLD_HOURS - (state.time - state.relicRace.since)) : null;

/** The side that holds enough of the settled villages to rule, if any. */
export function dominionLeader(state: GameState): Side | null {
  const { sides, total } = sideStandings(state);
  return sides.length > 0 && sides[0].villages >= villagesToRule(total) ? sides[0].side : null;
}

const plural = (state: GameState, side: Side): string => (side === 'player' ? 'Your tribe' : ownerName(state, side));

/** Updates both races and ends the game when one is won. Runs every game hour. Mutates state. */
export function checkVictory(state: GameState, events: GameEvent[]): void {
  track(state, 'relicRace', relicLeader(state), `${RELICS_TO_WIN} relics`, RELIC_HOLD_HOURS, events);
  track(state, 'dominion', dominionLeader(state), `${Math.round(DOMINION_SHARE * 100)}% of all settled villages`, DOMINION_HOLD_HOURS, events);
  // After a victory the player may keep playing: no more endings, but the races are still tracked.
  if (state.outcome || state.playOn) return;
  const { dominion, relicRace } = state;
  const byLand = !!dominion && state.time - dominion.since >= DOMINION_HOLD_HOURS;
  const won = byLand ? dominion : relicRace && state.time - relicRace.since >= RELIC_HOLD_HOURS ? relicRace : null;
  if (!won) return;
  const mine = onSide(state, won.side, 'player');
  state.outcome = { kind: byLand ? (mine ? 'dominion' : 'dominionLoss') : mine ? 'relicWin' : 'relicLoss', at: state.time, by: won.side };
  const what = byLand ? `${Math.round(DOMINION_SHARE * 100)}% of all settled villages for ${DOMINION_HOLD_HOURS} hours` : `${RELICS_TO_WIN} relics for ${RELIC_HOLD_HOURS} hours`;
  events.push({ at: state.time, kind: mine ? 'conquest' : 'warning', text: `${plural(state, won.side)} held ${what} and rules the land.${mine ? ' The victory is yours!' : ''}` });
}

function track(state: GameState, key: 'relicRace' | 'dominion', leader: Side | null, what: string, hours: number, events: GameEvent[]): void {
  const was = state[key]?.side ?? null;
  if (leader === was) return;
  state[key] = leader ? { side: leader, since: state.time } : undefined;
  if (leader) {
    const mine = onSide(state, leader, 'player');
    events.push({
      at: state.time,
      kind: mine ? 'conquest' : 'warning',
      text: mine ? `Your side holds ${what}! Keep them for ${hours} hours to win.` : `${ownerName(state, leader)} holds ${what}! If they keep them for ${hours} hours, they rule the land.`,
    });
  } else events.push({ at: state.time, kind: 'info', text: `${plural(state, was!)} no longer holds ${what}. The race is open again.` });
}

/** A short description of a relic's holder for the UI. */
export const relicHolder = (state: GameState, relic: RelicId): Village | undefined =>
  shrinesOf(state).find((v) => v.relic === relic);

