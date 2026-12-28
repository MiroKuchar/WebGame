import type { ReactNode } from 'react';
import type { BuildingId } from '../data/buildings';
import type { CultureId } from '../data/cultures';
import type { RelicId } from '../data/relics';
import type { ResourceKey } from '../data/resources';
import type { ApproachId, DoctrineId, OpeningId } from '../data/tactics';
import type { TraitId } from '../data/traits';
import type { Difficulty, Personality } from '../data/tribes';
import type { UnitId } from '../data/units';
import type { TalentId } from '../data/warlord';

export const TOPIC_IDS = [
  'start',
  'time',
  'seasons',
  'economy',
  'map',
  'trade',
  'saves',
  'shortcuts',
  'observer',
  'credits',
  'units',
  'combat',
  'plan',
  'scouting',
  'forecast',
  'conquest',
  'oases',
  'hero',
  'research',
  'chronicle',
  'rivals',
  'diplomacy',
  'alliances',
  'support',
  'relics',
  'victory',
  'balance',
] as const;
export type TopicId = (typeof TOPIC_IDS)[number];

/** Every page has an id like `unit:axe`. Links use these ids, so a wrong link fails to compile. */
export type WikiPageId =
  | `topic:${TopicId}`
  | `unit:${UnitId}`
  | `building:${BuildingId}`
  | `field:${ResourceKey}`
  | `culture:${CultureId}`
  | `trait:${TraitId}`
  | `approach:${ApproachId}`
  | `opening:${OpeningId}`
  | `doctrine:${DoctrineId}`
  | `relic:${RelicId}`
  | `talent:${TalentId}`
  | `nature:${Personality}`
  | `difficulty:${Difficulty}`;

export const CATEGORY_IDS = ['basics', 'village', 'army', 'battle', 'traits', 'growth', 'world', 'cultures'] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

export interface WikiSection {
  heading: string;
  /** Rendered as a component, so a section may use hooks through the components it contains. */
  body: () => ReactNode;
}

export interface WikiPage {
  id: WikiPageId;
  title: string;
  icon: string;
  category: CategoryId;
  /** One line under the title, and in search results. */
  summary: string;
  /** Extra words search should find the page by. */
  keywords: string[];
  sections: WikiSection[];
}
