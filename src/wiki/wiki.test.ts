import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BUILDING_IDS, BUILDINGS } from '../data/buildings';
import { CULTURE_IDS } from '../data/cultures';
import { RELIC_IDS } from '../data/relics';
import { RESOURCE_KEYS } from '../data/resources';
import { APPROACH_IDS, DOCTRINE_IDS, OPENING_IDS } from '../data/tactics';
import { TRAIT_IDS } from '../data/traits';
import { DIFFICULTY_IDS, PERSONALITY_IDS } from '../data/tribes';
import { UNIT_IDS } from '../data/units';
import { TALENT_IDS } from '../data/warlord';
import { levelCost, levelTurns } from '../engine/construction';
import { hasWikiPage, searchWiki, WIKI_PAGES, wikiPage } from './pages';
import { TOPIC_IDS, type WikiPage } from './types';

const render = (p: WikiPage, i: number) => renderToStaticMarkup(createElement(p.sections[i].body));

describe('wiki', () => {
  it('has a page for every entry in the game data', () => {
    const ids = [
      ...TOPIC_IDS.map((t) => `topic:${t}`),
      ...UNIT_IDS.map((u) => `unit:${u}`),
      ...BUILDING_IDS.map((b) => `building:${b}`),
      ...RESOURCE_KEYS.map((k) => `field:${k}`),
      ...CULTURE_IDS.map((c) => `culture:${c}`),
      ...TRAIT_IDS.map((t) => `trait:${t}`),
      ...APPROACH_IDS.map((a) => `approach:${a}`),
      ...OPENING_IDS.map((o) => `opening:${o}`),
      ...DOCTRINE_IDS.map((d) => `doctrine:${d}`),
      ...RELIC_IDS.map((r) => `relic:${r}`),
      ...TALENT_IDS.map((t) => `talent:${t}`),
      ...PERSONALITY_IDS.map((p) => `nature:${p}`),
      ...DIFFICULTY_IDS.map((d) => `difficulty:${d}`),
    ];
    for (const id of ids) expect(hasWikiPage(id), id).toBe(true);
    // No page twice.
    expect(new Set(WIKI_PAGES.map((p) => p.id)).size).toBe(WIKI_PAGES.length);
  });

  it('renders every section, and every link leads to a page', () => {
    for (const p of WIKI_PAGES) {
      expect(p.sections.length, p.id).toBeGreaterThan(0);
      p.sections.forEach((s, i) => {
        const html = render(p, i);
        expect(html.replace(/<[^>]+>/g, '').trim().length, `${p.id} › ${s.heading}`).toBeGreaterThan(20);
        for (const [, to] of html.matchAll(/data-wiki="([^"]+)"/g)) expect(hasWikiPage(to), `${p.id} links to ${to}`).toBe(true);
      });
    }
  });

  it('finds pages by name and by keyword', () => {
    expect(searchWiki('ram')[0].id).toBe('unit:ram');
    expect(searchWiki('loyalty').map((p) => p.id)).toContain('topic:conquest');
    expect(searchWiki('moat')[0].id).toBe('trait:moat');
    expect(searchWiki('farm')[0].id).toBe('field:grain');
    expect(searchWiki('magyar').map((p) => p.id)).toContain('culture:magyars');
    expect(searchWiki('zzzz')).toEqual([]);
  });

  it('shows the same level costs and times as the game', () => {
    const html = render(wikiPage('building:wall'), 1);
    const cost = levelCost({ type: 'building', id: 'wall' }, 1);
    expect(html).toContain(String(cost.clay));
    expect(levelTurns({ type: 'building', id: 'wall' }, 1, 1)).toBeGreaterThanOrEqual(1);
    expect(html).toContain(BUILDINGS.wall.name === 'Wall' ? 'Defenders +' : '');
  });

  it('falls back to the start page for an unknown id', () => {
    expect(wikiPage('topic:nope' as never).id).toBe('topic:start');
  });
});

describe('icons', () => {
  it('every icon named in the game data is drawn', async () => {
    const { ICON_PATHS } = await import('../ui/icons/paths');
    const { UNITS } = await import('../data/units');
    const { RESOURCE_INFO } = await import('../data/resources');
    const { TRAITS } = await import('../data/traits');
    const { APPROACHES, OPENINGS, DOCTRINES } = await import('../data/tactics');
    const { STATS, TALENTS } = await import('../data/warlord');
    const { RELICS } = await import('../data/relics');
    const { CULTURES } = await import('../data/cultures');
    const { PERSONALITIES } = await import('../data/tribes');
    const groups = [UNITS, RESOURCE_INFO, TRAITS, APPROACHES, OPENINGS, DOCTRINES, STATS, TALENTS, RELICS, CULTURES, PERSONALITIES] as Record<string, { icon: string }>[];
    const names = [...groups.flatMap((g) => Object.values(g).map((d) => d.icon)), ...WIKI_PAGES.map((p) => p.icon)];
    expect(names.filter((n) => !(n in ICON_PATHS))).toEqual([]);
  });
});
