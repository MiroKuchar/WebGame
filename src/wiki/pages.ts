import { BATTLE_PAGES, PLAN_TOPIC, TRAIT_PAGES } from './pages/battle';
import { TOPIC_PAGES } from './pages/topics';
import { UNIT_PAGES, UNITS_TOPIC } from './pages/units';
import { VILLAGE_PAGES } from './pages/village';
import { CULTURE_PAGES, HERO_TOPIC, RELICS_TOPIC, RIVALS_TOPIC, TALENT_PAGES, VICTORY_TOPIC, WORLD_PAGES } from './pages/world';
import { CATEGORY_IDS, type CategoryId, type WikiPage, type WikiPageId } from './types';

export const WIKI_CATEGORIES: Record<CategoryId, { name: string; icon: string }> = {
  basics: { name: 'Basics', icon: 'sprout' },
  village: { name: 'Village', icon: 'village' },
  army: { name: 'Units', icon: 'attack' },
  battle: { name: 'Battle', icon: 'assault' },
  traits: { name: 'Traits', icon: 'search' },
  growth: { name: 'Growth', icon: 'chronicle' },
  world: { name: 'World', icon: 'globe' },
  cultures: { name: 'Cultures', icon: 'banner' },
};

const topic = (id: string) => TOPIC_PAGES.find((p) => p.id === `topic:${id}`)!;

/** Every page, in the order the sidebar shows them. The first page of a category is its landing page. */
export const WIKI_PAGES: WikiPage[] = [
  ...['start', 'time', 'seasons', 'economy', 'map', 'trade', 'saves', 'chronicle', 'shortcuts', 'observer', 'credits'].map(topic),
  ...VILLAGE_PAGES,
  UNITS_TOPIC,
  ...UNIT_PAGES,
  topic('support'),
  topic('research'),
  topic('combat'),
  PLAN_TOPIC,
  topic('scouting'),
  topic('forecast'),
  ...BATTLE_PAGES,
  ...TRAIT_PAGES,
  topic('conquest'),
  topic('oases'),
  HERO_TOPIC,
  ...TALENT_PAGES,
  RIVALS_TOPIC,
  topic('diplomacy'),
  topic('alliances'),
  RELICS_TOPIC,
  VICTORY_TOPIC,
  ...WORLD_PAGES,
  ...CULTURE_PAGES,
  topic('balance'),
];

const BY_ID = new Map<WikiPageId, WikiPage>(WIKI_PAGES.map((p) => [p.id, p]));

export const wikiPage = (id: WikiPageId): WikiPage => BY_ID.get(id) ?? BY_ID.get('topic:start')!;
export const hasWikiPage = (id: string): boolean => BY_ID.has(id as WikiPageId);

export const pagesIn = (c: CategoryId): WikiPage[] => WIKI_PAGES.filter((p) => p.category === c);

export const CATEGORY_ORDER = CATEGORY_IDS;

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Pages matching a search, best first: title start, title word, keyword, then summary. */
export function searchWiki(query: string, limit = 12): WikiPage[] {
  const q = norm(query.trim());
  if (!q) return [];
  const scored = WIKI_PAGES.map((p) => {
    const title = norm(p.title);
    let score = 0;
    if (title.startsWith(q)) score = 100;
    else if (title.split(/\s+/).some((w) => w.startsWith(q))) score = 80;
    else if (title.includes(q)) score = 60;
    else if (p.keywords.some((k) => norm(k).startsWith(q))) score = 40;
    else if (p.keywords.some((k) => norm(k).includes(q))) score = 30;
    else if (norm(p.summary).includes(q)) score = 15;
    // Prefer overview topics over single entries when the score ties.
    if (score > 0 && p.id.startsWith('topic:')) score += 1;
    return { p, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.p);
}
