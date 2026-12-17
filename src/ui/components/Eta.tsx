import { etaMs, formatEta, useClock } from '../../store/clock';

/**
 * Live countdown to something `days` day-ends away. While paused it shows the time at the last speed.
 * With `total`, a bar fills as the time runs out.
 */
export function Eta({ days, total, label }: { days: number; total?: number; label?: string }) {
  const progress = useClock((s) => s.progress);
  const speed = useClock((s) => s.speed || s.lastSpeed);
  const ms = etaMs(days, progress, speed);
  const done = total ? Math.min(1, Math.max(0, (total - days + progress) / total)) : null;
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
