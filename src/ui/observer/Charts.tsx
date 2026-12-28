import { useMemo, useState } from 'react';
import { RESOURCE_INFO, RESOURCE_KEYS } from '../../data/resources';
import { rankings } from '../../engine/diplomacy';
import type { ClanPoint, GameState, TribeId } from '../../engine/types';
import { LineChart } from '../charts/LineChart';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';

/*
 * Charts over time: pick one measure and up to 8 clans, drawn in the clans' own colours on one axis,
 * named at the line ends and in a legend. History is recorded every 5 game hours.
 */

const MAX_CLANS = 8;
const total = (r: Record<string, number>) => Object.values(r).reduce((n, x) => n + Math.max(0, x), 0);

const MEASURES: { id: string; label: string; icon: string; unit: string; pick: (p: ClanPoint) => number }[] = [
  { id: 'people', label: 'People', icon: 'population', unit: 'people', pick: (p) => p.people },
  { id: 'army', label: 'Army', icon: 'spears', unit: 'troops', pick: (p) => p.army },
  { id: 'villages', label: 'Villages', icon: 'village', unit: 'villages', pick: (p) => p.villages },
  { id: 'production', label: 'Production', icon: 'hourglass', unit: 'resources an hour', pick: (p) => total(p.production) },
  ...RESOURCE_KEYS.map((k) => ({
    id: k,
    label: RESOURCE_INFO[k].name,
    icon: RESOURCE_INFO[k].icon,
    unit: `${RESOURCE_INFO[k].name.toLowerCase()} an hour${k === 'grain' ? ' after upkeep' : ''}`,
    pick: (p: ClanPoint) => p.production[k],
  })),
  { id: 'stores', label: 'Stores', icon: 'crate', unit: 'resources in store', pick: (p) => total(p.stores) },
  { id: 'research', label: 'Research', icon: 'research', unit: 'research levels', pick: (p) => p.research },
];

export function Charts({ game }: { game: GameState }) {
  const [measure, setMeasure] = useState(MEASURES[0].id);
  const top = useMemo(
    () =>
      rankings(game)
        .filter((r) => r.owner !== 'player')
        .slice(0, 5)
        .map((r) => r.owner as TribeId),
    // The default picks the leaders when the screen opens; it does not chase every day.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [picked, setPicked] = useState<TribeId[] | null>(null);
  const clans = picked ?? top;
  const m = MEASURES.find((x) => x.id === measure)!;
  const hist = game.clanHistory ?? {};
  const series = clans
    .filter((id) => (hist[id]?.length ?? 0) > 0)
    .map((id) => ({ id, label: game.tribes[id].name, color: game.tribes[id].color, points: hist[id]!.map((p) => ({ at: p.at, value: m.pick(p) })) }));
  const toggle = (id: TribeId) => {
    const now = picked ?? top;
    setPicked(now.includes(id) ? now.filter((x) => x !== id) : now.length >= MAX_CLANS ? now : [...now, id]);
  };
  const order = rankings(game)
    .filter((r) => r.owner !== 'player')
    .map((r) => r.owner as TribeId);
  const gone = game.tribeOrder.filter((id) => !order.includes(id));
  // The clans on the chart stay on top; the others, by rank, fill as many pages as they need.
  const [query, setQuery] = useState('');
  const wanted = query.trim().toLowerCase();
  const rest = [...order, ...gone].filter((id) => !clans.includes(id) && game.tribes[id].name.toLowerCase().includes(wanted));
  const [ref, fit] = useFit<HTMLUListElement>(26.4, 1);
  const paged = usePaged(rest, fit);
  const row = (id: TribeId) => {
    const on = clans.includes(id);
    return (
      <li key={id}>
        <label className={on ? 'on' : ''}>
          <input type="checkbox" checked={on} disabled={!on && clans.length >= MAX_CLANS} onChange={() => toggle(id)} />
          <i className="swatch-dot" style={{ background: game.tribes[id].color }} />
          <span>{game.tribes[id].name}</span>
          {game.tribes[id].fallen !== undefined && <span className="muted small">fallen</span>}
        </label>
      </li>
    );
  };

  return (
    <main className="observer-page charts-page">
      <section className="panel charts-main">
        <div className="panel-title">
          <h2>Over time</h2>
          <span className="muted small">a point every 5 game hours</span>
        </div>
        <div className="measure-picker" role="group" aria-label="Measure">
          {MEASURES.map((x) => (
            <button key={x.id} className={x.id === measure ? 'active' : ''} onClick={() => setMeasure(x.id)}>
              <Icon name={x.icon} /> {x.label}
            </button>
          ))}
        </div>
        {series.length === 0 || series.every((s) => s.points.length < 2) ? (
          <p className="muted">History builds up every 5 game hours. Let a few hours pass.</p>
        ) : (
          <LineChart unit={m.unit} series={series} caption={<><Icon name={m.icon} /> {m.label}</>} className="big-chart" />
        )}
      </section>
      <aside className="panel chart-clans">
        <div className="panel-title">
          <h2>Clans</h2>
          <span className="muted small">
            {clans.length} of {MAX_CLANS}
          </span>
        </div>
        <div className="row-between small">
          <button className="link-btn" onClick={() => setPicked(order.slice(0, 5))}>
            Top 5
          </button>
          <button className="link-btn" onClick={() => setPicked([])}>
            Clear
          </button>
        </div>
        {clans.length > 0 && <ul className="clan-picks shown">{clans.map(row)}</ul>}
        <input type="search" value={query} placeholder="Find a clan…" aria-label="Find a clan" onChange={(e) => (setQuery(e.target.value), paged.reset())} />
        <ul ref={ref} className="clan-picks rest">
          {paged.items.map(row)}
        </ul>
        {rest.length === 0 && <p className="muted small nothing">No other clan by that name.</p>}
        <Pager {...paged} />
      </aside>
    </main>
  );
}
