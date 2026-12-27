/** How big a village looks and is called, by the people who live in it. Level 1 is the first entry. */
export const VILLAGE_LEVELS: readonly { name: string; people: number }[] = [
  { name: 'Hamlet', people: 0 },
  { name: 'Village', people: 40 },
  { name: 'Large village', people: 90 },
  { name: 'Town', people: 150 },
  { name: 'Large town', people: 210 },
  { name: 'City', people: 280 },
];
export const TOP_VILLAGE_LEVEL = VILLAGE_LEVELS.length;

/** The level (1–6) of a village with this many people. */
export function levelForPeople(people: number): number {
  let level = 1;
  for (let i = 1; i < VILLAGE_LEVELS.length; i++) if (people >= VILLAGE_LEVELS[i].people) level = i + 1;
  return level;
}

export const levelName = (level: number): string => VILLAGE_LEVELS[Math.min(TOP_VILLAGE_LEVEL, Math.max(1, level)) - 1].name;
