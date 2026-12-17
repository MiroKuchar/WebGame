import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../data/tribes';
import { villagesOf } from './diplomacy';
import { newGame } from './newGame';
import { advance } from './time';
import { worldNews } from './news';

describe('observer mode', () => {
  it('gives the middle of the land to one more clan and leaves the player out', () => {
    const s = newGame(21, 'normal', 'slavs', { observer: true });
    expect(s.observer).toBe(true);
    expect(s.ironman).toBe(false);
    expect(villagesOf(s, 'player')).toHaveLength(0);
    expect(s.tribeOrder).toHaveLength(DIFFICULTIES.normal.rivals + 1);
    expect(s.tribes.t0.culture).toBe('slavs');
    expect(s.villages.v1.owner).toBe('t0');
    expect(new Set(s.tribeOrder.map((id) => s.tribes[id].name)).size).toBe(s.tribeOrder.length);
  });

  it('runs without a player: no defeat, no chronicle, the clans play on', () => {
    const s = newGame(5, 'hard', 'norse', { observer: true });
    for (let d = 0; d < 90; d++) advance(s, Math.floor(s.time + 1e-6) + 1);
    expect(s.time).toBe(90);
    expect(s.outcome).toBeUndefined();
    expect(s.stats.history).toHaveLength(0);
    // The clans have grown and fought.
    expect(villagesOf(s, 't0').length).toBeGreaterThan(0);
    const people = s.tribeOrder.reduce((n, id) => n + villagesOf(s, id).length, 0);
    expect(people).toBeGreaterThanOrEqual(s.tribeOrder.length);
  });

  it('leaves ordinary games exactly as they were', () => {
    const a = newGame(33, 'normal', 'norse');
    const b = newGame(33, 'normal', 'norse', {});
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.observer).toBeUndefined();
  });
});

describe('world news', () => {
  it('reports captures, pacts, fallen clans and the relic race from the change over a day', () => {
    const before = newGame(9, 'normal', 'norse', { observer: true });
    const after = structuredClone(before);
    const [a, b] = after.tribeOrder;
    const camp = after.villageOrder.map((id) => after.villages[id]).find((v) => v.owner === 'barbarian' && !v.oasis && !v.relic)!;
    after.villages[camp.id].owner = a;
    after.pacts.push({ a, b, until: 40 });
    after.relicRace = { owner: b, since: 1 };
    const news = worldNews(before, after);
    expect(news.map((n) => n.kind).sort()).toEqual(['capture', 'pact', 'race']);
    expect(news.find((n) => n.kind === 'capture')!.text).toContain(camp.name);
    expect(news.find((n) => n.kind === 'pact')!.owners).toEqual([a, b]);
  });

  it('a quiet day is no news, and real days bring some', () => {
    const s = newGame(5, 'hard', 'norse', { observer: true });
    expect(worldNews(s, structuredClone(s))).toEqual([]);
    let count = 0;
    for (let d = 0; d < 120; d++) {
      const prev = structuredClone(s);
      advance(s, Math.floor(s.time + 1e-6) + 1);
      count += worldNews(prev, s).length;
    }
    expect(count).toBeGreaterThan(0);
  });
});
