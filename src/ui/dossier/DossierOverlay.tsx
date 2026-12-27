import { useEffect, useState } from 'react';
import { whenText } from '../../engine/calendar';
import { BUILDING_IDS, BUILDINGS } from '../../data/buildings';
import { CULTURES } from '../../data/cultures';
import { FIELD_NAMES } from '../../data/fields';
import { RELICS } from '../../data/relics';
import { RESOURCE_INFO, RESOURCE_KEYS } from '../../data/resources';
import { TRAITS } from '../../data/traits';
import { attitudeLabel, PERSONALITIES } from '../../data/tribes';
import { UNIT_IDS, UNITS } from '../../data/units';
import { totalUnits } from '../../engine/army';
import { attitude, findPact, standing } from '../../engine/diplomacy';
import { villagesOf } from '../../engine/lookup';
import { relicsOf } from '../../engine/realm';
import type { BattleReport, GameState, Movement, Owner, Report, TribeId } from '../../engine/types';
import { knownVillage, type Known, type VillageFacts } from '../../engine/villageFacts';
import { totalsOf } from '../../engine/worldStats';
import { useGame, useGameState } from '../../store/gameStore';
import { LineChart } from '../charts/LineChart';
import { fmt } from '../charts/chartUtils';
import { Help } from '../components/Help';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { TERRAIN_NAME } from '../map/mapDraw';
import { villageKind } from '../map/villageKind';
import { VillagePicture } from '../map/VillagePicture';
import { ClanLink, VillageLink } from './Links';
import { enterVillage, openReportAnywhere, showOnMap, useDossier } from './store';

/*
 * The details window: one village or one clan, opened from any name in the game. It shows only what the
 * viewer may know (see knownVillage): an observer sees everything, a player their own villages in full and
 * the rest as far as scouts and battles have revealed.
 */

export function DossierOverlay() {
  const current = useDossier((s) => s.current);
  const back = useDossier((s) => s.back);
  const goBack = useDossier((s) => s.goBack);
  const close = useDossier((s) => s.close);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close]);
  if (!current) return null;
  return (
    <div className="modal-backdrop dossier-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="modal dossier" role="dialog" aria-modal="true" aria-label="Details">
        <div className="dossier-nav">
          {back.length > 0 && (
            <button className="ghost" onClick={goBack} title="Back">
              <Icon name="back" /> Back
            </button>
          )}
          <span className="spacer" />
          <button className="ghost icon-btn" onClick={close} aria-label="Close" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </div>
        {current.kind === 'village' ? <VillageDossier key={current.id} id={current.id} /> : <ClanDossier key={current.id} owner={current.id} />}
      </div>
    </div>
  );
}

/** "seen day 12" for facts learned earlier, nothing for facts seen as they are. */
function AsOf({ k }: { k: Known<unknown> }) {
  if (!k.known || k.asOf === undefined) return null;
  return <span className="muted small as-of">seen {whenText(k.asOf)}</span>;
}

function Unknown({ what }: { what: string }) {
  return (
    <p className="muted small unknown">
      <Icon name="scout" /> {what} unknown. Send Scouts to find out.
    </p>
  );
}

const VILLAGE_TABS = ['Overview', 'Buildings', 'Troops', 'Battles'] as const;
type VillageTab = (typeof VILLAGE_TABS)[number];

function VillageDossier({ id }: { id: string }) {
  const game = useGameState();
  const [tab, setTab] = useState<VillageTab>('Overview');
  const facts = knownVillage(game, id, game.observer ? 'all' : 'player');
  if (!facts) return <p className="muted">This village is gone.</p>;
  const v = facts.village;
  const setActive = useGame.getState().setActiveVillage;
  const setView = useGame.getState().setView;
  return (
    <div className="dossier-body">
      <header className="dossier-head">
        <div className="dossier-medal">
          {v.relic || v.oasis ? <Icon name={v.relic ? RELICS[v.relic].icon : 'wolf'} size="1.8rem" /> : <VillagePicture game={game} v={v} width="3rem" />}
        </div>
        <div className="dossier-title">
          <h2>{v.name}</h2>
          <p className="small">
            {villageKind(v)} of <ClanLink owner={v.owner} /> · ({v.x}, {v.y}) · {TERRAIN_NAME[facts.terrain]} · <Icon name="population" /> {fmt(facts.population)} people
          </p>
        </div>
        <div className="dossier-actions">
          {game.observer && !v.oasis && (
            <button className="primary" onClick={() => enterVillage(v.id)}>
              <Icon name="village" /> Open village
            </button>
          )}
          {v.owner === 'player' && (
            <button
              onClick={() => {
                useDossier.getState().close();
                setActive(v.id);
                setView('village');
              }}
            >
              Go to village
            </button>
          )}
          <button onClick={() => showOnMap(v.x, v.y)}>
            <Icon name="map" /> Show on map
          </button>
        </div>
      </header>
      <div className="seg dossier-tabs" role="tablist">
        {VILLAGE_TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="dossier-page">
        {tab === 'Overview' && <VillageOverview game={game} facts={facts} />}
        {tab === 'Buildings' && <VillageBuildings facts={facts} />}
        {tab === 'Troops' && <VillageTroops facts={facts} />}
        {tab === 'Battles' && <ReportList game={game} filter={(r) => about(r, v.id)} empty="No reports about this village." />}
      </div>
    </div>
  );
}

function VillageOverview({ game, facts }: { game: GameState; facts: VillageFacts }) {
  const v = facts.village;
  const stores = facts.stores;
  const caps = facts.caps;
  return (
    <div className="dossier-cols">
      <section className="dossier-card">
        <h3>Standing</h3>
        <dl className="facts">
          <dt>Loyalty</dt>
          <dd>{facts.loyalty.known ? <>{facts.loyalty.value} <AsOf k={facts.loyalty} /></> : <span className="muted">unknown</span>}</dd>
          <dt>Wall</dt>
          <dd>{facts.wall.known ? <>level {facts.wall.value} <AsOf k={facts.wall} /></> : <span className="muted">unknown</span>}</dd>
          <dt>People</dt>
          <dd>{fmt(facts.population)}</dd>
          <dt>Troops at home</dt>
          <dd>
            {facts.troops.known ? (
              <>
                {range(totalUnits(facts.troops.value.min), totalUnits(facts.troops.value.max))} <AsOf k={facts.troops} />
              </>
            ) : (
              <span className="muted">unknown</span>
            )}
          </dd>
          <dt>Armies out</dt>
          <dd>{facts.exact ? `${facts.outgoing.length} (${fmt(facts.outgoing.reduce((n, m) => n + totalUnits(m.troops), 0))} troops)` : <span className="muted">unknown</span>}</dd>
        </dl>
        {v.relic && (
          <p className="small relic-note">
            <Icon name={RELICS[v.relic].icon} /> Keeps the <strong>{RELICS[v.relic].name}</strong>: {RELICS[v.relic].effect}.
          </p>
        )}
        {v.oasis && (
          <p className="small">
            <Icon name={RESOURCE_INFO[v.oasis.kind].icon} /> +{Math.round(v.oasis.bonus * 100)}% {RESOURCE_INFO[v.oasis.kind].name} for the village that holds it
            {v.oasis.holder ? (
              <>
                : held by <VillageLink id={v.oasis.holder} />.
              </>
            ) : (
              '; nobody holds it.'
            )}
          </p>
        )}
        {facts.oases.length > 0 && (
          <p className="small">
            Holds {facts.oases.map((o, i) => (
              <span key={o.id}>
                {i > 0 && ', '}
                <VillageLink id={o.id} /> (+{Math.round(o.oasis!.bonus * 100)}% {RESOURCE_INFO[o.oasis!.kind].name})
              </span>
            ))}
            .
          </p>
        )}
        <h3>Traits</h3>
        {facts.traits.known ? (
          facts.traits.value.list.length ? (
            <ul className="trait-chips">
              {facts.traits.value.list.map((t) => (
                <li key={t} className={TRAITS[t].kind} title={TRAITS[t].effect}>
                  <Icon name={TRAITS[t].icon} /> {TRAITS[t].name}
                </li>
              ))}
              {!facts.traits.value.complete && <li className="muted">maybe more</li>}
            </ul>
          ) : (
            <p className="muted small">{facts.traits.value.complete ? 'None: a plain village.' : 'None found yet.'}</p>
          )
        ) : (
          <Unknown what="Weaknesses and strengths" />
        )}
      </section>
      <section className="dossier-card">
        <h3>Economy</h3>
        {facts.production.known ? (
          <table className="econ-table">
            <thead>
              <tr>
                <th />
                <th>an hour</th>
                <th>in store</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {RESOURCE_KEYS.map((k) => {
                const have = stores.known ? stores.value[k] : 0;
                const cap = caps.known ? caps.value[k] : 1;
                const net = facts.production.known ? facts.production.value[k] : 0;
                return (
                  <tr key={k}>
                    <th>
                      <Icon name={RESOURCE_INFO[k].icon} /> {RESOURCE_INFO[k].name}
                    </th>
                    <td className={net < 0 ? 'bad' : ''}>
                      {net >= 0 ? '+' : ''}
                      {fmt(net)}
                    </td>
                    <td>{fmt(have)}</td>
                    <td className="fill-cell">
                      <span className="fill-bar" title={`${fmt(have)} of ${fmt(cap)}`}>
                        <i style={{ width: `${Math.min(100, (100 * have) / Math.max(1, cap))}%` }} />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : stores.known ? (
          <>
            <div className="cost loot big">
              {RESOURCE_KEYS.map((k) => (
                <span key={k}>
                  <Icon name={RESOURCE_INFO[k].icon} /> {fmt(stores.value[k])}
                </span>
              ))}
            </div>
            <p className="muted small">
              In store, <AsOf k={stores} />. What it makes an hour is its own secret.
            </p>
          </>
        ) : v.oasis || v.owner === 'barbarian' ? (
          <p className="muted small">{v.oasis ? 'Wild land: nothing is farmed here.' : 'Barbarians farm only for themselves; raids show what they keep.'}</p>
        ) : (
          <Unknown what="Stores and production" />
        )}
        {facts.research.known && Object.keys(facts.research.value).length > 0 && (
          <>
            <h3>Research of its clan</h3>
            <ul className="research-chips">
              {UNIT_IDS.filter((u) => (facts.research.known ? (facts.research.value[u] ?? 0) : 0) > 0).map((u) => (
                <li key={u} title={UNITS[u].name}>
                  <Icon name={UNITS[u].icon} /> {facts.research.known ? facts.research.value[u] : 0}
                </li>
              ))}
            </ul>
          </>
        )}
        {!facts.exact && game.intel[v.id] && <p className="muted small">What you know comes from your scouts and battles.</p>}
        <RecentBattles game={game} filter={(r) => about(r, v.id)} />
      </section>
    </div>
  );
}

const range = (a: number, b: number) => (a === b ? fmt(a) : `${fmt(a)}–${fmt(b)}`);

function VillageBuildings({ facts }: { facts: VillageFacts }) {
  const v = facts.village;
  if (v.oasis) return <p className="muted">Wild land, home to beasts. Nothing is built here.</p>;
  const b = facts.buildings;
  return (
    <div className="dossier-cols">
      <section className="dossier-card">
        <h3>
          Buildings <AsOf k={b} />
        </h3>
        {b.known ? (
          <ul className="level-grid">
            {BUILDING_IDS.filter((id) => (b.value[id] ?? 0) > 0 || facts.exact).map((id) => (
              <li key={id} className={(b.value[id] ?? 0) > 0 ? '' : 'none'}>
                <Icon name={id} /> <span>{BUILDINGS[id].name}</span>
                <strong>{b.value[id] ?? '–'}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <Unknown what="Its buildings are" />
        )}
      </section>
      <section className="dossier-card">
        <h3>Fields</h3>
        {facts.fields.known ? (
          <ul className="level-grid">
            {RESOURCE_KEYS.map((k) => (
              <li key={k}>
                <Icon name={RESOURCE_INFO[k].icon} /> <span>{FIELD_NAMES[k]}</span>
                <strong>{facts.fields.known ? facts.fields.value[k] : 0}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Its fields cannot be counted from outside the walls.</p>
        )}
      </section>
    </div>
  );
}

function MovementRow({ m, dir }: { m: Movement; dir: 'out' | 'in' }) {
  const other = dir === 'out' ? m.toId : m.homeId;
  const verb = m.kind === 'return' ? 'returning' : m.kind === 'trade' ? 'goods' : m.kind;
  return (
    <li>
      <Icon name={m.kind === 'return' ? 'back' : m.kind === 'reinforce' ? 'reinforce' : m.kind === 'trade' ? 'trade' : m.kind} />
      <span className="mv-what">
        {verb} {dir === 'out' ? 'to' : 'from'} <VillageLink id={other} />
      </span>
      <span className="muted small">{fmt(totalUnits(m.troops))} troops</span>
      <span className="muted small">{whenText(m.arriveAt)}</span>
    </li>
  );
}

function VillageTroops({ facts }: { facts: VillageFacts }) {
  const t = facts.troops;
  const [refOut, rowsOut] = useFit<HTMLUListElement>(30, 2);
  const out = usePaged(facts.outgoing, rowsOut);
  const [refIn, rowsIn] = useFit<HTMLUListElement>(30, 2);
  const inc = usePaged(facts.incoming, rowsIn);
  const ids = t.known ? UNIT_IDS.filter((u) => t.value.max[u] > 0) : [];
  return (
    <div className="dossier-troops">
      <section className="dossier-card">
        <h3>
          At home <AsOf k={t} />
        </h3>
        {!t.known ? (
          <Unknown what="Its garrison is" />
        ) : ids.length === 0 ? (
          <p className="muted small">No troops.</p>
        ) : (
          <table className="unit-table big centered">
            <thead>
              <tr>
                {ids.map((u) => (
                  <th key={u}>
                    <Help to={`unit:${u}`} label={`${UNITS[u].name}: open in the wiki`}>
                      <Icon name={UNITS[u].icon} />
                    </Help>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                {ids.map((u) => (
                  <td key={u}>{range(t.value.min[u], t.value.max[u])}</td>
                ))}
              </tr>
            </tbody>
          </table>
        )}
      </section>
      <div className="dossier-cols">
        <section className="dossier-card">
          <h3>Armies out</h3>
          {facts.exact ? (
            <>
              <ul ref={refOut} className="mv-list">
                {facts.outgoing.length === 0 && <li className="muted small empty">None.</li>}
                {out.items.map((m) => (
                  <MovementRow key={m.id} m={m} dir="out" />
                ))}
              </ul>
              <Pager {...out} />
            </>
          ) : (
            <p className="muted small">You cannot see armies leaving someone else's village.</p>
          )}
        </section>
        <section className="dossier-card">
          <h3>Coming here</h3>
          <ul ref={refIn} className="mv-list">
            {facts.incoming.length === 0 && <li className="muted small empty">{facts.exact ? 'None.' : 'None of yours.'}</li>}
            {inc.items.map((m) => (
              <MovementRow key={m.id} m={m} dir="in" />
            ))}
          </ul>
          <Pager {...inc} />
        </section>
      </div>
    </div>
  );
}

/** Does a report concern this village? */
const about = (r: Report, id: string) => (r.kind === 'scout' ? r.targetVillageId === id || r.attackerVillageId === id : r.defenderVillageId === id || r.attackerVillageId === id);

/** Every report about one village: the Battles tab of an observed village screen. */
export function VillageReports({ game, id }: { game: GameState; id: string }) {
  return <ReportList game={game} filter={(r) => about(r, id)} empty="No reports about this village yet." />;
}

/** Reports matching a filter, newest first; click one to read it. */
function ReportList({ game, filter, empty }: { game: GameState; filter: (r: Report) => boolean; empty: string }) {
  const list = game.reports.filter(filter).reverse();
  const [ref, rows] = useFit<HTMLUListElement>(34, 3);
  const paged = usePaged(list, rows);
  return (
    <section className="dossier-card fill">
      <ul ref={ref} className="dossier-reports">
        {list.length === 0 && <li className="muted small empty">{empty}</li>}
        {paged.items.map((r) => (
          <li key={r.id} className="clickable" onClick={() => openReportAnywhere(r.id)} title="Read the report">
            <span className="muted small">{whenText(r.at)}</span>
            {r.kind === 'scout' ? (
              <>
                <Icon name="scout" />
                <span>
                  Scouts from <VillageLink id={r.attackerVillageId} /> at <VillageLink id={r.targetVillageId} />
                </span>
                <span className={r.seen ? 'good small' : 'bad small'}>{r.seen ? 'seen' : 'caught'}</span>
              </>
            ) : (
              <BattleLine r={r} />
            )}
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </section>
  );
}

function BattleLine({ r }: { r: BattleReport }) {
  const loot = RESOURCE_KEYS.reduce((n, k) => n + r.loot[k], 0);
  // Green or red only from the player's side; others' battles stay neutral.
  const mine = r.attackerOwner === 'player' ? r.attackerWon : r.defenderOwner === 'player' ? !r.attackerWon : undefined;
  const tone = mine === undefined ? 'muted small' : mine ? 'good small' : 'bad small';
  const result = r.captured ? 'captured' : r.attackerWon ? (r.mission === 'raid' ? 'raiders won' : 'stormed') : 'held';
  return (
    <>
      <Icon name={r.mission === 'raid' ? 'raid' : 'assault'} />
      <span>
        <VillageLink id={r.attackerVillageId} /> {r.mission === 'raid' ? 'raided' : 'assaulted'} <VillageLink id={r.defenderVillageId} />
      </span>
      <span className={tone}>
        {result}
        {loot > 0 && ` · ${fmt(loot)} loot`}
      </span>
    </>
  );
}

const CLAN_TABS = ['Overview', 'Villages', 'History', 'Battles'] as const;
type ClanTab = (typeof CLAN_TABS)[number];

function ClanDossier({ owner }: { owner: Owner }) {
  const game = useGameState();
  const [tab, setTab] = useState<ClanTab>('Overview');
  if (owner === 'player' || owner === 'barbarian' || !game.tribes[owner]) return <p className="muted">Nothing more to tell.</p>;
  const id = owner as TribeId;
  const t = game.tribes[id];
  const st = standing(game, id);
  const tabs = CLAN_TABS.filter((x) => game.observer || (x !== 'History' && x !== 'Battles') || (x === 'Battles' && game.reports.some((r) => r.kind === 'battle' && (r.attackerOwner === id || r.defenderOwner === id))));
  return (
    <div className="dossier-body">
      <header className="dossier-head">
        <div className="dossier-medal" style={{ background: t.color }}>
          <Icon name={CULTURES[t.culture].icon} size="1.8rem" />
        </div>
        <div className="dossier-title">
          <h2>{t.name}</h2>
          <p className="small">
            {CULTURES[t.culture].name} <Help to={`culture:${t.culture}`} /> · {PERSONALITIES[t.personality].name} <Help to={`nature:${t.personality}`} /> · led by{' '}
            {t.chieftain}
            {t.fallen !== undefined && <span className="bad"> · fell on {whenText(t.fallen)}</span>}
          </p>
        </div>
        <div className="dossier-actions">
          {!game.observer && (
            <button
              onClick={() => {
                useDossier.getState().close();
                useGame.getState().setView('tribes');
              }}
            >
              <Icon name="tribes" /> Diplomacy
            </button>
          )}
        </div>
      </header>
      <div className="seg dossier-tabs" role="tablist">
        {tabs.map((x) => (
          <button key={x} role="tab" aria-selected={tab === x} className={tab === x ? 'active' : ''} onClick={() => setTab(x)}>
            {x}
          </button>
        ))}
      </div>
      <div className="dossier-page">
        {tab === 'Overview' && <ClanOverview game={game} id={id} villages={st.villages} people={st.population} might={st.might} />}
        {tab === 'Villages' && <ClanVillages game={game} id={id} />}
        {tab === 'History' && <ClanHistory game={game} id={id} />}
        {tab === 'Battles' && <ReportList game={game} filter={(r) => r.kind === 'battle' && (r.attackerOwner === id || r.defenderOwner === id)} empty="No battles reported." />}
      </div>
    </div>
  );
}

function ClanOverview({ game, id, villages, people, might }: { game: GameState; id: TribeId; villages: number; people: number; might: number }) {
  const t = game.tribes[id];
  const relics = relicsOf(game, id);
  const pacts = game.pacts.filter((p) => p.a === id || p.b === id);
  const tot = totalsOf(game, id);
  const vs = villagesOf(game, id);
  const production = game.observer
    ? vs.reduce((n, v) => {
        const f = knownVillage(game, v.id, 'all');
        return n + (f?.production.known ? RESOURCE_KEYS.reduce((a, k) => a + Math.max(0, f.production.known ? f.production.value[k] : 0), 0) : 0);
      }, 0)
    : null;
  const pact = !game.observer ? findPact(game, 'player', id) : undefined;
  return (
    <div className="dossier-cols">
      <section className="dossier-card">
        <h3>Strength</h3>
        <div className="clan-stats big">
          <span title="Villages">
            <Icon name="village" /> {villages}
          </span>
          <span title="People">
            <Icon name="population" /> {fmt(people)}
          </span>
          <span title="Might: the strength of its troops">
            <Icon name="attack" /> {fmt(might)}
          </span>
          {production !== null && (
            <span title="Resources made an hour">
              <Icon name="grain" /> {fmt(production)}/day
            </span>
          )}
        </div>
        <h3>Relations</h3>
        {!game.observer && (
          <p className="small">
            Towards you: {pact ? <span className="good">pact until {whenText(pact.until)}</span> : <span>{attitudeLabel(attitude(t, 'player'))}</span>}
          </p>
        )}
        <p className="small">
          Alliance: {t.alliance ? <ClanLink owner={t.alliance} /> : 'none'}
        </p>
        <p className="small">
          Pacts:{' '}
          {pacts.length
            ? pacts.map((p, i) => (
                <span key={`${p.a}${p.b}`}>
                  {i > 0 && ', '}
                  <ClanLink owner={p.a === id ? p.b : p.a} /> (to {whenText(p.until)})
                </span>
              ))
            : 'none'}
        </p>
        {game.observer && <ClanResearch game={game} id={id} />}
        <p className="small">
          Relics:{' '}
          {relics.length
            ? relics.map((r) => (
                <span key={r} className="relic-chip">
                  <Icon name={RELICS[r].icon} /> {RELICS[r].name}
                </span>
              ))
            : 'none'}
        </p>
      </section>
      {game.observer ? (
        <section className="dossier-card">
          <h3>Battles</h3>
          <dl className="facts">
            <dt>Attacks won / lost</dt>
            <dd>
              {fmt(tot.attacksWon)} / {fmt(tot.attacksLost)}
            </dd>
            <dt>Defenses held / lost</dt>
            <dd>
              {fmt(tot.defensesHeld)} / {fmt(tot.defensesLost)}
            </dd>
            <dt>Loot taken / lost</dt>
            <dd>
              {fmt(tot.lootTaken)} / {fmt(tot.lootLost)}
            </dd>
            <dt>Troops slain / lost</dt>
            <dd>
              {fmt(tot.slain)} / {fmt(tot.lost)}
            </dd>
            <dt>Villages taken / lost</dt>
            <dd>
              {fmt(tot.captured)} / {fmt(tot.villagesLost)}
            </dd>
          </dl>
          <RecentBattles game={game} filter={(r) => r.kind === 'battle' && (r.attackerOwner === id || r.defenderOwner === id)} />
        </section>
      ) : (
        <section className="dossier-card">
          <h3>What you know</h3>
          <p className="small">
            Its villages, people and might are known to all. Its stores, troops and buildings you learn village by village, from your scouts and battles.
          </p>
          <p className="small">
            Scouted: {villagesOf(game, id).filter((v) => game.intel[v.id]).length} of {villagesOf(game, id).length} villages.
          </p>
          <RecentBattles game={game} filter={(r) => r.kind === 'battle' && (r.attackerOwner === id || r.defenderOwner === id)} />
        </section>
      )}
    </div>
  );
}

function ClanVillages({ game, id }: { game: GameState; id: TribeId }) {
  const vs = [...villagesOf(game, id)];
  const [ref, rows] = useFit<HTMLDivElement>(30, 4);
  const paged = usePaged(vs, rows - 1);
  return (
    <section className="dossier-card fill">
      <div ref={ref} className="fill-body">
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Village</th>
              <th>Place</th>
              <th title="People">
                <Icon name="population" />
              </th>
              {game.observer && (
                <>
                  <th title="Troops at home">
                    <Icon name="defense" />
                  </th>
                  <th title="Wall">
                    <Icon name="wall" />
                  </th>
                  <th title="Resources in store">
                    <Icon name="crate" />
                  </th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {paged.items.map((v) => {
              const f = knownVillage(game, v.id, game.observer ? 'all' : 'player')!;
              return (
                <tr key={v.id}>
                  <td>
                    <VillageLink id={v.id} />
                  </td>
                  <td className="muted">
                    ({v.x}, {v.y})
                  </td>
                  <td>{fmt(f.population)}</td>
                  {game.observer && (
                    <>
                      <td>{fmt(totalUnits(v.troops))}</td>
                      <td>{v.buildings.wall}</td>
                      <td>{fmt(RESOURCE_KEYS.reduce((n, k) => n + v.resources[k], 0))}</td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager {...paged} />
    </section>
  );
}

function ClanHistory({ game, id }: { game: GameState; id: TribeId }) {
  const hist = game.clanHistory?.[id] ?? [];
  if (hist.length < 2) return <p className="muted">History builds up every 5 game hours. Come back a little later.</p>;
  const series = (label: string, pick: (p: (typeof hist)[number]) => number) => [{ id: label, label, points: hist.map((p) => ({ at: p.at, value: pick(p) })) }];
  return (
    <div className="dossier-charts">
      <LineChart unit="people" caption={<><Icon name="population" /> People</>} series={series('People', (p) => p.people)} />
      <LineChart unit="troops" caption={<><Icon name="spears" /> Army</>} series={series('Army', (p) => p.army)} />
      <LineChart
        unit="resources an hour"
        caption={<><Icon name="grain" /> Production an hour</>}
        series={series('Production', (p) => RESOURCE_KEYS.reduce((n, k) => n + Math.max(0, p.production[k]), 0))}
      />
      <LineChart unit="resources" caption={<><Icon name="crate" /> In store</>} series={series('Stores', (p) => RESOURCE_KEYS.reduce((n, k) => n + p.stores[k], 0))} />
    </div>
  );
}

/** The last few reports matching a filter, as plain lines (the Battles tab has them all). */
function RecentBattles({ game, filter }: { game: GameState; filter: (r: Report) => boolean }) {
  const list = game.reports.filter(filter).slice(-4).reverse();
  if (!list.length) return null;
  return (
    <>
      <h3>Latest battles</h3>
      <ul className="dossier-reports recent">
        {list.map((r) => (
          <li key={r.id} className="clickable" onClick={() => openReportAnywhere(r.id)} title="Read the report">
            <span className="muted small">{whenText(r.at)}</span>
            {r.kind === 'scout' ? (
              <>
                <Icon name="scout" />
                <span>
                  Scouts at <VillageLink id={r.targetVillageId} />
                </span>
                <span className={r.seen ? 'good small' : 'bad small'}>{r.seen ? 'seen' : 'caught'}</span>
              </>
            ) : (
              <BattleLine r={r} />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** A clan's Smithy research, unit by unit. */
function ClanResearch({ game, id }: { game: GameState; id: TribeId }) {
  const levels = game.research[id]?.levels ?? {};
  const done = UNIT_IDS.filter((u) => (levels[u] ?? 0) > 0);
  return (
    <>
      <h3>Research</h3>
      {done.length ? (
        <ul className="research-chips">
          {done.map((u) => (
            <li key={u} title={UNITS[u].name}>
              <Icon name={UNITS[u].icon} /> {levels[u]}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Nothing researched yet.</p>
      )}
    </>
  );
}
