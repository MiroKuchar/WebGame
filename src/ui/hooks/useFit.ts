import { useLayoutEffect, useRef, useState } from 'react';

/** The root font size as a multiple of 16px: the interface grows with the window (see :root in index.css). */
export const remScale = (): number => (typeof document === 'undefined' ? 1 : parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1);

/**
 * How many rows of a given height fit in an element. Lists use it to show one page that fits the screen,
 * with page buttons, instead of growing and making the window scroll. `rowHeight` is in pixels at the
 * base font size (16px); it grows with the interface.
 */
export function useFit<T extends HTMLElement>(rowHeight: number, min = 1) {
  const ref = useRef<T>(null);
  const [rows, setRows] = useState(min);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      // A real row, when there is one, beats the estimate: never count on rows smaller than they are.
      let h = rowHeight * remScale();
      const first = el.firstElementChild as HTMLElement | null;
      if (first && (first.tagName === 'LI' || first.tagName === 'TR') && first.offsetHeight > 0) {
        const cs = getComputedStyle(first);
        h = Math.max(h, first.offsetHeight + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom));
      }
      setRows(Math.max(min, Math.floor(el.clientHeight / h)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rowHeight, min]);
  return [ref, rows] as const;
}

/** One page of a list, and the controls' state. */
export function usePaged<T>(items: T[], pageSize: number) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const p = Math.min(page, pages - 1);
  return {
    items: items.slice(p * pageSize, (p + 1) * pageSize),
    page: p,
    pages,
    prev: () => setPage(Math.max(0, p - 1)),
    next: () => setPage(Math.min(pages - 1, p + 1)),
    reset: () => setPage(0),
  };
}
