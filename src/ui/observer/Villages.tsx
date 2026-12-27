import { useMemo, useState, type ReactNode } from 'react';
import { RESOURCE_KEYS } from '../../data/resources';
import { defenseOf, offenseOf, ROLE_NAME } from '../../engine/aiPlan';
import { ownedTroops, totalUnits } from '../../engine/army';
import type { GameState, Owner, Village, VillageRole } from '../../engine/types';
import { netProduction, population, storageCaps } from '../../engine/village';
import { fmt } from '../charts/chartUtils';
import { Pager } from '../components/Pager';
import { ClanLink } from '../dossier/Links';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { useObserver } from './store';

/*
 * Every village of the land in one sortable table. A row opens the village's own screen.
 */

interface Row {
  v: Village;
  role: VillageRole | null;
  people: number;
  offense: number;
  defense: number;
  wall: number;
  production: number;
  full: number;
  loyalty: number;
  out: number;
}

type SortKey = 'name' | 'clan' | 'role' | Exclude<keyof Row, 'v' | 'role'>;
const COLUMNS: { id: SortKey; head: ReactNode; title: string }[] = [
  { id: 'people', head: <Icon name="population" />, title: 'People' },
  { id: 'offense', head: <Icon name="attack" />, title: 'Attack troops that call it home, on the march included' },
  { id: 'defense', head: <Icon name="defense" />, title: 'Defenders that call it home' },
  { id: 'wall', head: <Icon name="wall" />, title: 'Wall level' },
  { id: 'production', head: 'An hour', title: 'Resources made an hour, after upkeep' },
  { id: 'full', head: '% full', title: 'How full its stores are' },
  { id: 'loyalty', head: <Icon name="loyalty" />, title: 'Loyalty: at 0 it changes hands' },
  { id: 'out', head: 'Out', title: 'Armies on the march' },
];

const roleOfRow = (game: GameState, v: Village): VillageRole | null =>
  v.owner === 'player' || v.owner === 'barbarian' ? null : (game.tribes[v.owner].ai?.roles[v.id] ?? null);

export function Villages({ game }: { game: GameState }) {
  const enter = useObserver((s) => s.enter);
  const [clan, setClan] = useState<'' | Owner>('');
  const [role, setRole] = useState<'' | VillageRole>('');
  const [text, setText] = useState('');
  const [sort, setSort] = useState<{ id: SortKey; desc: boolean }>({ id: 'people', desc: true });

  const rows = useMemo((): Row[] => {
    const out = new Map<string, number>();
    for (const m of game.movements) if (m.kind === 'raid' || m.kind === 'assault') out.set(m.homeId, (out.get(m.homeId) ?? 0) + 1);
    const q = text.trim().toLowerCase();
    return game.villageOrder
      .map((id) => game.villages[id])
      .filter((v) => !v.oasis && (clan ? v.owner === clan : v.owner !== 'barbarian') && (!q || v.name.toLowerCase().includes(q)))
      .map((v) => ({ v, role: roleOfRow(game, v) }))
      .filter((r) => !role || r.role === role)
      .map(({ v, role: r }) => {
        const troops = ownedTroops(game, v);
        const net = netProduction(game, v);
        const caps = storageCaps(v);
        const sum = (x: Record<(typeof RESOURCE_KEYS)[number], number>) => RESOURCE_KEYS.reduce((s, k) => s + x[k], 0);
        return {
          v,
          role: r,
          people: population(v),
          offense: totalUnits(offenseOf(troops)),
          defense: totalUnits(defenseOf(troops)),
          wall: v.buildings.wall,
          production: sum(net),
          full: Math.round((100 * sum(v.resources)) / Math.max(1, sum(caps))),
          loyalty: Math.floor(v.loyalty),
          out: out.get(v.id) ?? 0,
        };
      });
  }, [game, clan, role, text]);

  const clanName = (o: Owner) => (o === 'barbarian' ? '' : o === 'player' ? '' : game.tribes[o].name);
  const key = (r: Row): string | number => (sort.id === 'name' ? r.v.name : sort.id === 'clan' ? clanName(r.v.owner) : sort.id === 'role' ? (r.role ?? '') : r[sort.id]);
  const sorted = [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const d = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number);
    return (sort.desc ? -d : d) || a.v.name.localeCompare(b.v.name);
  });
  const [ref, fit] = useFit<HTMLDivElement>(30, 4);
  const paged = usePaged(sorted, Math.max(1, fit - 1));
  const by = (id: SortKey) => {
    setSort((s) => ({ id, desc: s.id === id ? !s.desc : !['name', 'clan', 'role'].includes(id) }));
    paged.reset();
  };
  const heading = (id: SortKey, head: ReactNode, title: string) => (
    <th
      key={id}
      title={title}
      className={`sortable${sort.id === id ? ' sorted' : ''}`}
      onClick={() => by(id)}
      aria-sort={sort.id === id ? (sort.desc ? 'descending' : 'ascending') : 'none'}
    >
      {head}
      {sort.id === id && <span className="sort-mark">{sort.desc ? '▼' : '▲'}</span>}
    </th>
  );

  return (
    <main className="observer-page">
      <section className="panel ledger villages-page">
        <div className="panel-title">
          <h2>Villages of the land</h2>
          <span className="muted small">
            {rows.length} village{rows.length === 1 ? '' : 's'} · click one to walk in
          </span>
          <div className="village-filters">
            <select
              value={clan}
              aria-label="Clan"
              onChange={(e) => {
                setClan(e.target.value as '' | Owner);
                paged.reset();
              }}
            >
              <option value="">Every clan</option>
              {game.tribeOrder
                .filter((id) => game.tribes[id].fallen === undefined)
                .map((id) => (
                  <option key={id} value={id}>
                    {game.tribes[id].name}
                  </option>
                ))}
              <option value="barbarian">Barbarians</option>
            </select>
            <select
              value={role}
              aria-label="Role"
              onChange={(e) => {
                setRole(e.target.value as '' | VillageRole);
                paged.reset();
              }}
            >
              <option value="">Every role</option>
              {(Object.keys(ROLE_NAME) as VillageRole[]).map((r) => (
                <option key={r} value={r}>
                  {ROLE_NAME[r]}
                </option>
              ))}
            </select>
            <input
              type="search"
              placeholder="Village…"
              aria-label="Village name"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                paged.reset();
              }}
            />
          </div>
        </div>
        <div ref={ref} className="fill-body">
          <table className="ledger-table">
            <thead>
              <tr>
                {heading('name', 'Village', 'Name')}
                {heading('clan', 'Clan', 'The clan that holds it')}
                {heading('role', 'Role', 'What its clan uses it for')}
                {COLUMNS.map((c) => heading(c.id, c.head, c.title))}
              </tr>
            </thead>
            <tbody>
              {paged.items.map((r) => (
                <tr key={r.v.id} className="clickable" onClick={() => enter(r.v.id)}>
                  <td>
                    <strong>{r.v.name}</strong>
                  </td>
                  <td className="clan-cell">
                    <ClanLink owner={r.v.owner} />
                  </td>
                  <td>{r.role ? <span className={`role-tag ${r.role}`}>{ROLE_NAME[r.role]}</span> : <span className="muted">–</span>}</td>
                  <td>{fmt(r.people)}</td>
                  <td>{fmt(r.offense)}</td>
                  <td>{fmt(r.defense)}</td>
                  <td>{r.wall}</td>
                  <td className={r.production < 0 ? 'bad' : ''}>{fmt(r.production)}</td>
                  <td>{r.full}%</td>
                  <td className={r.loyalty < 100 ? 'bad' : ''}>{r.loyalty}</td>
                  <td>{r.out}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="muted small">No village matches.</p>}
        </div>
        <Pager {...paged} />
      </section>
    </main>
  );
}
