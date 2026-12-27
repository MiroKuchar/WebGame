import { useEffect, useMemo } from 'react';
import { clockOf, dayOf, whenText } from '../../engine/calendar';
import { CULTURES } from '../../data/cultures';
import { RELICS } from '../../data/relics';
import { PERSONALITIES } from '../../data/tribes';
import { UNIT_IDS } from '../../data/units';
import { totalUnits } from '../../engine/army';
import { ownerName, rankings, standing, villagesOf } from '../../engine/diplomacy';
import type { NewsItem } from '../../engine/news';
import { relicsOf } from '../../engine/realm';
import type { GameState, Owner, TribeId } from '../../engine/types';
import { villageAt } from '../../engine/world';
import { useGame, useGameState } from '../../store/gameStore';
import { useWiki } from '../../wiki/store';
import { fmt } from '../charts/chartUtils';
import { ClockControls } from '../components/ClockControls';
import { Pager } from '../components/Pager';
import { ClanLink, VillageLink } from '../dossier/Links';
import { enterVillage, openVillage } from '../dossier/store';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { WorldMap } from '../map/WorldMap';
import { Charts } from '../observer/Charts';
import { Ledger } from '../observer/Ledger';
import { OVERLAY_INFO, overlayHalo, overlayValues } from '../observer/overlay';
import { OBSERVER_TABS, OVERLAYS, syncObserver, useObserver, type ObserverTab } from '../observer/store';
import { Villages } from '../observer/Villages';
import { VillageScreen } from '../observer/VillageScreen';
import { World } from '../observer/World';
import { ReportsView } from './ReportsView';

const isClan = (o: Owner): o is TribeId => o !== 'player' && o !== 'barbarian';

const TAB_LABEL: Record<ObserverTab, string> = { map: 'Map', villages: 'Villages', ledger: 'Ledger', charts: 'Charts', reports: 'Reports', world: 'World' };

/**
 * Observer mode: a world of AI clans, watched rather than played. Six screens: the map (with overlays,
 * standings, the followed clan and the news), every village (each opens its own screen), the ledger of every clan, charts over time, every battle's
 * report, and the land as a whole. Any village or clan name opens its details. Nothing here changes the world.
 */
export function ObserverView() {
  const game = useGameState();
  const quit = useGame((s) => s.quitToMenu);
  const openWiki = useWiki((s) => s.openWiki);
  const tab = useObserver((s) => s.tab);
  const setTab = useObserver((s) => s.setTab);
  const inside = useObserver((s) => (s.villageId ? game.villages[s.villageId] : undefined));

  // H opens the wiki and 1–6 switch screens.
  useEffect(() => {
    syncObserver(game.gameId, game.tribeOrder.length);
    // Only when a new world opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.gameId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || typing) return;
      if (document.querySelector('.modal-backdrop')) return;
      if (e.key.toLowerCase() === 'h') openWiki('topic:observer');
      const n = Number(e.key);
      if (n >= 1 && n <= OBSERVER_TABS.length) setTab(OBSERVER_TABS[n - 1]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openWiki, setTab]);

  return (
    <div className="app observer">
      <header className="topbar on-wood">
        <button className="ghost observer-leave" onClick={quit} title="Leave and go back to the main menu">
          <Icon name="back" /> <span>Leave</span>
        </button>
        <div className="observer-title">
          <Icon name="eye" />
          <strong>Observing</strong>
          <span className="muted small">{game.tribeOrder.filter((id) => game.tribes[id].fallen === undefined).length} clans</span>
        </div>
        <nav className="tabs">
          {OBSERVER_TABS.map((t, i) => (
            <button key={t} className={tab === t ? 'tab active' : 'tab'} onClick={() => setTab(t)} title={`Shortcut: ${i + 1}`}>
              {TAB_LABEL[t]}
            </button>
          ))}
        </nav>
        {game.outcome?.by && (
          <span className="observer-winner">
            <Icon name="trophy" /> {ownerName(game, game.outcome.by)} won on {whenText(game.outcome.at)}
          </span>
        )}
        <span className="spacer" />
        <button className="ghost icon-btn" onClick={() => openWiki('topic:observer')} title="About observer mode (H opens the wiki)" aria-label="About observer mode">
          <Icon name="wiki" />
        </button>
        <ClockControls />
      </header>
      {tab === 'map' && <MapPage game={game} />}
      {tab === 'villages' && (inside ? <VillageScreen game={game} village={inside} /> : <Villages game={game} />)}
      {tab === 'ledger' && <Ledger game={game} />}
      {tab === 'charts' && <Charts game={game} />}
      {tab === 'reports' && <ReportsView />}
      {tab === 'world' && <World game={game} />}
    </div>
  );
}

function MapPage({ game }: { game: GameState }) {
  const followed = useObserver((s) => s.followed);
  const selection = useObserver((s) => s.selection);
  const focus = useObserver((s) => s.focus);
  const overlay = useObserver((s) => s.overlay);
  const setOverlay = useObserver((s) => s.setOverlay);
  const follow = useObserver((s) => s.follow);
  const select = useObserver((s) => s.select);
  const followedAlive = followed && game.tribes[followed] && game.tribes[followed].fallen === undefined ? followed : null;
  const home = followedAlive ? villagesOf(game, followedAlive)[0] : undefined;
  const ov = useMemo(() => overlayValues(game, overlay), [game, overlay]);
  const halo = useMemo(() => overlayHalo(ov.values, ov.max, overlay), [ov, overlay]);
  const info = OVERLAY_INFO[overlay];

  return (
    <main className="observer-main">
      <div className="observer-map">
        <div className="overlay-bar">
          <span className="muted small">Overlay</span>
          <div className="seg" role="group" aria-label="Map overlay">
            {OVERLAYS.map((o) => (
              <button key={o} className={overlay === o ? 'active' : ''} onClick={() => setOverlay(o)} title={OVERLAY_INFO[o].help}>
                <Icon name={OVERLAY_INFO[o].icon} /> {OVERLAY_INFO[o].label}
              </button>
            ))}
          </div>
          {overlay !== 'none' && (
            <span className="overlay-legend small">
              <i style={{ background: info.color }} />
              {ov.max > 0 ? (
                <>
                  bigger halo, more {info.unit} · most: {ov.top && <VillageLink id={ov.top} />} {fmt(ov.max)}
                </>
              ) : (
                <>nothing to show yet</>
              )}
            </span>
          )}
        </div>
        <WorldMap
          game={game}
          home={home ?? null}
          homeLabel="Centre on the followed clan"
          selection={selection}
          focus={focus}
          halo={halo}
          onSelect={(tile) => {
            select(tile);
            const v = tile ? villageAt(game, tile.x, tile.y) : undefined;
            if (v && isClan(v.owner)) useObserver.setState({ followed: v.owner });
          }}
          onOpen={(tile) => {
            const v = villageAt(game, tile.x, tile.y);
            if (v) enterVillage(v.id);
          }}
          hint="Click a village to follow its clan, double-click to walk in. Drag to move, scroll to zoom."
          showYou={false}
        />
      </div>
      <aside className="observer-side">
        <Standings game={game} followed={followedAlive} onFollow={follow} />
        <Selected game={game} />
        {followedAlive && <ClanCard game={game} id={followedAlive} onClose={() => follow(null)} />}
        <NewsFeed game={game} />
      </aside>
    </main>
  );
}

/** The selected village, one click from its details. */
function Selected({ game }: { game: GameState }) {
  const selection = useObserver((s) => s.selection);
  const v = selection ? villageAt(game, selection.x, selection.y) : undefined;
  if (!v) return null;
  return (
    <section className="panel selected-card">
      <div className="panel-title">
        <h2>
          <VillageLink id={v.id} />
        </h2>
        <span className="card-actions">
          {!v.oasis && (
            <button className="primary" onClick={() => enterVillage(v.id)}>
              <Icon name="village" /> Open
            </button>
          )}
          <button onClick={() => openVillage(v.id)}>
            <Icon name="eye" /> Details
          </button>
        </span>
      </div>
      <p className="small">
        <ClanLink owner={v.owner} /> · ({v.x}, {v.y}) · <Icon name="defense" /> {fmt(totalUnits(v.troops))} at home
      </p>
    </section>
  );
}

/** The clans by score; click one to follow it. */
function Standings({ game, followed, onFollow }: { game: GameState; followed: TribeId | null; onFollow: (id: TribeId) => void }) {
  const rows = useMemo(() => rankings(game).filter((r) => isClan(r.owner) && game.tribes[r.owner as TribeId].fallen === undefined), [game]);
  // The header row takes one row's room.
  const [ref, fit] = useFit<HTMLDivElement>(30, 4);
  const paged = usePaged(rows, fit - 1);
  return (
    <section className="panel standings">
      <div className="panel-title">
        <h2>Standings</h2>
        <span className="muted small">click a clan to follow it</span>
      </div>
      <div ref={ref} className="standings-body">
        <table className="standings-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Clan</th>
              <th title="Villages">
                <Icon name="village" />
              </th>
              <th title="People">
                <Icon name="population" />
              </th>
              <th title="Might: the strength of its troops">
                <Icon name="attack" />
              </th>
            </tr>
          </thead>
          <tbody>
            {paged.items.map((r) => {
              const id = r.owner as TribeId;
              const relics = relicsOf(game, id);
              return (
                <tr key={id} className={followed === id ? 'clickable active' : 'clickable'} onClick={() => onFollow(id)}>
                  <td className="muted">{rows.indexOf(r) + 1}</td>
                  <td className="clan-name">
                    <i className="swatch-dot" style={{ background: game.tribes[id].color }} /> {game.tribes[id].name}
                    {relics.map((rel) => (
                      <Icon key={rel} name={RELICS[rel].icon} title={RELICS[rel].name} />
                    ))}
                  </td>
                  <td>{r.villages}</td>
                  <td>{fmt(r.population)}</td>
                  <td>{fmt(r.might)}</td>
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

/** The followed clan at a glance; its name opens the full details. */
function ClanCard({ game, id, onClose }: { game: GameState; id: TribeId; onClose: () => void }) {
  const t = game.tribes[id];
  const vs = villagesOf(game, id);
  const own = new Set(vs.map((v) => v.id));
  const atHome = vs.reduce((n, v) => n + totalUnits(v.troops), 0);
  const marching = game.movements.filter((m) => own.has(m.homeId) && m.kind !== 'trade');
  const inField = marching.reduce((n, m) => n + totalUnits(m.troops), 0);
  const research = game.research[id]?.levels ?? {};
  const researched = UNIT_IDS.reduce((n, u) => n + (research[u] ?? 0), 0);
  const people = standing(game, id).population;
  return (
    <section className="panel clan-card">
      <div className="panel-title">
        <h2>
          <ClanLink owner={id} />
        </h2>
        <button className="ghost icon-btn" onClick={onClose} aria-label="Stop following" title="Stop following">
          <Icon name="close" />
        </button>
      </div>
      <p className="small">
        <Icon name={CULTURES[t.culture].icon} /> {CULTURES[t.culture].name} · {PERSONALITIES[t.personality].name} · led by {t.chieftain}
      </p>
      <div className="clan-stats">
        <span title="Villages">
          <Icon name="village" /> {vs.length}
        </span>
        <span title="Troops at home">
          <Icon name="defense" /> {fmt(atHome)}
        </span>
        <span title="Troops on the march">
          <Icon name="march" /> {fmt(inField)}
        </span>
        <span title="Smithy research levels">
          <Icon name="research" /> {researched}
        </span>
        <span title="People">
          <Icon name="population" /> {fmt(people)}
        </span>
      </div>
      <p className="small clan-villages">
        <span className="muted">Villages:</span>{' '}
        {vs.map((v, i) => (
          <span key={v.id}>
            {i > 0 && ', '}
            <VillageLink id={v.id} />
          </span>
        ))}
      </p>
    </section>
  );
}

const NEWS_ICON: Record<NewsItem['kind'], string> = {
  phase: 'banner',
  capture: 'noble',
  march: 'assault',
  pact: 'tribes',
  pactEnd: 'tribes',
  fallen: 'rot',
  race: 'relic',
  victory: 'trophy',
};

/** The news of the land, newest first. */
function NewsFeed({ game }: { game: GameState }) {
  const news = useObserver((s) => s.news);
  const followed = useObserver((s) => s.followed);
  const onlyFollowed = useObserver((s) => s.onlyFollowed);
  const setOnlyFollowed = useObserver((s) => s.setOnlyFollowed);
  const show = useObserver((s) => s.show);
  const canFilter = !!followed && game.tribes[followed]?.fallen === undefined;
  const list = useMemo(() => [...(onlyFollowed && canFilter ? news.filter((n) => n.owners.includes(followed!)) : news)].reverse(), [news, onlyFollowed, canFilter, followed]);
  const [ref, rows] = useFit<HTMLUListElement>(38, 3);
  const paged = usePaged(list, rows);
  return (
    <section className="panel news">
      <div className="panel-title">
        <h2>News of the land</h2>
        {canFilter && (
          <div className="seg">
            <button className={onlyFollowed ? '' : 'active'} onClick={() => setOnlyFollowed(false)}>
              All
            </button>
            <button className={onlyFollowed ? 'active' : ''} onClick={() => setOnlyFollowed(true)}>
              Followed
            </button>
          </div>
        )}
      </div>
      <ul ref={ref} className="news-list">
        {paged.items.length === 0 && <li className="muted small">Nothing yet.</li>}
        {paged.items.map((n, i) => {
          const v = n.villageId ? game.villages[n.villageId] : undefined;
          return (
            <li key={`${n.at}-${i}-${n.text}`} className={`${n.kind}${v ? ' clickable' : ''}`} onClick={v ? () => show(v.x, v.y) : undefined} title={v ? 'Show on the map' : undefined}>
              <span className="news-when muted" title={whenText(n.at)}>
                <b>day {dayOf(n.at)}</b> {clockOf(n.at)}
              </span>
              <Icon name={NEWS_ICON[n.kind]} />
              <span className="news-text">
                {n.owners[0] && isClan(n.owners[0]) && game.tribes[n.owners[0]] && <i className="swatch-dot" style={{ background: game.tribes[n.owners[0]].color }} />} {n.text}
              </span>
            </li>
          );
        })}
      </ul>
      <Pager {...paged} />
    </section>
  );
}
