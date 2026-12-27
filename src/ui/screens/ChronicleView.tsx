import { useState } from 'react';
import { whenText } from '../../engine/calendar';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../../data/achievements';
import { statPoint } from '../../engine/chronicle';
import type { StatPoint, StatTotals } from '../../engine/types';
import { useGameState } from '../../store/gameStore';
import { Help } from '../components/Help';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { LineChart } from '../charts/LineChart';
import { fmt } from '../charts/chartUtils';
import { Medallion } from '../kit/Kit';

/*
 * The Chronicle: the tribe's history as four small charts (one measure each, so no legend),
 * the running totals, and the achievements. Every chart has a crosshair on hover, and the
 * same numbers are one click away as a table.
 */

type Measure = 'people' | 'army' | 'villages' | 'production';
const MEASURES: { id: Measure; label: string; unit: string; icon: string }[] = [
  { id: 'people', label: 'People', unit: 'people', icon: 'population' },
  { id: 'army', label: 'Army', unit: 'soldiers', icon: 'spears' },
  { id: 'villages', label: 'Villages', unit: 'villages', icon: 'village' },
  { id: 'production', label: 'Production', unit: 'resources an hour', icon: 'grain' },
];

/** The same history as numbers, newest first. */
function HistoryTable({ points }: { points: StatPoint[] }) {
  const [ref, rows] = useFit<HTMLDivElement>(26, 3);
  const paged = usePaged([...points].reverse(), Math.max(1, rows - 2));
  return (
    <div className="chron-table" ref={ref}>
      <table className="rank-table">
        <thead>
          <tr>
            <th>Day</th>
            {MEASURES.map((m) => (
              <th key={m.id}>{m.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {paged.items.map((p) => (
            <tr key={p.at}>
              <td>{whenText(p.at)}</td>
              {MEASURES.map((m) => (
                <td key={m.id}>{fmt(p[m.id])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <Pager {...paged} />
    </div>
  );
}

const TOTALS: { id: keyof StatTotals; label: string; icon: string }[] = [
  { id: 'attacksWon', label: 'Attacks won', icon: 'attack' },
  { id: 'attacksLost', label: 'Attacks lost', icon: 'warning' },
  { id: 'defended', label: 'Attacks beaten off', icon: 'defense' },
  { id: 'loot', label: 'Loot carried home', icon: 'crate' },
  { id: 'slain', label: 'Enemies slain', icon: 'target' },
  { id: 'lost', label: 'Soldiers lost', icon: 'spears' },
  { id: 'captured', label: 'Villages captured', icon: 'noble' },
  { id: 'lairsCleared', label: 'Lairs cleared', icon: 'wolf' },
  { id: 'scouted', label: 'Villages scouted', icon: 'eye' },
  { id: 'researched', label: 'Research done', icon: 'research' },
];

function Achievements() {
  const game = useGameState();
  const got = game.stats.achievements;
  const [ref, rows] = useFit<HTMLUListElement>(52, 3);
  const ordered = [...ACHIEVEMENT_IDS].sort((a, b) => (got[a] !== undefined ? 0 : 1) - (got[b] !== undefined ? 0 : 1));
  const paged = usePaged(ordered, rows * 2);
  const count = ACHIEVEMENT_IDS.filter((id) => got[id] !== undefined).length;
  return (
    <section className="panel chron-ach">
      <div className="panel-head">
        <h2>
          Achievements <Help to="topic:chronicle" />
        </h2>
        <span className="muted small">
          {count} of {ACHIEVEMENT_IDS.length}
        </span>
      </div>
      <ul ref={ref}>
        {paged.items.map((id) => {
          const a = ACHIEVEMENTS[id];
          const day = got[id];
          return (
            <li key={id} className={day !== undefined ? 'got' : ''} title={a.description}>
              <Medallion icon={day !== undefined ? a.icon : 'lock'} size="sm" />
              <span>
                <b>{a.name}</b>
                <small>{day !== undefined ? `Day ${day}` : a.description}</small>
              </span>
            </li>
          );
        })}
      </ul>
      <Pager {...paged} />
    </section>
  );
}

export function ChronicleView() {
  const game = useGameState();
  const [asTable, setAsTable] = useState(false);
  const history = game.stats.history;
  const now = statPoint(game);
  const points = history.length && history[history.length - 1].at === now.at ? history : [...history, now];
  const t = game.stats.totals;
  return (
    <main className="chronicle-view">
      <section className="panel chron-main">
        <div className="panel-head">
          <h2>Chronicle of your tribe</h2>
          <div className="seg" role="group" aria-label="Show as">
            <button className={asTable ? '' : 'active'} onClick={() => setAsTable(false)}>
              Charts
            </button>
            <button className={asTable ? 'active' : ''} onClick={() => setAsTable(true)}>
              Table
            </button>
          </div>
        </div>
        {asTable ? (
          <HistoryTable points={points} />
        ) : (
          <div className="chron-grid-4">
            {MEASURES.map((m) => (
              <LineChart
                key={m.id}
                unit={m.unit}
                caption={
                  <>
                    <Icon name={m.icon} /> {m.label}
                  </>
                }
                series={[{ id: m.id, label: m.label, points: points.map((p) => ({ at: p.at, value: p[m.id] })) }]}
              />
            ))}
          </div>
        )}
        <ul className="chron-totals">
          {TOTALS.map((x) => (
            <li key={x.id}>
              <Icon name={x.icon} />
              <span>{x.label}</span>
              <strong>{fmt(t[x.id])}</strong>
            </li>
          ))}
        </ul>
      </section>
      <Achievements />
    </main>
  );
}
