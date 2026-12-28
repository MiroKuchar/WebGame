import { useEffect } from 'react';
import { END_GAME_RELICS, END_GAME_SHARE } from '../../data/endgame';
import { whenText } from '../../engine/calendar';
import { useEndGame } from '../../store/endgame';

/** Most worlds reach their end game around this hour. Only for the progress bar. */
const USUAL_HOUR = 600;

/** While a world is played towards its end game: how far it has come, and a way out. */
export function EndGameOverlay() {
  const p = useEndGame((s) => s.progress);
  const cancel = useEndGame((s) => s.cancel);
  const open = p !== null;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, cancel]);
  if (!p) return null;
  const share = Math.min(0.97, p.at / USUAL_HOUR);
  return (
    <div className="catch-up" role="progressbar" aria-label="Playing towards the end game" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="panel catch-up-card">
        <h2>Playing towards the end game</h2>
        <p className="muted">
          {p.at > 0 && `Now at ${whenText(p.at)}. `}The strongest side holds {Math.round(100 * p.share)}% of the land (goal {END_GAME_SHARE * 100}%), the most relics on one side: {p.relics} (goal {END_GAME_RELICS}).
        </p>
        <div className="catch-up-bar">
          <span style={{ width: `${share * 100}%` }} />
        </div>
        <div className="menu-actions catch-up-actions">
          <button onClick={cancel} autoFocus>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
