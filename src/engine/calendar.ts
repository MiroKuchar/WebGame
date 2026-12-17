/** The game calendar: time is counted in game hours from the first morning; a day has 24 of them. */
export const HOURS_PER_DAY = 24;

/** Day 1 is the first day. */
export const dayOf = (at: number): number => Math.floor(Math.max(0, at) / HOURS_PER_DAY) + 1;

/** "14:20": the time of day at a game hour. */
export function clockOf(at: number): string {
  const minutes = Math.floor((((Math.max(0, at) % HOURS_PER_DAY) + HOURS_PER_DAY) % HOURS_PER_DAY) * 60 + 1e-6);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/** "day 3, 14:20". */
export const whenText = (at: number): string => `day ${dayOf(at)}, ${clockOf(at)}`;

/** A span of game hours in words: "45 min", "3 h", "2 days 4 h". */
export function hoursText(hours: number): string {
  if (!Number.isFinite(hours)) return '–';
  const m = Math.round(hours * 60);
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.round(hours);
  if (h < 48) return m % 60 && h < 10 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} days ${h % 24} h` : `${d} days`;
}
