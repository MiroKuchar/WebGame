import { create } from 'zustand';
import type { WikiPageId } from './types';

/** The wiki overlay: UI state only, never saved. */
interface WikiStore {
  open: boolean;
  page: WikiPageId;
  section: number;
  back: WikiPageId[];
  forward: WikiPageId[];
  /** Opens the wiki, at a page if given (else where it was left). */
  openWiki(page?: WikiPageId, section?: number): void;
  /** Follows a link inside the wiki. */
  go(page: WikiPageId, section?: number): void;
  goBack(): void;
  goForward(): void;
  setSection(section: number): void;
  close(): void;
}

const HISTORY = 30;

export const useWiki = create<WikiStore>((set, get) => ({
  open: false,
  page: 'topic:start',
  section: 0,
  back: [],
  forward: [],
  openWiki: (page, section = 0) => {
    const s = get();
    if (!page) return set({ open: true });
    if (s.open && page === s.page) return set({ section });
    set({ open: true, page, section, back: s.open || s.page !== page ? [...s.back, s.page].slice(-HISTORY) : s.back, forward: [] });
  },
  go: (page, section = 0) => {
    const s = get();
    if (page === s.page) return set({ section });
    set({ page, section, back: [...s.back, s.page].slice(-HISTORY), forward: [] });
  },
  goBack: () => {
    const s = get();
    const prev = s.back[s.back.length - 1];
    if (!prev) return;
    set({ page: prev, section: 0, back: s.back.slice(0, -1), forward: [s.page, ...s.forward] });
  },
  goForward: () => {
    const s = get();
    const next = s.forward[0];
    if (!next) return;
    set({ page: next, section: 0, back: [...s.back, s.page], forward: s.forward.slice(1) });
  },
  setSection: (section) => set({ section }),
  close: () => set({ open: false }),
}));

// Dev only: expose the wiki store for browser tests (window.__emberwild_wiki.getState()).
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __emberwild_wiki: typeof useWiki }).__emberwild_wiki = useWiki;
