import { useMemo, type KeyboardEvent } from 'react';
import { clockOf, dayOf, whenText } from '../../engine/calendar';
import { ownerName } from '../../engine/diplomacy';
import { NEWS_TOPICS, newsStories, topicOf, type NewsItem, type NewsKind, type NewsPart, type NewsStory, type NewsTopic } from '../../engine/news';
import type { BattleReport, GameState, Owner, TribeId } from '../../engine/types';
import { totalUnits } from '../../engine/army';
import { Eta } from '../components/Eta';
import { Pager } from '../components/Pager';
import { ClanLink, VillageLink } from '../dossier/Links';
import { openReportAnywhere } from '../dossier/store';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { useObserver } from './store';

/*
 * The news of the land as a way into the world: every name opens its details, pointing at a line marks its
 * places on the map, and clicking one opens the story: where it is, who is in it, how the battle went.
 */

const NEWS_ICON: Record<NewsKind, string> = {
  phase: 'banner',
  grow: 'village',
  capture: 'noble',
  battle: 'attack',
  march: 'march',
  pact: 'tribes',
  pactEnd: 'tribes',
  alliance: 'tribes',
  war: 'assault',
  fallen: 'rot',
  race: 'relic',
  victory: 'trophy',
};

const TOPIC_LABEL: Record<NewsTopic, [label: string, help: string]> = {
  all: ['All', 'Everything'],
  war: ['War', 'Armies that march on clans and shrines, and how their battles end'],
  land: ['Land', 'Villages that change hands and clans that fall'],
  pacts: ['Allies', 'Alliances founded, joined and dissolved, and pacts'],
  relics: ['Victory', 'The race for the land and for the relics'],
  clans: ['Clans', 'Clans that turn to raiding, armies or conquest, and villages that grow into towns'],
};

const isClan = (o: Owner): o is TribeId => o !== 'player' && o !== 'barbarian';

function Line({ parts }: { parts: NewsPart[] }) {
  return parts.map((p, i) => (typeof p === 'string' ? <span key={i}>{p}</span> : 'clan' in p ? <ClanLink key={i} owner={p.clan} /> : <VillageLink key={i} id={p.village} />));
}

/** An army still on its way: when it lands. */
function Landing({ game, item }: { game: GameState; item: NewsItem }) {
  if (!item.arriveAt || item.arriveAt <= game.time) return null;
  return (
    <span className="news-eta">
      Lands in <Eta at={item.arriveAt} />
    </span>
  );
}

export function NewsFeed({ game }: { game: GameState }) {
  const news = useObserver((s) => s.news);
  const followed = useObserver((s) => s.followed);
  const onlyFollowed = useObserver((s) => s.onlyFollowed);
  const setOnlyFollowed = useObserver((s) => s.setOnlyFollowed);
  const topic = useObserver((s) => s.topic);
  const setTopic = useObserver((s) => s.setTopic);
  const live = useObserver((s) => s.live);
  const setLive = useObserver((s) => s.setLive);
  const storyId = useObserver((s) => s.storyId);
  const openStory = useObserver((s) => s.openStory);
  const point = useObserver((s) => s.point);
  const canFilter = !!followed && game.tribes[followed]?.fallen === undefined;
  const mine = onlyFollowed && canFilter;
  const all = useMemo(() => newsStories(news), [news]);
  const list = useMemo(() => {
    const items = mine ? news.filter((n) => n.owners.includes(followed!)) : news;
    return newsStories(topic === 'all' ? items : items.filter((n) => topicOf(n.kind) === topic));
  }, [news, mine, topic, followed]);
  const story = storyId ? all.find((s) => s.items.some((n) => n.id === storyId)) : undefined;
  const [ref, rows] = useFit<HTMLUListElement>(39, 2);
  const paged = usePaged(list, rows);

  return (
    <section className="panel news">
      <div className="panel-title">
        <h2>News of the land</h2>
        <span className="news-toggles">
          {canFilter && (
            <button className={mine ? 'chip active' : 'chip'} aria-pressed={mine} onClick={() => setOnlyFollowed(!onlyFollowed)} title={`Only news about ${ownerName(game, followed!)}`}>
              Followed
            </button>
          )}
          <button className={live ? 'chip active' : 'chip'} aria-pressed={live} onClick={() => setLive(!live)} title="Follow the action: the map goes to each new battle, capture and march">
            <Icon name="eye" /> Live
          </button>
        </span>
      </div>
      <div className="seg news-topics" role="group" aria-label="Kind of news">
        {NEWS_TOPICS.map((t) => (
          <button
            key={t}
            className={topic === t ? 'active' : ''}
            onClick={() => {
              setTopic(t);
              paged.reset();
            }}
            title={TOPIC_LABEL[t][1]}
          >
            {TOPIC_LABEL[t][0]}
          </button>
        ))}
      </div>
      {story && <StoryCard key={story.id} game={game} story={story} />}
      <ul ref={ref} className="news-list" onMouseLeave={() => point(null)}>
        {paged.items.length === 0 && <li className="muted small nothing">Nothing of this kind yet.</li>}
        {paged.items.map((s) => {
          const open = () => openStory(s.items);
          return (
            <li
              key={s.id}
              className={`${s.kind} clickable${s.id === story?.id ? ' active' : ''}`}
              role="button"
              tabIndex={0}
              onClick={open}
              onKeyDown={(e: KeyboardEvent) => {
                if (e.key === 'Enter' && e.target === e.currentTarget) open();
              }}
              onMouseEnter={() => point(s.items)}
              title={s.items.length > 1 ? 'Open the story: see everyone in it' : 'Open the story and see it on the map'}
            >
              <span className="news-when muted" title={whenText(s.at)}>
                <b>day {dayOf(s.at)}</b> {clockOf(s.at)}
              </span>
              <Icon name={NEWS_ICON[s.kind]} />
              <span className="news-text">
                <Line parts={s.parts} /> {s.kind === 'march' && <Landing game={game} item={s.items[0]} />}
              </span>
            </li>
          );
        })}
      </ul>
      <Pager {...paged} />
    </section>
  );
}

/** One story opened: the full line, everyone in it, the battle's figures and ways to go on. */
function StoryCard({ game, story }: { game: GameState; story: NewsStory }) {
  const openStory = useObserver((s) => s.openStory);
  const closeStory = useObserver((s) => s.closeStory);
  const point = useObserver((s) => s.point);
  const follow = useObserver((s) => s.follow);
  const followed = useObserver((s) => s.followed);
  const paged = usePaged(story.items, 4);
  const first = story.items[0];
  const report = story.items.length === 1 && first.reportId ? game.reports.find((r): r is BattleReport => r.id === first.reportId && r.kind === 'battle') : undefined;
  const clan = story.items.length === 1 || story.kind === 'march' || story.kind === 'battle' ? first.owners.find((o): o is TribeId => isClan(o) && game.tribes[o]?.fallen === undefined) : undefined;
  return (
    <div className="story-card">
      <div className="story-head">
        <Icon name={NEWS_ICON[story.kind]} />
        <p>
          <Line parts={story.parts} /> {story.kind === 'march' && <Landing game={game} item={first} />}
        </p>
        <button className="ghost icon-btn" onClick={closeStory} aria-label="Close the story" title="Close the story">
          <Icon name="close" />
        </button>
      </div>
      {story.items.length > 1 && (
        <>
          <ul className="story-items" onMouseLeave={() => point(null)}>
            {paged.items.map((n) => (
              <li key={n.id} onMouseEnter={() => point([n])} onClick={() => openStory([n], story.items[0].id)} title="Show on the map">
                <span className="story-item">
                  <StoryItem game={game} item={n} />
                </span>
                {n.arriveAt && n.arriveAt > game.time ? (
                  <Landing game={game} item={n} />
                ) : n.reportId && game.reports.some((r) => r.id === n.reportId) ? (
                  <button
                    className="link"
                    onClick={(e) => {
                      e.stopPropagation();
                      openReportAnywhere(n.reportId!);
                    }}
                  >
                    report
                  </button>
                ) : (
                  <span className="muted">
                    day {dayOf(n.at)} {clockOf(n.at)}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <Pager {...paged} />
        </>
      )}
      {report && (
        <div className="story-battle small">
          <Side label="Attackers" total={totalUnits(report.attackerTroops)} lost={totalUnits(report.attackerLosses)} won={report.attackerWon} />
          <Side label="Defenders" total={totalUnits(report.defenderTroops)} lost={totalUnits(report.defenderLosses)} won={!report.attackerWon} />
        </div>
      )}
      <div className="story-actions">
        <button onClick={() => openStory(story.items)} title="Bring the whole story into view">
          <Icon name="map" /> Show
        </button>
        {report && (
          <button onClick={() => openReportAnywhere(report.id)}>
            <Icon name="reports" /> Report
          </button>
        )}
        {clan && clan !== followed && (
          <button onClick={() => useObserver.setState({ followed: clan })} title={`Follow ${ownerName(game, clan)}: its card, and its news under Followed`}>
            <Icon name="eye" /> Follow <i className="swatch-dot" style={{ background: game.tribes[clan].color }} />
          </button>
        )}
        {clan && clan === followed && (
          <button onClick={() => follow(null)}>
            <Icon name="close" /> Stop following
          </button>
        )}
      </div>
    </div>
  );
}

/** What sets one item of a story apart from the others: the clan, the village, or where the army came from and how it did. */
function StoryItem({ game, item }: { game: GameState; item: NewsItem }) {
  if (item.kind === 'phase') return <ClanLink owner={item.owners[0]} />;
  if (item.kind === 'grow') return <Line parts={item.parts.slice(0, 3)} />;
  const r = item.reportId ? game.reports.find((x): x is BattleReport => x.id === item.reportId && x.kind === 'battle') : undefined;
  return (
    <>
      from <VillageLink id={item.fromId!} />
      {r && ` · ${totalUnits(r.attackerTroops)} troops ${r.attackerWon ? 'won' : 'lost'}`}
    </>
  );
}

/** How many of one side were left standing. */
function Side({ label, total, lost, won }: { label: string; total: number; lost: number; won: boolean }) {
  return (
    <div className={won ? 'story-side won' : 'story-side'}>
      <span>
        {label} {won && <b>won</b>}
      </span>
      <span className="story-bar">
        <span style={{ width: `${total ? ((total - lost) / total) * 100 : 0}%` }} />
      </span>
      <span>
        {total ? `${total - lost} of ${total} left` : 'nobody there'}
      </span>
    </div>
  );
}
