import { daysToNextSeason, nextSeason, seasonOf } from '../../data/seasons';
import { useEffect } from 'react';
import { running, SPEEDS, useClock } from '../../store/clock';
import { useGame } from '../../store/gameStore';
import { useWiki } from '../../wiki/store';
import { Icon } from '../icons/Icon';

/** Day counter with a progress ring, pause and speed buttons, and "next day". */
export function ClockControls() {
  const turn = useGame((s) => s.game?.turn ?? 0);
  const speed = useClock((s) => s.speed);
  const progress = useClock((s) => s.progress);
  const live = useClock(running);
  const held = useClock((s) => s.holds > 0);
  const { setSpeed, toggle, nextDay } = useClock.getState();

  // Space pauses or resumes, + and - change speed, E ends the day now.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      if (useWiki.getState().open || useGame.getState().menuOpen || document.querySelector('.modal-backdrop')) return;
      const c = useClock.getState();
      if (e.key === ' ') {
        e.preventDefault();
        c.toggle();
      } else if (e.key === '+' || e.key === '=') c.setSpeed(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(c.lastSpeed) + 1)]);
      else if (e.key === '-') c.setSpeed(SPEEDS[Math.max(0, SPEEDS.indexOf(c.lastSpeed) - 1)]);
      else if (e.key.toLowerCase() === 'e') c.nextDay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const season = seasonOf(turn);
  const left = daysToNextSeason(turn);
  const r = 15;
  const len = 2 * Math.PI * r;
  return (
    <div className={live ? 'clock live' : 'clock'}>
      <div className="clock-day" title={held ? 'Time stands still while this window is open' : live ? 'Time is passing' : 'Paused (Space)'}>
        <svg viewBox="0 0 36 36" className="clock-ring" aria-hidden>
          <circle cx="18" cy="18" r={r} className="clock-track" />
          <circle cx="18" cy="18" r={r} className="clock-fill" strokeDasharray={len} strokeDashoffset={len * (1 - progress)} />
        </svg>
        <span className="clock-label">
          <span className="clock-word">Day</span>
          <strong>{turn}</strong>
        </span>
      </div>
      <div className={`clock-season ${season.id}`} title={`${season.name}: ${season.description} ${nextSeason(season).name} in ${left} day${left > 1 ? 's' : ''}.`}>
        <Icon name={season.icon} />
        <span>{left}d</span>
      </div>
      <div className="clock-speeds" role="group" aria-label="Game speed">
        <button className={speed === 0 ? 'active' : ''} onClick={toggle} title={speed === 0 ? 'Resume (Space)' : 'Pause (Space)'} aria-label={speed === 0 ? 'Resume' : 'Pause'}>
          {speed === 0 ? <Icon name="forward" /> : <span className="pause-glyph" />}
        </button>
        {SPEEDS.map((s) => (
          <button key={s} className={speed === s ? 'active' : ''} onClick={() => setSpeed(s)} title={`${s}× speed: a day every ${10 / s} s`}>
            {s}×
          </button>
        ))}
      </div>
      <button className="end-turn" onClick={nextDay} title="End this day now (E)">
        Next day <Icon name="endTurn" />
      </button>
    </div>
  );
}
