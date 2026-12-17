import { ACHIEVEMENT_IDS, ACHIEVEMENTS, type AchievementId } from '../data/achievements';
import { RESOURCE_KEYS } from '../data/resources';
import { totalUnits } from './army';
import { villagesOf } from './diplomacy';
import { relicsOf } from './realm';
import type { GameEvent, GameState, StatPoint, Stats, StatTotals } from './types';
import { netProduction, population } from './village';

/** A history point every this many days. */
export const STAT_EVERY = 5;
/** History points kept (oldest dropped). */
export const MAX_HISTORY = 400;

const zeroTotals = (): StatTotals => ({
  loot: 0,
  slain: 0,
  lost: 0,
  attacksWon: 0,
  attacksLost: 0,
  defended: 0,
  captured: 0,
  lairsCleared: 0,
  scouted: 0,
  researched: 0,
});

export const newStats = (): Stats => ({ history: [], totals: zeroTotals(), achievements: {} });

/** The player's tribe right now. */
export function statPoint(state: GameState): StatPoint {
  const mine = villagesOf(state, 'player');
  let people = 0;
  let army = 0;
  let production = 0;
  for (const v of mine) {
    people += population(v);
    army += totalUnits(v.troops);
    const net = netProduction(state, v);
    production += RESOURCE_KEYS.reduce((t, k) => t + Math.max(0, net[k]), 0);
  }
  for (const m of state.movements) if (state.villages[m.homeId]?.owner === 'player') army += totalUnits(m.troops);
  return { turn: state.turn, people, army, villages: mine.length, production };
}

const sum = (r: Record<string, number>) => Object.values(r).reduce((t, x) => t + x, 0);

/** Adds what today's reports tell about the player's battles. */
function countReports(state: GameState, turn: number): void {
  const t = state.stats.totals;
  for (const r of state.reports) {
    if (r.turn !== turn) continue;
    if (r.kind === 'scout') {
      if (r.seen) t.scouted += 1;
      continue;
    }
    if (r.kind !== 'battle') continue;
    if (r.attackerOwner === 'player') {
      if (r.attackerWon) t.attacksWon += 1;
      else t.attacksLost += 1;
      t.loot += sum(r.loot);
      t.slain += sum(r.defenderLosses);
      t.lost += sum(r.attackerLosses);
      if (r.captured) t.captured += 1;
      const target = state.villages[r.defenderVillageId];
      if (target?.oasis && r.attackerWon && totalUnits(target.troops) === 0) t.lairsCleared += 1;
    } else if (r.defenderOwner === 'player') {
      if (!r.attackerWon) t.defended += 1;
      t.slain += sum(r.attackerLosses);
      t.lost += sum(r.defenderLosses);
    }
  }
}

/** Whether an achievement is earned in this state. */
function earned(state: GameState, id: AchievementId, now: StatPoint): boolean {
  const t = state.stats.totals;
  const mine = villagesOf(state, 'player');
  const maxBuilding = (b: 'hall' | 'wall') => Math.max(0, ...mine.map((v) => v.buildings[b]));
  switch (id) {
    case 'breakGround':
      return mine.some((v) => RESOURCE_KEYS.some((k) => v.fields[k] >= 5));
    case 'builder':
      return maxBuilding('hall') >= 10;
    case 'greatHall':
      return maxBuilding('hall') >= 20;
    case 'stoneWall':
      return maxBuilding('wall') >= 15;
    case 'warband':
      return now.army >= 100;
    case 'host':
      return now.army >= 1000;
    case 'firstBlood':
      return t.attacksWon >= 1;
    case 'raider':
      return t.loot >= 10_000;
    case 'plunderer':
      return t.loot >= 100_000;
    case 'slayer':
      return t.slain >= 1000;
    case 'holdTheLine':
      return t.defended >= 1;
    case 'bulwark':
      return t.defended >= 10;
    case 'eyes':
      return t.scouted >= 10;
    case 'hunter':
      return t.lairsCleared >= 5;
    case 'newBanner':
      return t.captured >= 1;
    case 'fiveBanners':
      return now.villages >= 5;
    case 'smith':
      return t.researched >= 1;
    case 'masterSmith':
      return Object.values(state.research.player?.levels ?? {}).some((l) => (l ?? 0) >= 3);
    case 'pact':
      return state.pacts.some((p) => p.a === 'player' || p.b === 'player');
    case 'relic':
      return relicsOf(state, 'player').length > 0;
    case 'hero':
      return state.warlord.level >= 10;
    case 'winter':
      return state.turn > 120 && now.villages > 0;
  }
}

/**
 * The end of a day for the chronicle: count today's battles, take a history point every few days,
 * and award new achievements. `turn` is the day that just ended. Mutates the state.
 */
export function updateChronicle(state: GameState, turn: number, events: GameEvent[]): void {
  countReports(state, turn);
  const now = statPoint(state);
  const s = state.stats;
  if (turn % STAT_EVERY === 0 || s.history.length === 0) {
    const kept = s.history.filter((p) => p.turn !== now.turn);
    s.history = [...kept, now].slice(-MAX_HISTORY);
  }
  for (const id of ACHIEVEMENT_IDS) {
    if (s.achievements[id] !== undefined || !earned(state, id, now)) continue;
    s.achievements[id] = turn;
    events.push({ turn, kind: 'achievement', text: `Achievement: ${ACHIEVEMENTS[id].name}. ${ACHIEVEMENTS[id].description}` });
  }
}
