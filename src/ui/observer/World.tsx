import { whenText } from '../../engine/calendar';
import { useMemo } from 'react';
import { RESOURCE_INFO, RESOURCE_KEYS, zeroResources, type ResourceKey } from '../../data/resources';
import { ownedTroops, totalUnits } from '../../engine/army';
import type { GameState } from '../../engine/types';
import { netProduction, population, storageCaps } from '../../engine/village';
import { ledgerRow, stockDays, type LedgerRow } from '../../engine/worldStats';
import { ClanLink } from '../dossier/Links';
import { LineChart } from '../charts/LineChart';
import { fmt } from '../charts/chartUtils';
import { Icon } from '../icons/Icon';

/*
 * The land as a whole: how many people and troops, what is made and kept of each resource, which one is
 * scarcest (fewest hours of output in store), and how much fighting and plunder there is over time.
 */

function worldNow(game: GameState) {
  let people = 0;
  let army = 0;
  let clanVillages = 0;
  let barbarians = 0;
  let oases = 0;
  let held = 0;
  let shrinesHeld = 0;
  const production = zeroResources();
  const stores = zeroResources();
  const caps = zeroResources();
  for (const id of game.villageOrder) {
    const v = game.villages[id];
    if (v.oasis) {
      oases += 1;
      if (v.oasis.holder) held += 1;
      continue;
    }
    if (v.owner === 'barbarian') {
      if (v.relic) continue;
      barbarians += 1;
      continue;
    }
    clanVillages += 1;
    if (v.relic) shrinesHeld += 1;
    people += population(v);
    army += totalUnits(ownedTroops(game, v));
    const net = netProduction(game, v);
    const cap = storageCaps(v);
    for (const k of RESOURCE_KEYS) {
      production[k] += net[k];
      stores[k] += v.resources[k];
      caps[k] += cap[k];
    }
  }
  const shrines = game.villageOrder.filter((id) => game.villages[id].relic).length;
  return { people, army, clanVillages, barbarians, oases, held, shrines, shrinesHeld, production, stores, caps };
}

export function World({ game }: { game: GameState }) {
  const w = useMemo(() => worldNow(game), [game]);
  const days = stockDays(w.production, w.stores);
  const scarce = RESOURCE_KEYS.reduce<ResourceKey>((a, k) => (days[k] < days[a] ? k : a), 'timber');
  const hist = game.worldHistory ?? [];
  const clans = game.tribeOrder.filter((id) => game.tribes[id].fallen === undefined).length;
  const battlesNow = game.reports.filter((r) => r.kind === 'battle' && r.at >= game.time - 5).length;
  return (
    <main className="observer-page world-page">
      <section className="panel world-now">
        <div className="panel-title">
          <h2>The land today</h2>
          <span className="muted small">{whenText(game.time)}</span>
        </div>
        <ul className="world-tiles">
          <li>
            <Icon name="population" />
            <strong>{fmt(w.people)}</strong>
            <span>people</span>
          </li>
          <li>
            <Icon name="spears" />
            <strong>{fmt(w.army)}</strong>
            <span>troops</span>
          </li>
          <li>
            <Icon name="tribes" />
            <strong>{clans}</strong>
            <span>clans in {fmt(w.clanVillages)} villages</span>
          </li>
          <li>
            <Icon name="village" />
            <strong>{fmt(w.barbarians)}</strong>
            <span>barbarian villages left</span>
          </li>
          <li>
            <Icon name="wolf" />
            <strong>
              {w.held} / {w.oases}
            </strong>
            <span>oases held</span>
          </li>
          <li>
            <Icon name="relic" />
            <strong>
              {w.shrinesHeld} / {w.shrines}
            </strong>
            <span>relics held</span>
          </li>
          <li>
            <Icon name="assault" />
            <strong>{battlesNow}</strong>
            <span>battles in 5 hours</span>
          </li>
        </ul>
        <h3>Resources</h3>
        <table className="econ-table world-res">
          <thead>
            <tr>
              <th />
              <th title="Made an hour across the land (grain after upkeep)">an hour</th>
              <th>in store</th>
              <th title="How full the land's stores are">full</th>
              <th title="Hours of output kept in store: few means it is spent as fast as it is made">hours kept</th>
            </tr>
          </thead>
          <tbody>
            {RESOURCE_KEYS.map((k) => (
              <tr key={k} className={k === scarce ? 'scarce' : ''}>
                <th>
                  <Icon name={RESOURCE_INFO[k].icon} /> {RESOURCE_INFO[k].name}
                  {k === scarce && <span className="tag">scarcest</span>}
                </th>
                <td className={w.production[k] < 0 ? 'bad' : ''}>
                  {w.production[k] >= 0 ? '+' : ''}
                  {fmt(w.production[k])}
                </td>
                <td>{fmt(w.stores[k])}</td>
                <td className="fill-cell">
                  <span className="fill-bar" title={`${fmt(w.stores[k])} of ${fmt(w.caps[k])}`}>
                    <i style={{ width: `${Math.min(100, (100 * w.stores[k]) / Math.max(1, w.caps[k]))}%` }} />
                  </span>
                </td>
                <td>{w.production[k] > 0 ? days[k].toFixed(1) : 'none'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          {w.production.grain < 0
            ? 'The land eats more grain than it grows: armies will starve and desert unless the farms catch up.'
            : `The land grows ${fmt(w.production.grain)} more grain an hour than it eats.`}{' '}
          The scarcest resource is the one with the fewest hours of output in store.
        </p>
        <Leaders game={game} />
      </section>
      <section className="panel world-history">
        {hist.length < 2 ? (
          <p className="muted">History builds up every 5 game hours. Let a few hours pass.</p>
        ) : (
          <div className="world-charts">
            <LineChart unit="battles" caption={<><Icon name="assault" /> Battles every 5 hours</>} series={[{ id: 'b', label: 'Battles', points: hist.map((p) => ({ at: p.at, value: p.battles })) }]} />
            <LineChart unit="resources" caption={<><Icon name="raid" /> Loot every 5 hours</>} series={[{ id: 'l', label: 'Loot', points: hist.map((p) => ({ at: p.at, value: p.loot })) }]} />
            <LineChart unit="people" caption={<><Icon name="population" /> People in the land</>} series={[{ id: 'p', label: 'People', points: hist.map((p) => ({ at: p.at, value: p.people })) }]} />
            <LineChart unit="troops" caption={<><Icon name="spears" /> Troops in the land</>} series={[{ id: 'a', label: 'Troops', points: hist.map((p) => ({ at: p.at, value: p.army })) }]} />
          </div>
        )}
      </section>
    </main>
  );
}

const add = (r: Record<string, number>) => Object.values(r).reduce((n, x) => n + Math.max(0, x), 0);
const LEADS: { label: string; icon: string; value: (r: LedgerRow) => number; unit: string }[] = [
  { label: 'Most people', icon: 'population', value: (r) => r.people, unit: 'people' },
  { label: 'Largest army', icon: 'spears', value: (r) => r.troopsHome + r.troopsAway, unit: 'troops' },
  { label: 'Most made', icon: 'hourglass', value: (r) => add(r.production), unit: 'an hour' },
  { label: 'Richest', icon: 'crate', value: (r) => add(r.stores), unit: 'in store' },
  { label: 'Best raider', icon: 'raid', value: (r) => r.totals.lootTaken, unit: 'looted' },
  { label: 'Conqueror', icon: 'noble', value: (r) => r.totals.captured, unit: 'villages taken' },
];

/** Which clan leads in what. */
function Leaders({ game }: { game: GameState }) {
  const rows = useMemo(() => game.tribeOrder.filter((id) => game.tribes[id].fallen === undefined).map((id) => ledgerRow(game, id)), [game]);
  if (!rows.length) return null;
  return (
    <>
      <h3>Leaders</h3>
      <table className="econ-table leaders">
        <tbody>
          {LEADS.map((l) => {
            const best = rows.reduce((a, b) => (l.value(b) > l.value(a) ? b : a));
            return (
              <tr key={l.label}>
                <th>
                  <Icon name={l.icon} /> {l.label}
                </th>
                <td className="leader-clan">{l.value(best) > 0 ? <ClanLink owner={best.id} /> : <span className="muted">nobody yet</span>}</td>
                <td>
                  {fmt(l.value(best))} <span className="muted small">{l.unit}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
