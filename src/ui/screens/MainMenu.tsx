import { useEffect, useState } from 'react';
import { CULTURE_IDS, CULTURES, type CultureId } from '../../data/cultures';
import { DIFFICULTIES, DIFFICULTY_IDS, type Difficulty } from '../../data/tribes';
import { isCompatible } from '../../store/persistence';
import { useEndGame } from '../../store/endgame';
import { useGame } from '../../store/gameStore';
import { EndGameOverlay } from '../components/EndGameOverlay';
import { Emblem } from '../components/Emblem';
import { Help } from '../components/Help';
import { useWiki } from '../../wiki/store';
import { ImportButton, SaveList } from '../components/SaveList';
import { Icon } from '../icons/Icon';
import { SpeedPicker } from '../components/SpeedPicker';
import { DEFAULT_SPEED, type WorldSpeed } from '../../data/speed';
import type { RegionId } from '../../data/regions';
import { RegionPicker } from '../components/RegionPicker';
import { SizePicker } from '../components/SizePicker';
import { DOMINION_HOLD_HOURS, DOMINION_SHARE } from '../../data/alliances';
import { END_GAME_RELICS, END_GAME_SHARE } from '../../data/endgame';
import { RELIC_HOLD_HOURS, RELICS_TO_WIN } from '../../data/relics';
import { clansIn, DEFAULT_WORLD_SIZE, type WorldSizeId } from '../../data/worldSize';

export function MainMenu() {
  const saves = useGame((s) => s.saves);
  const startNewGame = useGame((s) => s.startNewGame);
  const continueLatest = useGame((s) => s.continueLatest);
  const startObserver = useGame((s) => s.startObserver);
  const startEndGame = useEndGame((s) => s.start);
  const [seed, setSeed] = useState('');
  const [difficulty, setDifficulty] = useState<Difficulty>('normal');
  const [culture, setCulture] = useState<CultureId>('norse');
  const [ironman, setIronman] = useState(false);
  const [speed, setSpeed] = useState<WorldSpeed>({ ...DEFAULT_SPEED });
  const [size, setSize] = useState<WorldSizeId>(DEFAULT_WORLD_SIZE);
  const [region, setRegion] = useState<RegionId>('any');
  const openWiki = useWiki((s) => s.openWiki);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
      if (e.key.toLowerCase() === 'h' && !useWiki.getState().open) openWiki('topic:start');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openWiki]);
  const latest = saves.find(isCompatible);

  const parsedSeed = () => {
    const parsed = seed.trim() === '' ? undefined : Number.parseInt(seed, 10) >>> 0;
    return Number.isNaN(parsed) ? undefined : parsed;
  };
  const start = () => startNewGame({ seed: parsedSeed(), difficulty, culture, ironman, speed, size, region });

  return (
    <div className="menu">
      <header className="menu-head">
        <Emblem size={76} />
        <div>
          <h1>Emberwild</h1>
          <p className="tagline">Raise a village. Read your enemy. Strike where they are weak.</p>
        </div>
        <button className="wiki-menu-button" onClick={() => openWiki('topic:start')} title="How everything works (H)">
          <Icon name="wiki" /> Wiki
        </button>
      </header>

      <div className="menu-body">
        <section className="panel new-game">
          <h2>New game</h2>
          <div className="culture-cards">
            {CULTURE_IDS.map((c) => {
              const def = CULTURES[c];
              return (
                <button key={c} className={culture === c ? 'culture-card selected' : 'culture-card'} onClick={() => setCulture(c)}>
                  <span className="culture-icon"><Icon name={def.icon} /></span>
                  <strong>
                    {def.name}
                    <Help to={`culture:${c}`} label={`About the ${def.name}`} />
                  </strong>
                  <span className="muted small">{def.tagline}</span>
                  <ul>
                    {def.perks.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </button>
              );
            })}
          </div>
          <div className="land-row">
            <RegionPicker value={region} onChange={setRegion} />
            <div>
              <SizePicker value={size} difficulty={difficulty} onChange={setSize} />
              <SpeedPicker value={speed} onChange={setSpeed} />
            </div>
          </div>
          <div className="new-game-row">
            <div className="segmented" role="group" aria-label="Difficulty">
              {DIFFICULTY_IDS.map((d) => (
                <button key={d} className={difficulty === d ? 'active' : ''} onClick={() => setDifficulty(d)} title={DIFFICULTIES[d].description}>
                  {DIFFICULTIES[d].name}
                </button>
              ))}
            </div>
            <label className="check" title="One save, written after every action. No loading back; a lost game is gone.">
              <input type="checkbox" checked={ironman} onChange={(e) => setIronman(e.target.checked)} /> <Icon name="assault" /> Ironman
            </label>
            <input
              className="seed"
              placeholder="Seed (optional)"
              value={seed}
              inputMode="numeric"
              onChange={(e) => setSeed(e.target.value.replace(/\D/g, ''))}
            />
            <button className="primary" onClick={start}>
              Start as the {CULTURES[culture].name}
            </button>
          </div>
          <p className="muted small goal-line">
            {DIFFICULTIES[difficulty].description}{' '}
            {ironman ? 'Ironman: the game saves itself after every move, time never stops, and a lost game is erased.' : 'The world goes on while the game is closed; Space pauses it.'}{' '}
            Win alone or with your alliance: hold {DOMINION_SHARE * 100}% of all settled villages for {DOMINION_HOLD_HOURS} game hours, or {RELICS_TO_WIN} of the 5 relics for {RELIC_HOLD_HOURS}.
          </p>
          <div className="observe-row">
            <Icon name="eye" />
            <span className="small">
              Or just watch {clansIn(size, difficulty) + 1} clans play it out, up to 16× faster than the world speed above: from the first day, or from the end game.
            </span>
            <button onClick={() => startObserver({ seed: parsedSeed(), difficulty, speed, size })} title="Watch a world of AI clans (not saved)">
              Observe a world
            </button>
            <button
              onClick={() => void startEndGame({ seed: parsedSeed(), difficulty, speed, size })}
              title={`Plays a world of AI clans until one side holds ${END_GAME_SHARE * 100}% of the land or ${END_GAME_RELICS} relics (a few seconds), then you watch who wins (not saved)`}
            >
              Observe the end game
            </button>
          </div>
        </section>

        <section className="panel saves-panel">
          <div className="row-between">
            <h2>Saved games</h2>
            <ImportButton />
          </div>
          {latest && (
            <button className="primary wide" onClick={() => void continueLatest()}>
              Continue “{latest.name}” · day {latest.day}{latest.speed ? ` · ${latest.speed}` : ''}
            </button>
          )}
          <SaveList />
        </section>
      </div>
      <EndGameOverlay />
    </div>
  );
}
