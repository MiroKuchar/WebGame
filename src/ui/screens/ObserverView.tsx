import { useEffect, useMemo, useState } from 'react';
import { CULTURES } from '../../data/cultures';
import { RELICS } from '../../data/relics';
import { PERSONALITIES } from '../../data/tribes';
import { UNIT_IDS } from '../../data/units';
import { totalUnits } from '../../engine/army';
import { ownerName, rankings, standing, villagesOf } from '../../engine/diplomacy';
import { worldNews, type NewsItem } from '../../engine/news';
import { relicsOf } from '../../engine/realm';
import type { GameState, Owner, TribeId } from '../../engine/types';
import { villageAt } from '../../engine/world';
import { OBSERVER_SPEEDS, useClock } from '../../store/clock';
import { useGame, useGameState } from '../../store/gameStore';
import { useWiki } from '../../wiki/store';
import { ClockControls } from '../components/ClockControls';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { WorldMap } from '../map/WorldMap';

/** Most news lines kept. */
const MAX_NEWS = 400;

const isClan = (o: Owner): o is TribeId => o !== 'player' && o !== 'barbarian';

/**
 * Observer mode: a world of AI clans, watched rather than played. The map shows everything; the side
 * has the standings, the clan you follow and the news of the land. Nothing here can change the world.
 */
export function ObserverView() {
  const game = useGameState();
  const quit = useGame((s) => s.quitToMenu);
  const openWiki = useWiki((s) => s.openWiki);
  const [followed, setFollowed] = useState<TribeId | null>(null);
  const [selection, setSelection] = useState<{ x: number; y: number } | null>(null);
  const [focus, setFocus] = useState<{ x: number; y: number; key: number } | null>(null);
  const show = (x: number, y: number) => {
    setSelection({ x, y });
    setFocus((f) => ({ x, y, key: (f?.key ?? 0) + 1 }));
  };
  const [news, setNews] = useState<NewsItem[]>(() => [{ turn: 1, kind: 'pact', text: `${game.tribeOrder.length} clans wake in a wide land.`, owners: [] }]);
  const [onlyFollowed, setOnlyFollowed] = useState(false);

  // A watched world starts running at 2×; H opens the wiki as everywhere else.
  useEffect(() => useClock.setState({ speed: 2, lastSpeed: 2 }), [game.gameId]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLInputElement) return;
      if (e.key.toLowerCase() === 'h' && !useWiki.getState().open) openWiki('topic:observer');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openWiki]);

  // News comes from comparing the world before and after each day.
  useEffect(
    () =>
      useGame.subscribe((s, prev) => {
        if (!s.game || !prev.game || s.game === prev.game || !s.game.observer || s.game.gameId !== prev.game.gameId) return;
        if (s.game.turn === prev.game.turn) return;
        const fresh = worldNews(prev.game, s.game);
        if (fresh.length) setNews((n) => [...n, ...fresh].slice(-MAX_NEWS));
      }),
    [],
  );

  const follow = (id: TribeId | null) => {
    setFollowed(id);
    const capital = id ? villagesOf(game, id)[0] : undefined;
    if (capital) show(capital.x, capital.y);
  };
  const followedAlive = followed && game.tribes[followed] && game.tribes[followed].fallen === undefined ? followed : null;
  const home = followedAlive ? villagesOf(game, followedAlive)[0] : undefined;

  return (
    <div className="app observer">
      <header className="topbar on-wood">
        <button className="ghost observer-leave" onClick={quit} title="Leave and go back to the main menu">
          <Icon name="back" /> <span>Leave</span>
        </button>
        <div className="observer-title">
          <Icon name="eye" />
          <strong>Observing</strong>
          <span className="muted small">
            {game.tribeOrder.filter((id) => game.tribes[id].fallen === undefined).length} of {game.tribeOrder.length} clans standing
          </span>
        </div>
        {game.outcome?.by && (
          <span className="observer-winner">
            <Icon name="trophy" /> {ownerName(game, game.outcome.by)} won on day {game.outcome.turn}
          </span>
        )}
        <span className="spacer" />
        <button
          className="ghost icon-btn"
          onClick={() => openWiki('topic:observer')}
          title="About observer mode (H opens the wiki)"
          aria-label="About observer mode"
        >
          <Icon name="wiki" />
        </button>
        <ClockControls speeds={OBSERVER_SPEEDS} />
      </header>
      <main className="observer-main">
        <WorldMap
          game={game}
          home={home ?? null}
          homeLabel="Centre on the followed clan"
          selection={selection}
          focus={focus}
          onSelect={(tile) => {
            setSelection(tile);
            const v = tile ? villageAt(game, tile.x, tile.y) : undefined;
            if (v && isClan(v.owner)) setFollowed(v.owner);
          }}
          hint="Click a clan's village to follow that clan. Drag to move, scroll to zoom."
          showYou={false}
        />
        <aside className="observer-side">
          <Standings game={game} followed={followedAlive} onFollow={follow} />
          {followedAlive && <ClanCard game={game} id={followedAlive} onClose={() => follow(null)} />}
          <NewsFeed
            game={game}
            news={onlyFollowed && followedAlive ? news.filter((n) => n.owners.includes(followedAlive)) : news}
            onlyFollowed={onlyFollowed}
            canFilter={!!followedAlive}
            setOnlyFollowed={setOnlyFollowed}
            onShow={(id) => {
              const v = game.villages[id];
              if (v) show(v.x, v.y);
            }}
          />
        </aside>
      </main>
    </div>
  );
}

function Swatch({ game, owner }: { game: GameState; owner: Owner }) {
  return <i className="swatch-dot" style={{ background: isClan(owner) ? game.tribes[owner].color : '#8a7a62' }} />;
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
                    <Swatch game={game} owner={id} /> {game.tribes[id].name}
                    {relics.map((rel) => (
                      <Icon key={rel} name={RELICS[rel].icon} title={RELICS[rel].name} />
                    ))}
                  </td>
                  <td>{r.villages}</td>
                  <td>{r.population.toLocaleString('en')}</td>
                  <td>{r.might.toLocaleString('en')}</td>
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

/** Everything about the followed clan. */
function ClanCard({ game, id, onClose }: { game: GameState; id: TribeId; onClose: () => void }) {
  const t = game.tribes[id];
  const vs = villagesOf(game, id);
  const own = new Set(vs.map((v) => v.id));
  const atHome = vs.reduce((n, v) => n + totalUnits(v.troops), 0);
  const marching = game.movements.filter((m) => own.has(m.homeId) && m.kind !== 'trade');
  const inField = marching.reduce((n, m) => n + totalUnits(m.troops), 0);
  const research = game.research[id]?.levels ?? {};
  const researched = UNIT_IDS.reduce((n, u) => n + (research[u] ?? 0), 0);
  const pacts = game.pacts.filter((p) => p.a === id || p.b === id).map((p) => (p.a === id ? p.b : p.a));
  const relics = relicsOf(game, id);
  const people = standing(game, id).population;
  return (
    <section className="panel clan-card">
      <div className="panel-title">
        <h2>
          <Swatch game={game} owner={id} /> {t.name}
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
          <Icon name="defense" /> {atHome.toLocaleString('en')}
        </span>
        <span title="Troops on the march">
          <Icon name="march" /> {inField.toLocaleString('en')}
        </span>
        <span title="Smithy research levels">
          <Icon name="research" /> {researched}
        </span>
        <span title="People">
          <Icon name="population" /> {people.toLocaleString('en')}
        </span>
      </div>
      <p className="small">
        <span className="muted">Villages:</span> {vs.map((v) => v.name).join(', ') || 'none'}
      </p>
      <p className="small">
        <span className="muted">Pacts:</span> {pacts.length ? pacts.map((o) => ownerName(game, o)).join(', ') : 'none'}
        {relics.length > 0 && (
          <>
            {' · '}
            <span className="muted">Relics:</span> {relics.map((r) => RELICS[r].name).join(', ')}
          </>
        )}
      </p>
      {marching.length > 0 && (
        <p className="small">
          <span className="muted">On the march:</span>{' '}
          {marching
            .slice(0, 4)
            .map((m) => `${m.kind === 'return' ? 'home from' : m.kind} ${game.villages[m.kind === 'return' ? m.fromId : m.toId]?.name ?? '?'}`)
            .join(', ')}
          {marching.length > 4 && ` and ${marching.length - 4} more`}
        </p>
      )}
    </section>
  );
}

const NEWS_ICON: Record<NewsItem['kind'], string> = {
  capture: 'noble',
  march: 'assault',
  pact: 'tribes',
  pactEnd: 'tribes',
  fallen: 'rot',
  race: 'relic',
  victory: 'trophy',
};

/** The news of the land, newest first. */
function NewsFeed(p: {
  game: GameState;
  news: NewsItem[];
  onlyFollowed: boolean;
  canFilter: boolean;
  setOnlyFollowed: (b: boolean) => void;
  onShow: (villageId: string) => void;
}) {
  const newest = useMemo(() => [...p.news].reverse(), [p.news]);
  const [ref, rows] = useFit<HTMLUListElement>(38, 3);
  const paged = usePaged(newest, rows);
  return (
    <section className="panel news">
      <div className="panel-title">
        <h2>News of the land</h2>
        {p.canFilter && (
          <div className="seg">
            <button className={p.onlyFollowed ? '' : 'active'} onClick={() => p.setOnlyFollowed(false)}>
              All
            </button>
            <button className={p.onlyFollowed ? 'active' : ''} onClick={() => p.setOnlyFollowed(true)}>
              Followed
            </button>
          </div>
        )}
      </div>
      <ul ref={ref} className="news-list">
        {paged.items.length === 0 && <li className="muted small">Nothing yet.</li>}
        {paged.items.map((n, i) => (
          <li
            key={`${n.turn}-${i}-${n.text}`}
            className={`${n.kind}${n.villageId ? ' clickable' : ''}`}
            onClick={n.villageId ? () => p.onShow(n.villageId!) : undefined}
            title={n.villageId ? 'Show on the map' : undefined}
          >
            <span className="news-day muted">{n.turn}</span>
            <Icon name={NEWS_ICON[n.kind]} />
            <span className="news-text">
              {n.owners[0] && isClan(n.owners[0]) && <Swatch game={p.game} owner={n.owners[0]} />} {n.text}
            </span>
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </section>
  );
}
