import { useState } from 'react';
import { MANUAL_SLOTS } from '../../store/persistence';
import { useClock } from '../../store/clock';
import { useGame, useGameState } from '../../store/gameStore';
import { Modal } from './Modal';
import { ImportButton, SaveList } from './SaveList';
import { when } from '../format';

/** The in-game menu: save to a slot, load, export, import, quit. Ironman games only quit. */
export function GameMenu() {
  const game = useGameState();
  const saves = useGame((s) => s.saves);
  const close = () => useGame.getState().setMenuOpen(false);
  const saveToSlot = useGame((s) => s.saveToSlot);
  const exportCurrent = useGame((s) => s.exportCurrent);
  const quit = useGame((s) => s.quitToMenu);
  const [tab, setTab] = useState<'save' | 'load'>('save');
  const [name, setName] = useState('');
  const pauseOnAttack = useClock((c) => c.pauseOnAttack);
  const setPauseOnAttack = useClock((c) => c.setPauseOnAttack);

  if (game.ironman) {
    return (
      <Modal title="Ironman" onClose={close}>
        <p>This game saves itself after every move, and time never stops: there is no pause, no saving to slots, loading or exporting.</p>
        <p className="muted small">If your tribe falls, the save is erased. Win, and it stays.</p>
        <div className="modal-actions">
          <button onClick={close}>Back to the game</button>
          <button className="primary" onClick={quit}>
            Quit to menu
          </button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Menu" onClose={close} wide>
      <div className="segmented">
        <button className={tab === 'save' ? 'active' : ''} onClick={() => setTab('save')}>
          Save
        </button>
        <button className={tab === 'load' ? 'active' : ''} onClick={() => setTab('load')}>
          Load
        </button>
      </div>
      {tab === 'save' ? (
        <>
          <input className="text" placeholder="Name this save (optional)" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <ul className="slot-list">
            {MANUAL_SLOTS.map((slot, i) => {
              const m = saves.find((s) => s.slot === slot);
              return (
                <li key={slot}>
                  <span className="save-main">
                    <strong>Slot {i + 1}</strong>
                    <span className="muted small">{m ? `${m.name} · day ${m.day}${m.speed ? ` · ${m.speed}` : ''} · ${when(m.savedAt)}` : 'empty'}</span>
                  </span>
                  <button
                    className={m ? '' : 'primary'}
                    onClick={() => (!m || confirm(`Overwrite “${m.name}”?`)) && void saveToSlot(slot, name)}
                  >
                    {m ? 'Overwrite' : 'Save here'}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="muted small">The game also saves itself as it goes (Autosave). The world goes on while it is closed.</p>
        </>
      ) : (
        <SaveList onLoad={close} />
      )}
      <label className="check" title="Stop the clock as soon as a watchtower spots an army marching on one of your villages">
        <input type="checkbox" checked={pauseOnAttack} onChange={(e) => setPauseOnAttack(e.target.checked)} /> Pause when an attack is spotted
      </label>
      <div className="modal-actions">
        <button onClick={exportCurrent} title="Download this game as a file">
          Export file
        </button>
        <ImportButton />
        <span className="spacer" />
        <button onClick={close}>Back to the game</button>
        <button className="primary" onClick={quit}>
          Quit to menu
        </button>
      </div>
    </Modal>
  );
}
