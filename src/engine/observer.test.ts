import { describe, expect, it } from 'vitest';
import { DIFFICULTIES } from '../data/tribes';
import { villagesOf } from './world';
import { newGame } from './newGame';
import { advance } from './drills';
import { type NewsItem, newsStories, newsText, storyPlaces, worldNews } from './news';
import { levelForPeople, levelName } from '../data/villageLevels';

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
    after.relicRace = { side: b, since: 1 };
    const news = worldNews(before, after);
    expect(news.map((n) => n.kind).sort()).toEqual(['capture', 'pact', 'race']);
    expect(newsText(after, news.find((n) => n.kind === 'capture')!.parts)).toContain(camp.name);
    // A pact has no single place: it points at every village of both clans.
    const spots = storyPlaces(after, [news.find((n) => n.kind === 'pact')!]).villages;
    expect(spots).toHaveLength(villagesOf(after, a).length + villagesOf(after, b).length);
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

  it('tells the same thing from many clans as one story, and names them all', () => {
    const before = newGame(9, 'normal', 'norse', { observer: true });
    const after = structuredClone(before);
    after.time = 5;
    for (const id of after.tribeOrder.slice(0, 4)) after.tribes[id].ai = { ...after.tribes[id].ai!, phase: 'farming' };
    const items = worldNews(before, after);
    expect(items).toHaveLength(4);
    const [story, ...rest] = newsStories(items);
    expect(rest).toEqual([]);
    expect(newsText(after, story.parts)).toMatch(/^4 clans send out/);
    expect(new Set(story.items.map((n) => n.owners[0])).size).toBe(4);
    expect(storyPlaces(after, story.items).villages).toHaveLength(4);
    // Days later it is a new story, and a single item keeps its own line.
    const later: NewsItem = { ...items[0], id: 'later', at: 60 };
    const stories = newsStories([...items, later]);
    expect(stories.map((x) => x.items.length)).toEqual([1, 4]);
    expect(stories[0].parts).toEqual(items[0].parts);
  });

  it('reports how strikes on clans ended, with the road and the report', () => {
    const s = newGame(7, 'normal', 'norse', { observer: true });
    const news: NewsItem[] = [];
    for (let h = 0; h < 300; h += 2) {
      const prev = structuredClone(s);
      advance(s, h + 2);
      news.push(...worldNews(prev, s));
    }
    expect(new Set(news.map((n) => n.id)).size).toBe(news.length);
    const battles = news.filter((n) => n.kind === 'battle');
    expect(battles.length).toBeGreaterThan(0);
    for (const b of battles) {
      expect(b.reportId).toBeDefined();
      expect(storyPlaces(s, [b]).roads).toEqual([[b.fromId, b.villageId]]);
    }
    expect(news.some((n) => n.kind === 'grow')).toBe(true);
    // Stories come newest first and lose no item.
    const stories = newsStories(news);
    expect(stories.reduce((n, x) => n + x.items.length, 0)).toBe(news.length);
    for (let i = 1; i < stories.length; i++) expect(stories[i - 1].at).toBeGreaterThanOrEqual(stories[i].at);
  });
});

describe('village levels', () => {
  it('grow with the people', () => {
    expect([0, 39, 40, 89, 90, 149, 150, 209, 210, 279, 280, 900].map(levelForPeople)).toEqual([1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]);
    expect(levelName(1)).toBe('Hamlet');
    expect(levelName(6)).toBe('City');
  });
});
