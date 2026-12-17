/** "+8%" / "−20%" from a multiplier such as 1.08 or 0.8. */
export const pctChange = (mult: number): string => {
  const p = Math.round((mult - 1) * 100);
  return p >= 0 ? `+${p}%` : `−${-p}%`;
};

/** "25%" from 0.25. */
export const pct = (share: number): string => `${Math.round(share * 100)}%`;

/** Plural helper: 1 turn, 2 turns. */
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
