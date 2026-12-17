/**
 * World speed, chosen when a world begins and fixed from then on, like a server's speed.
 *
 * The engine counts time in game hours. The world clock runs `world` times faster than real time:
 * at 1× a game hour is a real hour, at 25× it is 2 minutes 24 seconds. Building, training,
 * resources and marching can each run faster or slower than the world clock (Custom); the engine
 * only sees how much faster than the world clock they are.
 */
export type SpeedPreset = 'classic' | 'fast' | 'quick' | 'blitz' | 'custom';

export interface WorldSpeed {
  preset: SpeedPreset;
  /** How much faster than real time the world clock runs (calendar, rivals, recovery, seasons). */
  world: number;
  build: number;
  train: number;
  produce: number;
  march: number;
}

export type SpeedCategory = 'build' | 'train' | 'produce' | 'march';
export const SPEED_CATEGORIES: SpeedCategory[] = ['build', 'train', 'produce', 'march'];
export const SPEED_CATEGORY_NAMES: Record<SpeedCategory, string> = {
  build: 'Building',
  train: 'Training',
  produce: 'Resources',
  march: 'Marching',
};

const preset = (id: SpeedPreset, x: number): WorldSpeed => ({ preset: id, world: x, build: x, train: x, produce: x, march: x });

export const SPEED_PRESETS: { id: Exclude<SpeedPreset, 'custom'>; name: string; speed: WorldSpeed; note: string }[] = [
  { id: 'classic', name: '1× Classic', speed: preset('classic', 1), note: 'Hours and days, as on a classic server. Come back now and then.' },
  { id: 'fast', name: '5×', speed: preset('fast', 5), note: 'A long evening sees a village grow.' },
  { id: 'quick', name: '25×', speed: preset('quick', 25), note: 'The default: a game hour passes in under 2½ minutes.' },
  { id: 'blitz', name: '100× Blitz', speed: preset('blitz', 100), note: 'Everything at once. A game hour lasts 36 seconds.' },
];

export const DEFAULT_SPEED: WorldSpeed = SPEED_PRESETS[2].speed;
/** Custom sliders go from 1× to this. */
export const MAX_CUSTOM_SPEED = 500;

/** How much faster than the world clock a category runs (1 for every preset). */
export const factorOf = (s: WorldSpeed, c: SpeedCategory): number => s[c] / s.world;

/** Real milliseconds a span of game hours takes on this world's clock. */
export const realMs = (hours: number, s: WorldSpeed): number => (hours * 3_600_000) / s.world;

/** Short label: "25×", or "Custom" with the world speed. */
export const speedLabel = (s: WorldSpeed): string => (s.preset === 'custom' ? `Custom ${s.world}×` : `${s.world}×`);

export const isWorldSpeed = (x: unknown): x is WorldSpeed =>
  !!x && typeof x === 'object' && ['world', ...SPEED_CATEGORIES].every((k) => {
    const n = (x as Record<string, unknown>)[k];
    return typeof n === 'number' && n >= 1 && n <= MAX_CUSTOM_SPEED;
  });
