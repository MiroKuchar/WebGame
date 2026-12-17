import type { ReactNode } from 'react';
import { useWiki } from '../../wiki/store';
import type { WikiPageId } from '../../wiki/types';

/** A small ⓘ (or the given content) that opens the wiki at a page. */
export function Help({ to, label, children }: { to: WikiPageId; label?: string; children?: ReactNode }) {
  const openWiki = useWiki((s) => s.openWiki);
  return (
    <span
      role="button"
      tabIndex={0}
      className={children ? 'help-inline' : 'help'}
      title={label ?? 'Open in the wiki'}
      aria-label={label ?? 'Open in the wiki'}
      data-wiki-help={to}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        openWiki(to);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.stopPropagation();
          e.preventDefault();
          openWiki(to);
        }
      }}
    >
      {children ?? 'ⓘ'}
    </span>
  );
}
