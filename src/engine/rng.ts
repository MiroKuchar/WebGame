/**
 * Seeded PRNG (mulberry32). The state is a single uint32 that is stored in
 * GameState, so a game is fully reproducible from its seed and its actions.
 */
export interface Rng {
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [min, max] (inclusive). */
  int(min: number, max: number): number;
  /** Random element of a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Current internal state, to store back into GameState. */
  readonly state: number;
}

export function createRng(state: number): Rng {
  let s = state >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (items) => items[Math.floor(next() * items.length)],
    get state() {
      return s;
    },
  };
}

/** Derive an independent stream, e.g. for Monte Carlo runs that must not disturb the game RNG. */
export function forkSeed(state: number, salt: number): number {
  return createRng((state ^ Math.imul(salt + 1, 0x9e3779b1)) >>> 0).int(0, 0xffffffff);
}
