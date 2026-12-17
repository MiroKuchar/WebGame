import { useEffect, type ReactNode } from 'react';
import { useWiki } from '../../wiki/store';
import { Icon } from '../icons/Icon';
import { useHoldClock } from '../hooks/useClockTicker';

/** A dialog over the current screen. Esc or a click outside closes it. */
export function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useHoldClock();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The wiki can open over a dialog: Esc closes the wiki first.
      if (e.key === 'Escape' && !useWiki.getState().open) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={wide ? 'modal wide' : 'modal'} role="dialog" aria-modal="true">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="ghost" onClick={onClose} aria-label="Close">
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
