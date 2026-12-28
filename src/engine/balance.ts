/**
 * Culture balance backtest: used by `npm run balance` (full run) and by a quick Vitest check.
 *
 * 1. Combat matrix: standard armies of equal cost fight with each culture's bonuses. A culture's edge is
 *    measured as the army size it is worth ("+6%" = it fights like 6% more troops), found by searching for
 *    the defender size that makes the battle even. Win chances near an even fight swing far for small edges,
 *    so the army-size value is the steadier measure; win chances are reported too.
 * 2. Tournament: whole games played by the rival AI only. Each seed rotates the cultures and natures over
 *    the tribes, so no culture is tied to a start or a nature. The player's own village sits out the game
 *    under a pact with everyone.
 */
import { membersOf } from './alliance';
import { planEffects, predictBattle } from './battle';
import { relicsOf, villagesOf } from './world';
import { newGame } from './newGame';
import { cultureMods } from './realm';
import { createRng } from './rng';
import { edited } from './core';
import { advance, simulateBattle, withRealm } from './drills';
import type { GameState, Owner } from './types';
import { population } from './village';
import { CULTURE_IDS, type CultureId } from '../data/cultures';
import { RELIC_HOLD_HOURS } from '../data/relics';
import { RESOURCE_KEYS, zeroResources } from '../data/resources';
import type { BattlePlan } from '../data/tactics';
import { PERSONALITY_IDS } from '../data/tribes';
import { emptyUnits, UNIT_IDS, UNITS, type UnitCounts } from '../data/units';

export type Side = CultureId | 'neutral';
export const SIDES: Side[] = ['neutral', ...CULTURE_IDS];
const def = (s: Side) => (s === 'neutral' ? null : s);

const cost = (u: UnitCounts) => UNIT_IDS.reduce((s, id) => s + u[id] * RESOURCE_KEYS.reduce((t, k) => t + UNITS[id].cost[k], 0), 0);
const scale = (u: UnitCounts, f: number): UnitCounts => {
  const out = emptyUnits();
  for (const id of UNIT_IDS) out[id] = Math.max(u[id] > 0 ? 1 : 0, Math.round(u[id] * f));
  return out;
};

/** The standard attack: axes, light cavalry, a few rams. */
export const OFFENCE: UnitCounts = { ...emptyUnits(), axe: 750, lightCav: 225, ram: 40 };
/** The standard defense: spears, swords and archers. */
export const DEFENCE: UnitCounts = { ...emptyUnits(), spear: 450, sword: 350, archer: 250 };

/**
 * Armies that play to a culture's strength, to measure what its speciality is worth to someone who uses it.
 * Each costs about the same as the standard army on its side.
 */
export const SPECIALIST: Partial<Record<CultureId, { side: 'attack' | 'defense'; army: UnitCounts }>> = {
  norse: { side: 'attack', army: OFFENCE },
  magyars: { side: 'attack', army: { ...emptyUnits(), axe: 250, lightCav: 360, mountedArcher: 60, ram: 40 } },
  slavs: { side: 'defense', army: DEFENCE },
  celts: { side: 'defense', army: { ...emptyUnits(), spear: 350, sword: 200, archer: 500 } },
};
export const TEST_WALL = 5;
const PLAN: BattlePlan = { approach: 'frontal', opening: 'advance', retreatAt: 1 };

interface Armies {
  offence: UnitCounts;
  defence: UnitCounts;
}
const STANDARD: Armies = { offence: OFFENCE, defence: DEFENCE };

/** Chance that `att` (with the offence) beats `dfn` (with the defense, times `size`). */
export function attackWinChance(att: Side, dfn: Side, size: number, samples: number, seed = 1, armies: Armies = STANDARD): { win: number; exchange: number } {
  const p = predictBattle(
    {
      mission: 'assault',
      attacker: armies.offence,
      plan: PLAN,
      defenders: { belief: { fixed: { troops: scale(armies.defence, size), wall: TEST_WALL, resources: zeroResources() } } },
      traits: [],
      realm: cultureMods(def(att), def(dfn)),
    },
    samples,
    seed,
  );
  return { win: p.winChance, exchange: exchangeRatio(att, dfn, size, Math.min(samples, 400), seed, armies) };
}

/** Resources the attacker lost per resource of defenders killed. */
function exchangeRatio(att: Side, dfn: Side, size: number, samples: number, seed: number, armies: Armies): number {
  const rng = createRng(seed + 99);
  const effects = withRealm(planEffects(PLAN, []), cultureMods(def(att), def(dfn)));
  const defenders = scale(armies.defence, size);
  let lost = 0;
  let killed = 0;
  for (let i = 0; i < samples; i++) {
    const o = simulateBattle({ mission: 'assault', attacker: armies.offence, defender: defenders, wallLevel: TEST_WALL, effects, retreatAt: 1 }, rng);
    lost += cost(o.attackerLosses);
    killed += cost(o.defenderLosses);
  }
  return killed > 0 ? lost / killed : Infinity;
}

/** Defender size (times the standard defense) at which the attacker wins half the time. */
export function evenSize(att: Side, dfn: Side, samples: number, armies: Armies = STANDARD): number {
  let lo = 0.2;
  let hi = 5;
  for (let i = 0; i < 18; i++) {
    const mid = Math.sqrt(lo * hi);
    if (attackWinChance(att, dfn, mid, samples, 7 + i, armies).win > 0.5) lo = mid;
    else hi = mid;
  }
  return Math.sqrt(lo * hi);
}

export interface CultureCombat {
  side: Side;
  /** Worth this much more army when attacking a neutral defender (0.06 = +6%). */
  attackEdge: number;
  /** Worth this much more army when defending against a neutral attacker. */
  defenseEdge: number;
  /** Win chance attacking a neutral defender at the neutral even point. */
  attackWin: number;
  /** Win chance of a neutral attacker against this culture at the neutral even point. */
  defendLoss: number;
  /** Attacker resources lost per defender resource killed, attacking at the even point. */
  exchange: number;
  /** What the culture's speciality is worth with an army that plays to it. */
  specialty?: { side: 'attack' | 'defense'; edge: number };
}

export function combatTable(samples = 2000): { even: number; rows: CultureCombat[]; matrix: Record<Side, Record<Side, number>> } {
  const even = evenSize('neutral', 'neutral', samples);
  const rows = SIDES.map((side) => {
    const attackEdge = evenSize(side, 'neutral', samples) / even - 1;
    const defenseEdge = even / evenSize('neutral', side, samples) - 1;
    const a = attackWinChance(side, 'neutral', even, samples);
    const d = attackWinChance('neutral', side, even, samples);
    const spec = side === 'neutral' ? undefined : SPECIALIST[side];
    let specialty: CultureCombat['specialty'];
    if (spec) {
      const armies = spec.side === 'attack' ? { offence: spec.army, defence: DEFENCE } : { offence: OFFENCE, defence: spec.army };
      const base = evenSize('neutral', 'neutral', samples, armies);
      const edge = spec.side === 'attack' ? evenSize(side, 'neutral', samples, armies) / base - 1 : base / evenSize('neutral', side, samples, armies) - 1;
      specialty = { side: spec.side, edge };
    }
    return { side, attackEdge, defenseEdge, attackWin: a.win, defendLoss: d.win, exchange: a.exchange, specialty };
  });
  const matrix = Object.fromEntries(
    SIDES.map((a) => [a, Object.fromEntries(SIDES.map((d) => [d, attackWinChance(a, d, even, samples).win]))]),
  ) as Record<Side, Record<Side, number>>;
  return { even, rows, matrix };
}

// ---------------------------------------------------------------- tournament

export interface TribeResult {
  culture: CultureId;
  pop: Record<number, number>;
  villages: number;
  relics: number;
  fallen: boolean;
  won: boolean;
}

export const CHECKPOINTS = [100, 200, 300];

/** One AI-only game. Seed `s` decides which cultures and natures the tribes get. */
export function playAiGame(s: number, turns = 300, difficulty: 'normal' | 'hard' = 'normal'): TribeResult[] {
  const g: GameState = newGame(1000 + s, difficulty, 'norse');
  // Rotate cultures and natures over the tribe slots, so that over 5 (and 15) seeds each pairing comes up evenly.
  g.tribeOrder.forEach((id, k) => {
    const t = g.tribes[id];
    t.culture = CULTURE_IDS[(s + k) % CULTURE_IDS.length];
    t.personality = PERSONALITY_IDS[(k + Math.floor(s / CULTURE_IDS.length)) % PERSONALITY_IDS.length];
  });
  // The player sits the game out: a pact with every tribe for good, and no moves.
  g.pacts = g.tribeOrder.map((id) => ({ a: 'player' as Owner, b: id, until: 1e9 }));
  g.playOn = true;
  edited(g);

  const results: Record<string, TribeResult> = Object.fromEntries(
    g.tribeOrder.map((id) => [id, { culture: g.tribes[id].culture, pop: {}, villages: 0, relics: 0, fallen: false, won: false }]),
  );
  let winner: Owner | null = null;
  for (let turn = 1; turn <= turns; turn++) {
    advance(g, turn);
    const ending = g.pacts.filter((p) => (p.a === 'player' || p.b === 'player') && p.until < 1e9);
    for (const p of ending) p.until = 1e9;
    if (ending.length) edited(g);
    if (!winner && g.relicRace && g.time - g.relicRace.since >= RELIC_HOLD_HOURS && g.relicRace.side !== 'player') winner = membersOf(g, g.relicRace.side)[0];
    if (CHECKPOINTS.includes(turn)) {
      for (const id of g.tribeOrder) results[id].pop[turn] = villagesOf(g, id).reduce((sum, v) => sum + population(v), 0);
    }
  }
  for (const id of g.tribeOrder) {
    const r = results[id];
    r.villages = villagesOf(g, id).length;
    r.relics = relicsOf(g, id).length;
    r.fallen = g.tribes[id].fallen !== undefined;
    r.won = winner === id;
  }
  return Object.values(results);
}

export interface CultureSummary {
  culture: CultureId;
  games: number;
  pop: Record<number, number>;
  villages: number;
  relics: number;
  fallen: number;
  wins: number;
}

export function tournament(seeds: number, turns = 300, onGame?: (s: number) => void): { summary: CultureSummary[]; games: number; wins: number } {
  const games: TribeResult[][] = [];
  for (let s = 0; s < seeds; s++) {
    games.push(playAiGame(s, turns));
    onGame?.(s);
  }
  return summarize(games, turns);
}

/** Adds up finished games by culture. */
export function summarize(games: TribeResult[][], turns: number): { summary: CultureSummary[]; games: number; wins: number } {
  const all = games.flat();
  const wins = games.filter((g) => g.some((t) => t.won)).length;
  const summary = CULTURE_IDS.map((c) => {
    const mine = all.filter((r) => r.culture === c);
    const avg = (f: (r: TribeResult) => number) => mine.reduce((s, r) => s + f(r), 0) / Math.max(1, mine.length);
    return {
      culture: c,
      games: mine.length,
      pop: Object.fromEntries(CHECKPOINTS.filter((t) => t <= turns).map((t) => [t, avg((r) => r.pop[t] ?? 0)])),
      villages: avg((r) => r.villages),
      relics: avg((r) => r.relics),
      fallen: mine.filter((r) => r.fallen).length,
      wins: mine.filter((r) => r.won).length,
    };
  });
  return { summary, games: games.length, wins };
}

/** Best over worst average population at a checkpoint. */
export const popSpread = (summary: CultureSummary[], turn: number): number => {
  const pops = summary.map((s) => s.pop[turn] ?? 0);
  return Math.max(...pops) / Math.max(1, Math.min(...pops));
};
