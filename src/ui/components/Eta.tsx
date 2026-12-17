import { formatEta, msUntil, useClock } from '../../store/clock';
import { useGame } from '../../store/gameStore';
import { whenText } from '../../engine/calendar';

/**
 * Live countdown to the game hour `at`, in real time at the world's speed. With `total` (game hours),
 * a bar fills as the time runs out. Without `at`, shows how long `total` hours take (a job still waiting).
 */
export function Eta({ at, total, label }: { at?: number; total?: number; label?: string }) {
  const game = useGame((s) => s.game);
  // Subscribe to what is shown: the time in whole seconds and the bar in 0.5% steps.
  const ms = useClock((c) => {
    if (!game) return 0;
    const end = at ?? c.now + (total ?? 0);
    return Math.ceil(msUntil(end, c.now, game, c.watch) / 1000) * 1000;
  });
  const done = useClock((c) => (total && at !== undefined ? Math.round(Math.min(1, Math.max(0, 1 - (at - c.now) / total)) * 200) / 200 : null));
  return (
    <span className={done === null ? 'eta' : 'eta with-bar'} title={`${at !== undefined ? `Done on ${whenText(at)}` : 'Waiting for a free builder'}${label ? ` · ${label}` : ''}`}>
      {done !== null && (
        <span className="eta-bar">
          <span style={{ width: `${done * 100}%` }} />
        </span>
      )}
      <span className="eta-time">{formatEta(ms)}</span>
    </span>
  );
}

/** How long a span of game hours takes in real time here, as text ("3:20"). */
export function RealDuration({ hours }: { hours: number }) {
  const game = useGame((s) => s.game);
  const watch = useClock((c) => c.watch);
  if (!game) return null;
  return <>{formatEta(msUntil(hours, 0, game, watch))}</>;
}
