import { useLayoutEffect, useRef, useState } from 'react';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS } from '../../data/achievements';
import { statPoint } from '../../engine/chronicle';
import type { StatPoint, StatTotals } from '../../engine/types';
import { useGameState } from '../../store/gameStore';
import { Help } from '../components/Help';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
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
  { id: 'production', label: 'Production', unit: 'resources a day', icon: 'grain' },
];

const fmt = (n: number) => Math.round(n).toLocaleString('en');

/** A round number at or above n, for the top of an axis. */
function niceMax(n: number): number {
  if (n <= 4) return 4;
  const p = Math.pow(10, Math.floor(Math.log10(n)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= n) return m * p;
  return 10 * p;
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 300, h: 150 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: Math.max(120, el.clientWidth), h: Math.max(80, el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

/** One measure over time: a 2px line on a recessive grid, with a hover crosshair and tooltip. */
function LineChart({ points, measure }: { points: StatPoint[]; measure: (typeof MEASURES)[number] }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 40, r: 12, t: 10, b: 20 };
  const values = points.map((p) => p[measure.id]);
  const top = niceMax(Math.max(...values, 0));
  const first = points[0]?.turn ?? 1;
  const last = Math.max(first + 1, points[points.length - 1]?.turn ?? 1);
  const x = (turn: number) => pad.l + ((turn - first) / (last - first)) * (w - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / top) * (h - pad.t - pad.b);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.turn).toFixed(1)},${y(p[measure.id]).toFixed(1)}`).join(' ');
  const hp = hover !== null ? points[hover] : null;

  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!points.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(points[i].turn) - mx) < Math.abs(x(points[best].turn) - mx)) best = i;
    setHover(best);
  };

  return (
    <figure className="chron-chart">
      <figcaption>
        <Icon name={measure.icon} /> {measure.label}
        <strong>{fmt(values[values.length - 1] ?? 0)}</strong>
      </figcaption>
      <div className="chron-plot" ref={ref}>
        <svg
          width={w}
          height={h}
          role="img"
          aria-label={`${measure.label} from day ${first} to day ${last}: now ${fmt(values[values.length - 1] ?? 0)} ${measure.unit}`}
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={pad.l} x2={w - pad.r} y1={y(top * f)} y2={y(top * f)} className="chron-grid" />
              <text x={pad.l - 6} y={y(top * f) + 4} textAnchor="end" className="chron-axis">
                {fmt(top * f)}
              </text>
            </g>
          ))}
          <text x={pad.l} y={h - 4} className="chron-axis">
            Day {first}
          </text>
          <text x={w - pad.r} y={h - 4} textAnchor="end" className="chron-axis">
            Day {last}
          </text>
          {points.length > 1 && <path d={`${path} L${x(points[points.length - 1].turn)},${y(0)} L${x(first)},${y(0)} Z`} className="chron-area" />}
          <path d={path} className="chron-line" />
          {points.length === 1 && <circle cx={x(points[0].turn)} cy={y(values[0])} r={4} className="chron-dot" />}
          {hp && (
            <g pointerEvents="none">
              <line x1={x(hp.turn)} x2={x(hp.turn)} y1={pad.t} y2={h - pad.b} className="chron-cross" />
              <circle cx={x(hp.turn)} cy={y(hp[measure.id])} r={4.5} className="chron-dot" />
            </g>
          )}
        </svg>
        {hp && (
          <div className="chron-tip" style={{ left: Math.min(w - 120, Math.max(0, x(hp.turn) - 60)), top: 0 }}>
            Day {hp.turn}: <b>{fmt(hp[measure.id])}</b> {measure.unit}
          </div>
        )}
      </div>
    </figure>
  );
}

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
            <tr key={p.turn}>
              <td>{p.turn}</td>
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
  const points = history.length && history[history.length - 1].turn === now.turn ? history : [...history, now];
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
              <LineChart key={m.id} points={points} measure={m} />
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
