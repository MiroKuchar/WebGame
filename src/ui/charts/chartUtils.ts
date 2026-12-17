import { useLayoutEffect, useRef, useState } from 'react';

export interface Series {
  id: string;
  label: string;
  /** Colour of the line (several series). One series uses the theme's line colour. */
  color?: string;
  /** `at` is a game hour. */
  points: { at: number; value: number }[];
}

export const fmt = (n: number) => Math.round(n).toLocaleString('en');

/** A round number at or above n, for the top of an axis. */
export function niceMax(n: number): number {
  if (n <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 300, h: 150 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.max(120, el.clientWidth), h: Math.max(80, el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

