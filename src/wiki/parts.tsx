import type { ReactNode } from 'react';
import { RESOURCE_INFO, RESOURCE_KEYS, type Resources } from '../data/resources';
import type { GameState } from '../engine/types';
import { useGame } from '../store/gameStore';
import { Pager } from '../ui/components/Pager';
import { useFit, usePaged } from '../ui/hooks/useFit';
import { useWiki } from './store';
import type { WikiPageId } from './types';
import { Icon } from '../ui/icons/Icon';

/** A link to another wiki page. */
export function L({ to, children }: { to: WikiPageId; children: ReactNode }) {
  const go = useWiki((s) => s.go);
  return (
    <a
      className="wiki-link"
      href={`#${to}`}
      data-wiki={to}
      onClick={(e) => {
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}

/** A cost line without the "can you afford it" colouring. */
export function Res({ r }: { r: Resources }) {
  return (
    <span className="cost">
      {RESOURCE_KEYS.map((k) => (
        <span key={k} className="cost-item" title={RESOURCE_INFO[k].name}>
          <Icon name={RESOURCE_INFO[k].icon} /> {r[k]}
        </span>
      ))}
    </span>
  );
}

/** Label / value pairs. */
export function Facts({ items }: { items: [ReactNode, ReactNode][] }) {
  return (
    <div className="kv wiki-facts">
      {items.map(([k, v], i) => (
        <div key={i} className="wiki-fact">
          <span className="muted">{k}</span>
          <span>{v}</span>
        </div>
      ))}
    </div>
  );
}

/** A table that shows as many rows as fit and pages the rest. */
export function Table({ head, rows, rowHeight = 25 }: { head: ReactNode[]; rows: ReactNode[][]; rowHeight?: number }) {
  const [ref, fit] = useFit<HTMLDivElement>(rowHeight, 3);
  // One row of the space goes to the header.
  const page = usePaged(rows, Math.max(2, fit - 1));
  return (
    <div className="wiki-table-wrap">
      <div ref={ref} className="wiki-table-fit">
        <table className="rank-table wiki-table">
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {page.items.map((r, i) => (
              <tr key={i}>
                {r.map((c, j) => (
                  <td key={j}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...page} />
    </div>
  );
}

/** Short paragraphs and bullet points. */
export function Prose({ children }: { children: ReactNode }) {
  return <div className="wiki-prose">{children}</div>;
}

/** A tip box. */
export function Tip({ children }: { children: ReactNode }) {
  return <p className="wiki-tip">
      <Icon name="info" /> {children}
    </p>;
}

/** A line about the running game, shown only when a game is loaded. */
export function InYourGame({ render }: { render: (game: GameState) => ReactNode }) {
  const game = useGame((s) => s.game);
  if (!game) return null;
  const content = render(game);
  if (content === null || content === undefined || content === false) return null;
  return <p className="wiki-yours">
      <Icon name="village" /> In your game: {content}
    </p>;
}
