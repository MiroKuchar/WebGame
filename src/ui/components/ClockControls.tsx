import { hoursToNextSeason, nextSeason, seasonOf } from '../../data/seasons';
import { speedLabel } from '../../data/speed';
import { useEffect } from 'react';
import { clockOf, dayOf, hoursText } from '../../engine/calendar';
import { useClock, WATCH_SPEEDS } from '../../store/clock';
import { useGame } from '../../store/gameStore';
import { useWiki } from '../../wiki/store';
import { Icon } from '../icons/Icon';

/**
 * The world's clock: day and time of day, the season, the world's speed, and pause (never in Ironman).
 * An observer also gets watch speeds on top of the world's own.
 */
export function ClockControls() {
  const game = useGame((s) => s.game);
  // Whole game minutes: the clock re-renders when the minute changes, not every frame.
  const minute = useClock((c) => Math.floor(c.now * 60));
  const watch = useClock((c) => c.watch);
  const catchingUp = useClock((c) => !!c.catchUp);
  const { togglePause, setWatch } = useClock.getState();
  const canPause = !!game && !game.ironman;

  // Space pauses or resumes; + and − change an observer's watch speed.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (useWiki.getState().open || useGame.getState().menuOpen || document.querySelector('.modal-backdrop')) return;
      const c = useClock.getState();
      const g = useGame.getState().game;
      if (e.key === ' ') {
        e.preventDefault();
        c.togglePause();
      } else if (g?.observer && (e.key === '+' || e.key === '=')) c.setWatch(WATCH_SPEEDS[Math.min(WATCH_SPEEDS.length - 1, WATCH_SPEEDS.indexOf(c.watch) + 1)]);
      else if (g?.observer && e.key === '-') c.setWatch(WATCH_SPEEDS[Math.max(0, WATCH_SPEEDS.indexOf(c.watch) - 1)]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!game) return null;
  const now = minute / 60;
  const paused = !!game.paused;
  const season = seasonOf(now);
  const left = hoursToNextSeason(now);
  const hourOfDay = now % 24;
  const r = 15;
  const len = 2 * Math.PI * r;
  return (
    <div className={paused ? 'clock' : 'clock live'}>
      <div className="clock-day" title={paused ? 'Paused (Space to resume)' : `The world runs at ${speedLabel(game.speed)}: a game hour every ${hoursText(1 / game.speed.world)} of real time.`}>
        <svg viewBox="0 0 36 36" className="clock-ring" aria-hidden>
          <circle cx="18" cy="18" r={r} className="clock-track" />
          <circle cx="18" cy="18" r={r} className="clock-fill" strokeDasharray={len} strokeDashoffset={len * (1 - hourOfDay / 24)} />
        </svg>
        <span className="clock-label">
          <span className="clock-word">Day</span>
          <strong>{dayOf(now)}</strong>
        </span>
        <span className="clock-time">{clockOf(now)}</span>
      </div>
      <div className={`clock-season ${season.id}`} title={`${season.name}: ${season.description} ${nextSeason(season).name} in ${hoursText(left)}.`}>
        <Icon name={season.icon} />
        <span>{Math.ceil(left)}h</span>
      </div>
      <span className="speed-badge" title={`World speed ${speedLabel(game.speed)}${game.speed.preset === 'custom' ? `: building ${game.speed.build}×, training ${game.speed.train}×, resources ${game.speed.produce}×, marching ${game.speed.march}×` : ''}. Fixed for this world.`}>
        {speedLabel(game.speed)}
      </span>
      {(canPause || game.observer) && (
        <div className="clock-speeds" role="group" aria-label="Time">
          <button className={paused ? 'active' : ''} onClick={togglePause} disabled={catchingUp} title={paused ? 'Resume (Space)' : 'Pause (Space)'} aria-label={paused ? 'Resume' : 'Pause'}>
            {paused ? <Icon name="forward" /> : <span className="pause-glyph" />}
          </button>
          {game.observer &&
            WATCH_SPEEDS.map((s) => (
              <button key={s} className={watch === s && !paused ? 'active' : ''} onClick={() => setWatch(s)} title={`Watch ${s}× faster than the world's own speed (+ and −)`}>
                {s}×
              </button>
            ))}
        </div>
      )}
    </div>
  );
}
