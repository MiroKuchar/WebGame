import { etaMs, formatEta, useClock } from '../../store/clock';

/**
 * Live countdown to something `days` day-ends away. While paused it shows the time at the last speed.
 * With `total`, a bar fills as the time runs out.
 */
export function Eta({ days, total, label }: { days: number; total?: number; label?: string }) {
  // Subscribe to what is shown, not to the clock: the time in whole seconds and the bar in 0.5% steps,
  // so a countdown re-renders about once a second instead of every frame.
  const ms = useClock((s) => Math.ceil(etaMs(days, s.progress, s.speed || s.lastSpeed) / 1000) * 1000);
  const done = useClock((s) => (total ? Math.round(Math.min(1, Math.max(0, (total - days + s.progress) / total)) * 200) / 200 : null));
  return (
    <span className={done === null ? 'eta' : 'eta with-bar'} title={`${days} day${days === 1 ? '' : 's'} left${label ? ` · ${label}` : ''}`}>
      {done !== null && (
        <span className="eta-bar">
          <span style={{ width: `${done * 100}%` }} />
        </span>
      )}
      <span className="eta-time">{formatEta(ms)}</span>
    </span>
  );
}
