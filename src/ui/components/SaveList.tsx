import { CULTURES } from '../../data/cultures';
import { DIFFICULTIES } from '../../data/tribes';
import { isCompatible, type SaveMeta } from '../../store/persistence';
import { useGame } from '../../store/gameStore';
import { useFit, usePaged } from '../hooks/useFit';
import { Pager } from './Pager';
import { when } from '../format';
import { Icon } from '../icons/Icon';

const slotLabel = (m: SaveMeta) => (m.ironman ? 'Ironman' : m.slot === 'auto' ? 'Autosave' : `Slot ${m.slot.slice(4)}`);


/** Saves on this device, paged to fit, with Load and Delete. */
export function SaveList({ onLoad }: { onLoad?: () => void }) {
  const list = useGame((s) => s.saves);
  const loadSlot = useGame((s) => s.loadSlot);
  const deleteSlot = useGame((s) => s.deleteSlot);
  const [ref, rows] = useFit<HTMLUListElement>(50, 2);
  const paged = usePaged(list, rows);

  if (list.length === 0) return <p className="muted small">No saved games yet.</p>;
  return (
    <div className="save-list">
      <ul ref={ref}>
        {paged.items.map((m) => {
          const ok = isCompatible(m);
          return (
            <li key={m.slot} className={ok ? '' : 'incompatible'}>
              <span className="save-main">
                <strong>
                  {m.ironman && <span title="Ironman"><Icon name="assault" /> </span>}
                  {m.name}
                </strong>
                <span className="muted small">
                  {slotLabel(m)} · {CULTURES[m.culture]?.name ?? '?'} · {DIFFICULTIES[m.difficulty]?.name ?? '?'} · day {m.day}{m.speed ? ` · ${m.speed}` : ''} ·{' '}
                  {m.villages} village{m.villages === 1 ? '' : 's'} · {when(m.savedAt)}
                </span>
              </span>
              {ok ? (
                <button
                  onClick={() => {
                    void loadSlot(m.slot);
                    onLoad?.();
                  }}
                >
                  Load
                </button>
              ) : (
                <span className="tag punished" title="Saved by an older version of the game">
                  incompatible
                </span>
              )}
              <button
                className="ghost danger"
                title="Delete this save"
                onClick={() => confirm(`Delete “${m.name}” (${slotLabel(m)})?`) && void deleteSlot(m.slot)}
              >
                <Icon name="close" />
              </button>
            </li>
          );
        })}
      </ul>
      <Pager {...paged} />
    </div>
  );
}

/** A hidden file picker that hands the chosen file's text to the store. */
export function ImportButton({ className }: { className?: string }) {
  const importFile = useGame((s) => s.importFile);
  return (
    <label className={`button ${className ?? ''}`}>
      Import file…
      <input
        type="file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) importFile(await f.text());
        }}
      />
    </label>
  );
}
