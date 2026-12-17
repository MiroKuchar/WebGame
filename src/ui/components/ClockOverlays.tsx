import { useEffect } from 'react';
import { useClock } from '../../store/clock';
import { awaySummary } from '../clockInfo';
import { useGame } from '../../store/gameStore';
import { hoursText, whenText } from '../../engine/calendar';
import { Icon } from '../icons/Icon';

/** Finished jobs, alerts and news, stacked in the bottom-left corner. */
export function ClockToasts() {
  const toasts = useClock((c) => c.toasts);
  const drop = useClock((c) => c.dropToast);
  if (!toasts.length) return null;
  return (
    <div className="clock-toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} className={`clock-toast ${t.tone}`} onClick={() => drop(t.id)} title="Dismiss">
          <Icon name={t.tone === 'alert' ? 'warning' : t.tone === 'good' ? 'check' : 'info'} /> <span>{t.text}</span>
        </button>
      ))}
    </div>
  );
}

/** While the time away is played out: a progress bar over everything. */
export function CatchUpOverlay() {
  const c = useClock((s) => s.catchUp);
  if (!c) return null;
  const share = c.to > c.from ? (c.at - c.from) / (c.to - c.from) : 1;
  return (
    <div className="catch-up" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="panel catch-up-card">
        <h2>The world went on without you</h2>
        <p className="muted">
          Playing out {hoursText(c.to - c.from)} of game time… now at {whenText(c.at)}
        </p>
        <div className="catch-up-bar">
          <span style={{ width: `${share * 100}%` }} />
        </div>
      </div>
    </div>
  );
}

/** "While you were away": shown once the time away has been played out. */
export function AwayPanel() {
  const away = useClock((c) => c.away);
  const dismiss = useClock((c) => c.dismissAway);
  const game = useGame((s) => s.game);
  useEffect(() => {
    if (!away) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        e.stopImmediatePropagation();
        dismiss();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [away, dismiss]);
  if (!away || !game) return null;
  const lines = awaySummary(game, away.from, away.to);
  return (
    <div className="modal-backdrop" onClick={dismiss}>
      <div className="panel modal away-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="While you were away">
        <h2>While you were away</h2>
        <p className="muted">
          {hoursText(away.to - away.from)} of game time passed: from {whenText(away.from)} to {whenText(away.to)}.
          {away.skipped > 0 && <> A further {hoursText(away.skipped)} was too long ago and was skipped.</>}
        </p>
        {lines.length === 0 ? (
          <p>Nothing worth telling: your villages grew their stores in peace.</p>
        ) : (
          <ul className="away-list">
            {lines.map((l) => (
              <li key={l.label}>
                <Icon name={l.icon} />
                <span className="away-label">
                  {l.label}
                  {!l.label.includes(':') && <b> {l.count}</b>}
                </span>
                <span className="away-items muted small">
                  {l.items.slice(-3).join(' · ')}
                  {l.items.length > 3 && ` …and ${l.items.length - 3} more`}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="row-end">
          <button className="primary" onClick={dismiss} autoFocus>
            Back to my villages
          </button>
        </div>
      </div>
    </div>
  );
}
