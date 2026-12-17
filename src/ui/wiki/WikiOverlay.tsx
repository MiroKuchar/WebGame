import { useEffect, useRef, useState } from 'react';
import { CATEGORY_ORDER, pagesIn, searchWiki, WIKI_CATEGORIES, wikiPage } from '../../wiki/pages';
import { useWiki } from '../../wiki/store';
import type { CategoryId, WikiPage } from '../../wiki/types';
import { Pager } from '../components/Pager';
import { useFit } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { Medallion } from '../kit/Kit';
import { useHoldClock } from '../hooks/useClockTicker';

/** The pages of the open category, paged to fit the sidebar. Opens at the page holding the current entry. */
function CategoryPages({ category, current }: { category: CategoryId; current: WikiPage }) {
  const go = useWiki((s) => s.go);
  const pages = pagesIn(category);
  const [ref, fit] = useFit<HTMLUListElement>(27, 3);
  const [chosen, setChosen] = useState<number | null>(null);
  const count = Math.max(1, Math.ceil(pages.length / fit));
  const index = pages.findIndex((p) => p.id === current.id);
  const page = Math.min(chosen ?? Math.max(0, Math.floor(index / fit)), count - 1);
  const items = pages.slice(page * fit, (page + 1) * fit);
  return (
    <>
      <ul ref={ref} className="wiki-pages">
        {items.map((p) => (
          <li key={p.id}>
            <button className={p.id === current.id ? 'wiki-nav-item active' : 'wiki-nav-item'} onClick={() => go(p.id)} title={p.summary}>
              <span className="wiki-nav-icon"><Icon name={p.icon} /></span> {p.title}
            </button>
          </li>
        ))}
      </ul>
      <Pager page={page} pages={count} prev={() => setChosen(Math.max(0, page - 1))} next={() => setChosen(Math.min(count - 1, page + 1))} />
    </>
  );
}

function Sidebar({ current }: { current: WikiPage }) {
  const go = useWiki((s) => s.go);
  return (
    <nav className="wiki-side on-wood">
      <div className="wiki-cats">
        {CATEGORY_ORDER.map((c) => (
          <button key={c} className={c === current.category ? 'wiki-cat active' : 'wiki-cat'} onClick={() => go(pagesIn(c)[0].id)}>
            <Icon name={WIKI_CATEGORIES[c].icon} /> {WIKI_CATEGORIES[c].name}
            <span className="muted small"> {pagesIn(c).length}</span>
          </button>
        ))}
      </div>
      <h3>{WIKI_CATEGORIES[current.category].name}</h3>
      <CategoryPages key={current.id} category={current.category} current={current} />
    </nav>
  );
}

function Search() {
  const go = useWiki((s) => s.go);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const results = searchWiki(q, 10);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement !== input.current) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const pick = (p: WikiPage | undefined) => {
    if (!p) return;
    go(p.id);
    setQ('');
    input.current?.blur();
  };
  return (
    <div className="wiki-search">
      <input
        ref={input}
        type="search"
        placeholder="Search the wiki…  ( / )"
        value={q}
        aria-label="Search the wiki"
        onChange={(e) => {
          setQ(e.target.value);
          setSel(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSel((s) => Math.min(results.length - 1, s + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSel((s) => Math.max(0, s - 1));
          } else if (e.key === 'Enter') {
            pick(results[sel]);
          } else if (e.key === 'Escape' && q) {
            e.stopPropagation();
            setQ('');
          }
        }}
      />
      {q.trim() && (
        <ul className="wiki-results" role="listbox">
          {results.length === 0 && <li className="muted small wiki-result">Nothing found for “{q}”.</li>}
          {results.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === sel}>
              <button className={i === sel ? 'wiki-result active' : 'wiki-result'} onMouseEnter={() => setSel(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}>
                <span>
                  <Icon name={p.icon} /> <b>{p.title}</b> <span className="muted small">· {WIKI_CATEGORIES[p.category].name}</span>
                </span>
                <span className="muted small wiki-result-sum">{p.summary}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PageView({ page }: { page: WikiPage }) {
  const section = useWiki((s) => s.section);
  const setSection = useWiki((s) => s.setSection);
  const i = Math.min(section, page.sections.length - 1);
  const Body = page.sections[i].body;
  return (
    <article className="wiki-page">
      <header className="wiki-page-head">
        <Medallion icon={page.icon} size="md" />
        <div>
          <div className="wiki-crumb">
            {WIKI_CATEGORIES[page.category].name} › {page.title}
          </div>
          <h1 className="wiki-title">{page.title}</h1>
          <p className="wiki-summary">{page.summary}</p>
        </div>
      </header>
      {page.sections.length > 1 && (
        <nav className="subtabs wiki-sections">
          {page.sections.map((s, k) => (
            <button key={s.heading} className={k === i ? 'active' : ''} onClick={() => setSection(k)}>
              {s.heading}
            </button>
          ))}
        </nav>
      )}
      <div className="wiki-body" key={`${page.id}-${i}`}>
        {page.sections.length === 1 && <h3 className="wiki-section-title">{page.sections[0].heading}</h3>}
        <Body />
      </div>
    </article>
  );
}

/** The wiki: a full-window overlay over the game or the main menu. */
export function WikiOverlay() {
  const open = useWiki((s) => s.open);
  const pageId = useWiki((s) => s.page);
  const back = useWiki((s) => s.back);
  const forward = useWiki((s) => s.forward);
  const goBack = useWiki((s) => s.goBack);
  const goForward = useWiki((s) => s.goForward);
  const close = useWiki((s) => s.close);
  useHoldClock(open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Captured first, so Esc closes the wiki rather than opening the game menu.
        e.stopPropagation();
        e.preventDefault();
        close();
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        goForward();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, close, goBack, goForward]);

  if (!open) return null;
  const page = wikiPage(pageId);
  return (
    <div className="modal-backdrop wiki-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="wiki" role="dialog" aria-modal="true" aria-label="Wiki">
        <header className="wiki-head on-wood">
          <h2 className="wiki-brand">
            <Icon name="wiki" /> Emberwild Wiki
          </h2>
          <div className="wiki-history">
            <button className="ghost" disabled={!back.length} onClick={goBack} title="Back (Alt+←)" aria-label="Back">
              <Icon name="back" />
            </button>
            <button className="ghost" disabled={!forward.length} onClick={goForward} title="Forward (Alt+→)" aria-label="Forward">
              <Icon name="forward" />
            </button>
          </div>
          <Search />
          <button className="ghost" onClick={close} aria-label="Close wiki" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </header>
        <div className="wiki-main">
          <Sidebar current={page} />
          <PageView page={page} />
        </div>
      </div>
    </div>
  );
}
