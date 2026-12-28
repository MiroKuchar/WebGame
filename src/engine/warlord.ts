import {
  HEAL_PER_HOUR,
  MIN_HEALTH_TO_LEAD,
  POINTS_PER_LEVEL,
  START_POINTS,
  STAT_IDS,
  TALENT_IDS,
  TALENT_LEVELS,
  TALENTS,
  xpToNext,
  type StatId,
  type TalentId,
} from '../data/warlord';
import { CULTURES, type CultureId } from '../data/cultures';
import { UNIT_IDS, UNITS, type UnitCounts } from '../data/units';
import type { LeaderBonus } from './combat/modifiers';
import type { Rng } from './rng';
import type { GameEvent, GameState, Village, VillageId, Warlord } from './types';
import { playerVillages } from './village';
import { distance } from './world';

export type Check = { ok: true } | { ok: false; reason: string };

export function newWarlord(rng: Rng, homeId: VillageId, culture: CultureId): Warlord {
  return {
    name: rng.pick(CULTURES[culture].people),
    level: 1,
    xp: 0,
    points: START_POINTS,
    stats: { might: 0, guard: 0, cunning: 0 },
    health: 100,
    homeId,
    away: false,
    talents: [],
  };
}

// ---------- numbers ----------

/** The Hero's stats. */
export const totalStats = (w: Warlord): Record<StatId, number> => ({ ...w.stats });

export const hasTalent = (w: Warlord, t: TalentId): boolean => w.talents.includes(t);

export const healPerHour = (w: Warlord): number => HEAL_PER_HOUR * (hasTalent(w, 'ironhide') ? 2 : 1);

/** The Warlord is at home in this village (not marching). */
export const warlordAt = (state: GameState, villageId: VillageId): boolean => !state.warlord.away && state.warlord.homeId === villageId;

/** Can the Warlord lead an army out of this village now? */
export function canLead(state: GameState, villageId: VillageId): Check {
  const w = state.warlord;
  if (w.away) return { ok: false, reason: `${w.name} is away with an army` };
  if (w.homeId !== villageId) return { ok: false, reason: `${w.name} is in ${state.villages[w.homeId]?.name ?? 'another village'}` };
  if (w.health < MIN_HEALTH_TO_LEAD) return { ok: false, reason: `${w.name} is too badly hurt to lead (health ${w.health}, needs ${MIN_HEALTH_TO_LEAD})` };
  return { ok: true };
}

/** What the Hero adds to an army they lead: stats and talents. */
export function leaderBonus(w: Warlord, target: Village): LeaderBonus {
  const s = totalStats(w);
  const beasts = target.oasis && hasTalent(w, 'beastmaster') ? 0.4 : 0;
  const trick = hasTalent(w, 'trickster');
  return {
    att: 1 + s.might / 100 + beasts,
    loot: 1 + (s.cunning * 3) / 100,
    openingDef: hasTalent(w, 'ambusher') ? 0.85 : 1,
    attLoss: hasTalent(w, 'warcaller') ? 0.92 : 1,
    rangedDefOpening: trick ? 0.7 : 1,
    rangedDef: trick ? 0.9 : 1,
  };
}

/** Defense multiplier the Warlord gives the village they are in. */
export const guardBonus = (state: GameState, village: Village): number =>
  village.owner === 'player' && warlordAt(state, village.id) ? 1 + totalStats(state.warlord).guard / 100 : 1;

/** Experience for the enemies slain: a fiftieth of their average fighting value. */
export const xpForKills = (losses: UnitCounts): number =>
  Math.round(UNIT_IDS.reduce((s, id) => s + losses[id] * ((UNITS[id].attack + UNITS[id].defInf + UNITS[id].defCav + UNITS[id].defArch) / 4), 0) / 50);

/** Adds experience and handles level-ups. Returns how many levels were gained. Mutates state. */
export function gainXp(state: GameState, amount: number, events: GameEvent[]): number {
  const w = state.warlord;
  w.xp += amount;
  let gained = 0;
  while (w.xp >= xpToNext(w.level)) {
    w.xp -= xpToNext(w.level);
    w.level += 1;
    w.points += POINTS_PER_LEVEL;
    gained += 1;
    const talent = TALENT_LEVELS.includes(w.level);
    events.push({
      at: state.time,
      kind: 'info',
      text: `${w.name} reached level ${w.level}: ${POINTS_PER_LEVEL} stat points${talent ? ' and a new talent' : ''} to choose.`,
    });
  }
  return gained;
}

/** Wounds from a battle: up to 60 health for losing everything. Returns the wound. Mutates the Warlord. */
export function wound(w: Warlord, lossShare: number, rng: Rng): number {
  const raw = Math.round(lossShare * 60 + rng.int(0, 6));
  const dmg = hasTalent(w, 'ironhide') ? Math.round(raw / 2) : raw;
  w.health = Math.max(0, w.health - dmg);
  return dmg;
}

export function healWarlord(state: GameState): void {
  const w = state.warlord;
  if (!w.away) w.health = Math.min(100, w.health + healPerHour(w));
}

/** Talent picks earned and not yet made. */
export const talentsPending = (w: Warlord): number => TALENT_LEVELS.filter((l) => w.level >= l).length - w.talents.length;

// ---------- the Warlord's home ----------

/** If the Warlord's village fell while they were in it, they flee to the nearest village the player still holds. */
export function warlordFlees(state: GameState, lost: Village, events: GameEvent[]): void {
  const w = state.warlord;
  if (w.homeId !== lost.id) return;
  const refuges = playerVillages(state);
  if (refuges.length === 0) return;
  const refuge = refuges.reduce((best, v) => (distance(v, lost) < distance(best, lost) ? v : best));
  w.homeId = refuge.id;
  // Out with an army, the Hero only has a new home to return to.
  if (w.away) return;
  w.health = Math.max(0, w.health - 30);
  events.push({ at: state.time, kind: 'warning', villageId: refuge.id, text: `${w.name} escaped the fall of ${lost.name} and fled, wounded, to ${refuge.name}.` });
}

// ---------- actions ----------

export function checkSpendPoint(w: Warlord, stat: StatId): Check {
  if (!STAT_IDS.includes(stat)) return { ok: false, reason: 'Unknown stat' };
  return w.points > 0 ? { ok: true } : { ok: false, reason: 'No stat points left' };
}

export function checkLearnTalent(w: Warlord, talent: TalentId): Check {
  if (!TALENT_IDS.includes(talent)) return { ok: false, reason: 'Unknown talent' };
  if (talentsPending(w) <= 0) return { ok: false, reason: `Next talent at level ${TALENT_LEVELS.find((l) => l > w.level) ?? '—'}` };
  if (hasTalent(w, talent)) return { ok: false, reason: `${TALENTS[talent].name} is already learned` };
  return { ok: true };
}
