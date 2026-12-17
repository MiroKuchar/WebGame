import { useMemo, useState, type ReactNode } from 'react';
import { CULTURES } from '../../data/cultures';
import { RESOURCE_INFO, RESOURCE_KEYS } from '../../data/resources';
import type { GameState, TribeId } from '../../engine/types';
import { ledgerRow, type LedgerRow } from '../../engine/worldStats';
import { fmt } from '../charts/chartUtils';
import { Pager } from '../components/Pager';
import { ClanLink } from '../dossier/Links';
import { openClan } from '../dossier/store';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';

/*
 * The ledger: every living clan in one sortable table, in three views (economy, military, battles) so it
 * fits the window. Click a column to sort by it, a row to open the clan's details.
 */

type View = 'economy' | 'military' | 'battles';
interface Column {
  id: string;
  head: ReactNode;
  title: string;
  value: (r: LedgerRow) => number;
  show?: (r: LedgerRow) => ReactNode;
}

const sum = (r: Record<string, number>) => Object.values(r).reduce((n, x) => n + x, 0);
const pct = (a: number, b: number) => (b > 0 ? Math.round((100 * a) / b) : 0);
const signed = (n: number) => `${n >= 0 ? '+' : ''}${fmt(n)}`;

const COLUMNS: Record<View, Column[]> = {
  economy: [
    ...RESOURCE_KEYS.map(
      (k): Column => ({
        id: k,
        head: <Icon name={RESOURCE_INFO[k].icon} />,
        title: `${RESOURCE_INFO[k].name} a day${k === 'grain' ? ', after upkeep' : ''}`,
        value: (r) => r.production[k],
        show: (r) => <span className={r.production[k] < 0 ? 'bad' : ''}>{signed(r.production[k])}</span>,
      }),
    ),
    { id: 'stores', head: <Icon name="crate" />, title: 'Resources in store', value: (r) => sum(r.stores) },
    {
      id: 'full',
      head: '% full',
      title: 'How full the stores are',
      value: (r) => pct(sum(r.stores), sum(r.caps)),
      show: (r) => `${pct(sum(r.stores), sum(r.caps))}%`,
    },
    { id: 'upkeep', head: 'Upkeep', title: 'Grain eaten a day by people and troops', value: (r) => r.upkeep },
  ],
  military: [
    { id: 'might', head: <Icon name="attack" />, title: 'Might: the strength of its troops', value: (r) => r.might },
    { id: 'home', head: 'At home', title: 'Troops at home', value: (r) => r.troopsHome },
    { id: 'away', head: 'Away', title: 'Troops on the march', value: (r) => r.troopsAway },
    { id: 'research', head: <Icon name="research" />, title: 'Smithy research levels', value: (r) => r.research },
    { id: 'slain', head: 'Slain', title: 'Enemy troops killed in its battles', value: (r) => r.totals.slain },
    { id: 'lost', head: 'Lost', title: 'Its own troops lost in battle', value: (r) => r.totals.lost },
  ],
  battles: [
    { id: 'won', head: 'Won', title: 'Attacks won', value: (r) => r.totals.attacksWon },
    { id: 'failed', head: 'Failed', title: 'Attacks beaten off', value: (r) => r.totals.attacksLost },
    { id: 'held', head: 'Held', title: 'Defenses held', value: (r) => r.totals.defensesHeld },
    { id: 'broken', head: 'Broken', title: 'Defenses broken', value: (r) => r.totals.defensesLost },
    { id: 'loot', head: 'Loot', title: 'Resources carried off from others', value: (r) => r.totals.lootTaken },
    { id: 'robbed', head: 'Robbed', title: 'Resources lost to raiders', value: (r) => r.totals.lootLost },
    { id: 'taken', head: 'Taken', title: 'Villages captured', value: (r) => r.totals.captured },
  ],
};

const BASE: Column[] = [
  { id: 'villages', head: <Icon name="village" />, title: 'Villages', value: (r) => r.villages },
  { id: 'people', head: <Icon name="population" />, title: 'People', value: (r) => r.people },
];

export function Ledger({ game }: { game: GameState }) {
  const [view, setView] = useState<View>('economy');
  const [sort, setSort] = useState<{ id: string; desc: boolean }>({ id: 'people', desc: true });
  const rows = useMemo(() => game.tribeOrder.filter((id) => game.tribes[id].fallen === undefined).map((id) => ledgerRow(game, id)), [game]);
  const columns = [...BASE, ...COLUMNS[view]];
  const col = columns.find((c) => c.id === sort.id) ?? BASE[1];
  const sorted = [...rows].sort((a, b) => (sort.desc ? col.value(b) - col.value(a) : col.value(a) - col.value(b)));
  const [ref, fit] = useFit<HTMLDivElement>(30, 4);
  const paged = usePaged(sorted, Math.max(1, fit - 1));
  const by = (id: string) => setSort((s) => ({ id, desc: s.id === id ? !s.desc : true }));
  const fallen = game.tribeOrder.length - rows.length;

  return (
    <main className="observer-page">
      <section className="panel ledger">
        <div className="panel-title">
          <h2>Ledger of the clans</h2>
          <span className="muted small">
            {rows.length} standing{fallen > 0 ? `, ${fallen} fallen` : ''} · click a heading to sort, a clan for its details
          </span>
          <div className="seg" role="group" aria-label="Columns">
            {(['economy', 'military', 'battles'] as View[]).map((v) => (
              <button key={v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>
                {v === 'economy' ? 'Economy' : v === 'military' ? 'Military' : 'Battles'}
              </button>
            ))}
          </div>
        </div>
        <div ref={ref} className="fill-body">
          <table className="ledger-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Clan</th>
                <th>Culture</th>
                {columns.map((c) => (
                  <th key={c.id} title={c.title} className={`sortable${sort.id === c.id ? ' sorted' : ''}`} onClick={() => by(c.id)} aria-sort={sort.id === c.id ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
                    {c.head}
                    {sort.id === c.id && <span className="sort-mark">{sort.desc ? '▼' : '▲'}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paged.items.map((r) => (
                <tr key={r.id} className="clickable" onClick={() => openClan(r.id as TribeId)}>
                  <td className="muted">{sorted.indexOf(r) + 1}</td>
                  <td className="clan-cell">
                    <ClanLink owner={r.id} />
                  </td>
                  <td className="muted">
                    <Icon name={CULTURES[game.tribes[r.id].culture].icon} /> {CULTURES[game.tribes[r.id].culture].name}
                  </td>
                  {columns.map((c) => (
                    <td key={c.id}>{c.show ? c.show(r) : fmt(c.value(r))}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pager {...paged} />
      </section>
    </main>
  );
}
