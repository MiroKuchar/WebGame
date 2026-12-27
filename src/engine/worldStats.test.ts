import { nextHour } from './testing';
import { describe, expect, it } from 'vitest';
import { STAT_EVERY, MAX_HISTORY } from './chronicle';
import { villagesOf } from './diplomacy';
import { applyAction } from './actions';
import { newGame } from './newGame';
import { MAX_REPORTS, OBSERVER_MAX_MINOR } from './time';
import { advance } from './time';
import { reportClass, type BattleReport, type GameState } from './types';
import { knownVillage } from './villageFacts';
import { stockDays, zeroTotals } from './worldStats';

const run = (s: GameState, days: number) => {
  for (let d = 0; d < days; d++) advance(s, Math.floor(s.time + 1e-6) + 1);
  return s;
};

describe('world reports and tallies (observer)', () => {
  const s = run(newGame(8, 'hard', 'norse', { observer: true }), 150);
  const battles = s.reports.filter((r): r is BattleReport => r.kind === 'battle');

  it('reports battles between clans and camps, already read', () => {
    expect(battles.length).toBeGreaterThan(10);
    expect(battles.every((r) => r.read)).toBe(true);
    expect(battles.some((r) => r.attackerOwner !== 'barbarian' && r.defenderOwner === 'barbarian')).toBe(true);
  });

  it('keeps tallies that agree with the reports', () => {
    const t = { won: 0, lost: 0, loot: 0 };
    // Early on, while no report has been dropped yet, so the counts must match the reports exactly.
    const s = run(newGame(8, 'hard', 'norse', { observer: true }), 60);
    const battles = s.reports.filter((r): r is BattleReport => r.kind === 'battle');
    expect(battles.length).toBeGreaterThan(10);
    expect(battles.filter((r) => reportClass(r) === 'farming').length).toBeLessThan(OBSERVER_MAX_MINOR);
    for (const o of Object.values(s.clanTotals ?? {})) {
      t.won += o!.attacksWon;
      t.lost += o!.defensesLost;
      t.loot += o!.lootTaken;
    }
    // Every attack won is a defense lost on the other side.
    expect(t.won).toBe(t.lost);
    expect(t.won).toBe(battles.filter((r) => r.attackerWon).length);
    expect(t.loot).toBe(battles.reduce((n, r) => n + r.loot.timber + r.loot.clay + r.loot.ore + r.loot.grain, 0));
  });

  it('records history every few days for each living clan and the land', () => {
    const hist = s.clanHistory!.t0!;
    expect(hist.length).toBe(Math.floor(150 / STAT_EVERY));
    expect(hist.every((p, i) => p.at === (i + 1) * STAT_EVERY)).toBe(true);
    expect(s.worldHistory!.length).toBe(hist.length);
    const last = s.worldHistory![s.worldHistory!.length - 1];
    const clans = s.tribeOrder.filter((id) => s.tribes[id].fallen === undefined).map((id) => s.clanHistory![id]!.at(-1)!);
    expect(last.people).toBe(clans.reduce((n, p) => n + p.people, 0));
    expect(s.worldHistory!.reduce((n, p) => n + p.battles, 0)).toBeGreaterThan(0);
    expect(MAX_HISTORY).toBeGreaterThan(50);
  });

  it('measures stock in days of output', () => {
    const d = stockDays({ timber: 100, clay: 0, ore: 50, grain: -10 }, { timber: 500, clay: 40, ore: 50, grain: 300 });
    expect(d).toEqual({ timber: 5, clay: 0, ore: 1, grain: 0 });
    expect(zeroTotals().attacksWon).toBe(0);
  });
});

describe('ordinary games keep their own reports only', () => {
  it('has no world stats and no reports of battles between others', () => {
    const s = run(newGame(8, 'hard', 'norse'), 120);
    expect(s.clanTotals).toBeUndefined();
    expect(s.clanHistory).toBeUndefined();
    expect(s.worldHistory).toBeUndefined();
    expect(s.reports.every((r) => r.kind === 'scout' || r.attackerOwner === 'player' || r.defenderOwner === 'player')).toBe(true);
    expect(s.reports.length).toBeLessThanOrEqual(MAX_REPORTS);
  });
});

describe('what a viewer knows about a village', () => {
  const s = newGame(4, 'normal', 'celts');
  const mine = villagesOf(s, 'player')[0];
  const theirs = villagesOf(s, s.tribeOrder[0])[0];

  it('shows your own village exactly', () => {
    const f = knownVillage(s, mine.id, 'player')!;
    expect(f.exact).toBe(true);
    expect(f.fields).toEqual({ known: true, value: mine.fields });
    expect(f.production.known).toBe(true);
    expect(f.troops.known && f.troops.value.min).toEqual(mine.troops);
  });

  it('hides a rival village nobody has scouted', () => {
    const f = knownVillage(s, theirs.id, 'player')!;
    expect(f.exact).toBe(false);
    expect(f.population).toBeGreaterThan(0);
    for (const k of ['fields', 'buildings', 'stores', 'troops', 'production', 'research', 'loyalty', 'wall'] as const) expect(f[k].known).toBe(false);
    expect(f.outgoing).toEqual([]);
  });

  it('shows what scouts saw, with the day', () => {
    const t = structuredClone(s);
    t.intel[theirs.id] = {
      troops: { at: 3, min: theirs.troops, max: theirs.troops },
      wall: { at: 3, level: 2 },
      buildings: { at: 3, levels: { hall: 4 } },
      traits: [],
      traitsComplete: false,
    };
    const f = knownVillage(t, theirs.id, 'player')!;
    expect(f.wall).toEqual({ known: true, value: 2, asOf: 3 });
    expect(f.buildings).toEqual({ known: true, value: { hall: 4 }, asOf: 3 });
    expect(f.stores.known).toBe(false);
  });

  it('shows an observer everything', () => {
    const f = knownVillage(s, theirs.id, 'all')!;
    expect(f.exact).toBe(true);
    expect(f.stores).toEqual({ known: true, value: theirs.resources });
    expect(f.production.known).toBe(true);
  });
});

describe('shared reports between states', () => {
  it('never changes the previous state when a report is read or a day passes', () => {
    const s = run(newGame(8, 'hard', 'norse', { observer: true }), 40);
    const before = JSON.stringify(s);
    const a = applyAction(s, nextHour(s));
    const b = applyAction(s, { type: 'markAllReportsRead' });
    expect(a.ok && b.ok).toBe(true);
    expect(JSON.stringify(s)).toBe(before);
    if (a.ok) expect(a.state.reports.length).toBeGreaterThanOrEqual(s.reports.length);
  });
});
