import { Fragment, useState, type ReactNode } from 'react';
import { DOMINION_SHARE } from '../../data/alliances';
import { ABOUT_MAX, LEADER, MOTTO_MAX, NAME_MAX, POST_IDS, POSTS, TAG_MAX, type PostId } from '../../data/allianceTexts';
import { RELICS, RELICS_TO_WIN } from '../../data/relics';
import { RESOURCE_KEYS } from '../../data/resources';
import { checkEdit } from '../../engine/aiAlliance';
import { allianceOf, freePlaces, memberLimit, sideStandings, villagesToRule } from '../../engine/alliance';
import { mayHoldPost, postOf } from '../../engine/allianceCharter';
import { whenText } from '../../engine/calendar';
import { standing } from '../../engine/diplomacy';
import { villagesOf } from '../../engine/lookup';
import { sideRelics } from '../../engine/realm';
import type { Alliance, AllianceEvent, AllianceId, ClanPoint, GameState, Owner, Report, TribeId } from '../../engine/types';
import { totalsOf } from '../../engine/worldStats';
import { useGame, useGameState } from '../../store/gameStore';
import { LineChart } from '../charts/LineChart';
import { fmt } from '../charts/chartUtils';
import { Help } from '../components/Help';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { rankOf } from './allianceRank';
import { ClanLink } from './Links';
import { RecentBattles, ReportList } from './ReportLists';
import { showOnMap } from './store';

/*
 * An alliance's page: what its leader wrote, who holds which post, whom it fights, its members and its
 * chronicle. All of that is known to the whole land; the growth charts need an observed world.
 */

const TABS = ['Overview', 'Members', 'Chronicle', 'Growth', 'Battles'] as const;
type Tab = (typeof TABS)[number];

const SAY: Record<AllianceEvent['kind'], (many: boolean) => string> = {
  founded: () => 'founded the alliance',
  joined: () => 'joined',
  submitted: () => 'submitted after losing to the alliance',
  merged: () => 'came over from',
  left: () => 'left',
  sentAway: (many) => (many ? 'were sent away' : 'was sent away'),
  fell: () => 'lost its last village and left',
  leads: () => 'took over the lead',
  post: () => 'became',
  war: () => 'War on',
  peace: () => 'End of the war on',
};
const EVENT_ICON: Record<AllianceEvent['kind'], string> = {
  founded: 'banner', joined: 'tribes', submitted: 'defense', merged: 'tribes', left: 'back', sentAway: 'back', fell: 'close', leads: 'crown', post: 'loyalty', war: 'assault', peace: 'loyalty',
};

export function AllianceDossier({ id }: { id: AllianceId }) {
  const game = useGameState();
  const [tab, setTab] = useState<Tab>('Overview');
  const [editing, setEditing] = useState(false);
  const a = game.alliances[id];
  if (!a) return <p className="muted">This alliance is no more. Its clans went their own ways.</p>;
  const inIt = new Set<Owner>(a.members);
  const fought = (r: Report) => r.kind === 'battle' && (inIt.has(r.attackerOwner) || inIt.has(r.defenderOwner));
  const tabs = TABS.filter((x) => game.observer || (x !== 'Growth' && (x !== 'Battles' || game.reports.some(fought))));
  const mine = a.id === game.playerAlliance;
  const leads = a.members[0] === 'player';
  const seat = villagesOf(game, a.members[0])[0];
  return (
    <div className="dossier-body">
      <header className="dossier-head">
        <div className="dossier-medal tag-medal" style={{ background: a.color }}>
          {a.tag}
        </div>
        <div className="dossier-title">
          <h2>
            {a.name} <Help to="topic:alliances" label="About alliances" />
          </h2>
          <p className="small">
            Led by <ClanLink owner={a.members[0]} dot={false} /> · {a.members.length} clans · founded {whenText(a.foundedAt)}
            {mine && !leads && <span className="rel ok">you are {rankOf(a, 'player').name}</span>}
          </p>
        </div>
        <div className="dossier-actions">
          {leads && tab === 'Overview' && !editing && (
            <button onClick={() => setEditing(true)} title="Change the name, tag, motto and description">
              <Icon name="edit" /> Edit the page
            </button>
          )}
          {seat && (
            <button onClick={() => showOnMap(seat.x, seat.y)} title="The leader's first village">
              <Icon name="map" /> Show on map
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
        {tab === 'Overview' && (editing && leads ? <EditPage a={a} onDone={() => setEditing(false)} /> : <Overview game={game} a={a} fought={fought} />)}
        {tab === 'Members' && <Members game={game} a={a} />}
        {tab === 'Chronicle' && <Chronicle a={a} />}
        {tab === 'Growth' && <Growth game={game} a={a} />}
        {tab === 'Battles' && <ReportList game={game} filter={fought} empty="No battles reported." />}
      </div>
    </div>
  );
}

function Overview({ game, a, fought }: { game: GameState; a: Alliance; fought: (r: Report) => boolean }) {
  const { total, sides } = sideStandings(game);
  const rank = sides.findIndex((s) => s.side === a.id);
  const held = sides[rank]?.villages ?? 0;
  const sum = a.members.reduce(
    (n, o) => {
      const s = standing(game, o);
      return { people: n.people + s.population, might: n.might + s.might };
    },
    { people: 0, might: 0 },
  );
  const relics = sideRelics(game, a.id);
  const free = freePlaces(game, a);
  const foes = Object.values(game.alliances).filter((x) => x !== a && x.target && (x.target === a.id || a.members.includes(x.target as Owner)));
  const pacts = game.pacts.filter((p) => a.members.includes(p.a) !== a.members.includes(p.b));
  return (
    <div className="dossier-cols">
      <section className="dossier-card">
        <blockquote className="charter">
          {a.motto && <strong>“{a.motto}”</strong>}
          <p>{a.about || <span className="muted">{a.members[0] === 'player' ? 'You have not written anything here yet. Use Edit the page.' : 'The leader has not written anything here yet.'}</span>}</p>
        </blockquote>
        <h3>Strength</h3>
        <div className="clan-stats big">
          <span title="Settled villages">
            <Icon name="village" /> {held}
          </span>
          <span title="People">
            <Icon name="population" /> {fmt(sum.people)}
          </span>
          <span title="Might: the strength of its troops">
            <Icon name="attack" /> {fmt(sum.might)}
          </span>
          <span title="Relics held">
            <Icon name="relic" /> {relics.length}/{RELICS_TO_WIN}
          </span>
        </div>
        <p className="small share-line">
          <span className="share-bar" title={`${held} of ${total} villages; ${villagesToRule(total)} rule the land`}>
            <i style={{ width: `${(100 * held) / Math.max(1, total)}%` }} />
            <em style={{ left: `${100 * DOMINION_SHARE}%` }} />
          </span>
          {Math.round((100 * held) / Math.max(1, total))}% of the land, no. {rank + 1} of {sides.length} sides
        </p>
        {relics.length > 0 && <p className="small">Relics: {relics.map((r) => RELICS[r].name).join(', ')}</p>}
        <p className="small">
          {free > 0 ? `Takes in clans: ${free} of ${memberLimit(game)} places free` : `Full: all ${memberLimit(game)} places are taken`}
          {a.submitted.length > 0 && `, ${a.submitted.length} sworn besides`}.
        </p>
        {game.observer ? <Deeds game={game} a={a} /> : <Strongest game={game} a={a} />}
      </section>
      <section className="dossier-card">
        <h3>Who speaks for it</h3>
        <dl className="facts posts">
          <dt title={LEADER.duty}>
            <Icon name={LEADER.icon} /> {LEADER.name}
          </dt>
          <dd>
            <ClanLink owner={a.members[0]} />
          </dd>
          {POST_IDS.map((p) => (
            <Post key={p} post={p} holder={a.posts[p]} />
          ))}
        </dl>
        <h3>Relations</h3>
        <dl className="facts posts">
          <dt>
            <Icon name="assault" /> At war with
          </dt>
          <dd>{a.target ? <ClanLink owner={a.target} /> : <span className="muted">nobody</span>}</dd>
          <dt>
            <Icon name="defense" /> Hunted by
          </dt>
          <dd>
            <Few list={foes.map((x) => ({ key: x.id, node: <ClanLink owner={x.id} /> }))} />
          </dd>
          <dt title="Pacts its members hold with clans outside">
            <Icon name="loyalty" /> Pacts
          </dt>
          <dd>
            <Few list={pacts.map((p) => ({ key: `${p.a}${p.b}`, node: <ClanLink owner={a.members.includes(p.a) ? p.b : p.a} /> }))} />
          </dd>
        </dl>
        <RecentBattles game={game} filter={fought} />
      </section>
    </div>
  );
}

/** What its clans of today did since the world began. */
function Deeds({ game, a }: { game: GameState; a: Alliance }) {
  const t = a.members.map((o) => totalsOf(game, o));
  const sum = (pick: (x: (typeof t)[number]) => number) => fmt(t.reduce((n, x) => n + pick(x), 0));
  return (
    <>
      <h3>Deeds of its clans</h3>
      <dl className="facts">
        <dt>Villages taken / lost</dt>
        <dd>
          {sum((x) => x.captured)} / {sum((x) => x.villagesLost)}
        </dd>
        <dt>Troops slain / lost</dt>
        <dd>
          {sum((x) => x.slain)} / {sum((x) => x.lost)}
        </dd>
        <dt>Loot taken / lost</dt>
        <dd>
          {sum((x) => x.lootTaken)} / {sum((x) => x.lootLost)}
        </dd>
      </dl>
    </>
  );
}

function Strongest({ game, a }: { game: GameState; a: Alliance }) {
  const top = a.members.map((o) => standing(game, o)).sort((x, y) => y.score - x.score).slice(0, 3);
  return (
    <>
      <h3>Strongest members</h3>
      <dl className="facts posts">
        {top.map((s) => (
          <Fragment key={s.owner}>
            <dt>
              <ClanLink owner={s.owner} />
            </dt>
            <dd>
              {fmt(s.population)} people, {fmt(s.might)} might
            </dd>
          </Fragment>
        ))}
      </dl>
    </>
  );
}

function Post({ post, holder }: { post: PostId; holder?: Owner }) {
  return (
    <>
      <dt title={POSTS[post].duty}>
        <Icon name={POSTS[post].icon} /> {POSTS[post].name}
      </dt>
      <dd>{holder ? <ClanLink owner={holder} /> : <span className="muted">nobody yet</span>}</dd>
    </>
  );
}

const FEW = 2;
function Few({ list }: { list: { key: string; node: ReactNode }[] }) {
  if (!list.length) return <span className="muted">nobody</span>;
  return (
    <>
      {list.slice(0, FEW).map((x, i) => (
        <span key={x.key}>
          {i > 0 && ', '}
          {x.node}
        </span>
      ))}
      {list.length > FEW && <span className="muted"> and {list.length - FEW} more</span>}
    </>
  );
}

/** The leader's own words, to be changed. */
function EditPage({ a, onDone }: { a: Alliance; onDone: () => void }) {
  const game = useGameState();
  const dispatch = useGame((s) => s.dispatch);
  const [text, setText] = useState({ name: a.name, tag: a.tag, motto: a.motto, about: a.about });
  const can = checkEdit(game, text);
  const set = (part: Partial<typeof text>) => setText((t) => ({ ...t, ...part }));
  return (
    <form
      className="dossier-card fill edit-page"
      onSubmit={(e) => {
        e.preventDefault();
        if (!can.ok) return;
        dispatch({ type: 'editAlliance', ...text });
        onDone();
      }}
    >
      <div className="edit-row">
        <label>
          Name
          <input value={text.name} maxLength={NAME_MAX} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label className="tag-field">
          Tag
          <input value={text.tag} maxLength={TAG_MAX} onChange={(e) => set({ tag: e.target.value.toUpperCase() })} />
        </label>
      </div>
      <label>
        Motto
        <input value={text.motto} maxLength={MOTTO_MAX} placeholder="One line everyone remembers" onChange={(e) => set({ motto: e.target.value })} />
      </label>
      <label className="about-field">
        <span>
          Description <span className="muted small">{text.about.length} of {ABOUT_MAX}</span>
        </span>
        <textarea value={text.about} maxLength={ABOUT_MAX} placeholder="Who you are, whom you take in, and what you expect of members" onChange={(e) => set({ about: e.target.value })} />
      </label>
      <div className="edit-row end">
        {!can.ok && <span className="reason small">{can.reason}</span>}
        <button type="button" onClick={onDone}>
          Cancel
        </button>
        <button className="primary" disabled={!can.ok}>
          Save the page
        </button>
      </div>
    </form>
  );
}

function Members({ game, a }: { game: GameState; a: Alliance }) {
  const dispatch = useGame((s) => s.dispatch);
  const size = (o: Owner) => villagesOf(game, o).length;
  const order = (o: Owner) => (o === a.members[0] ? 0 : postOf(a, o) ? 1 + POST_IDS.indexOf(postOf(a, o)!) : a.submitted.includes(o) ? 9 : 5);
  const members = [...a.members].sort((p, q) => order(p) - order(q) || size(q) - size(p));
  const [ref, rows] = useFit<HTMLDivElement>(32, 4);
  const paged = usePaged(members, Math.max(1, rows - 1));
  const leads = allianceOf(game, 'player') === a && a.members[0] === 'player';
  const setPost = (o: Owner, to: string) => {
    const had = postOf(a, o);
    if (to) dispatch({ type: 'givePost', post: to as PostId, to: o });
    else if (had) dispatch({ type: 'givePost', post: had, to: null });
  };
  return (
    <section className="dossier-card fill">
      <div ref={ref} className="fill-body">
        <table className="ledger-table member-table">
          <thead>
            <tr>
              <th>Clan</th>
              <th>Rank</th>
              <th>Joined</th>
              <th title="Villages">
                <Icon name="village" />
              </th>
              <th title="People">
                <Icon name="population" />
              </th>
              <th title="Might: the strength of its troops">
                <Icon name="attack" />
              </th>
              {game.observer && <th title="Villages it took since the world began">Taken</th>}
              {game.observer && <th title="Enemy troops it killed since the world began">Slain</th>}
              {leads && <th />}
            </tr>
          </thead>
          <tbody>
            {paged.items.map((o) => {
              const s = standing(game, o);
              const rank = rankOf(a, o);
              const tot = game.observer ? totalsOf(game, o) : null;
              return (
                <tr key={o} className={o === 'player' ? 'me' : ''}>
                  <td>
                    <ClanLink owner={o} />
                  </td>
                  <td className="text-cell" title={rank.duty}>
                    {leads && mayHoldPost(a, o) ? (
                      <select value={postOf(a, o) ?? ''} aria-label="Rank" onChange={(e) => setPost(o, e.target.value)}>
                        <option value="">Member</option>
                        {POST_IDS.map((p) => (
                          <option key={p} value={p} title={POSTS[p].duty}>
                            {POSTS[p].name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <>
                        <Icon name={rank.icon} /> {rank.name}
                      </>
                    )}
                  </td>
                  <td className="muted">{whenText(a.joined[o] ?? a.foundedAt)}</td>
                  <td>{s.villages}</td>
                  <td>{fmt(s.population)}</td>
                  <td>{fmt(s.might)}</td>
                  {tot && <td>{fmt(tot.captured)}</td>}
                  {tot && <td>{fmt(tot.slain)}</td>}
                  {leads && (
                    <td>
                      {o !== 'player' && (
                        <button className="mini" title="Send them away from the alliance. They will trust you less" onClick={() => dispatch({ type: 'expelClan', tribeId: o as TribeId })}>
                          Send away
                        </button>
                      )}
                    </td>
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

/** Newest first; clans that did the same thing at the same moment share a line. */
function linesOf(history: AllianceEvent[]): { e: AllianceEvent; who: Owner[] }[] {
  const out: { e: AllianceEvent; who: Owner[] }[] = [];
  for (const e of history) {
    const last = out.at(-1);
    if (last && e.who && last.e.kind === e.kind && last.e.at === e.at && last.e.name === e.name && e.kind !== 'post') last.who.push(e.who);
    else out.push({ e, who: e.who ? [e.who] : [] });
  }
  return out.reverse();
}

function Chronicle({ a }: { a: Alliance }) {
  const game = useGameState();
  const lines = linesOf(a.history);
  const [ref, rows] = useFit<HTMLUListElement>(33, 3);
  const paged = usePaged(lines, rows);
  const lasts = (side: AllianceEvent['side']) => side && (game.alliances[side as AllianceId] || game.tribes[side as TribeId] || side === 'player');
  return (
    <section className="dossier-card fill">
      <ul ref={ref} className="dossier-reports chronicle">
        {paged.items.map(({ e, who }, i) => (
          <li key={i}>
            <span className="muted small">{whenText(e.at)}</span>
            <Icon name={e.kind === 'post' && e.post ? POSTS[e.post].icon : EVENT_ICON[e.kind]} />
            <span>
              {who.length > 0 && <Few list={who.map((o) => ({ key: o, node: <ClanLink owner={o} /> }))} />} {SAY[e.kind](who.length > 1)}
              {e.post && ` ${POSTS[e.post].name}`}
              {e.kind === 'merged' && ` ${e.name}`}
              {e.side && <> {lasts(e.side) ? <ClanLink owner={e.side} /> : e.name}</>}
            </span>
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </section>
  );
}

/** The clans of today added up, point by point. A clan that is missing a point then had no village. */
function growthOf(game: GameState, a: Alliance): ClanPoint[] {
  const by = new Map<number, ClanPoint>();
  for (const o of a.members) {
    for (const p of game.clanHistory?.[o as TribeId] ?? []) {
      const at = by.get(p.at);
      if (!at) by.set(p.at, { ...p, production: { ...p.production } });
      else {
        at.people += p.people;
        at.army += p.army;
        at.villages += p.villages;
        for (const k of RESOURCE_KEYS) at.production[k] += p.production[k];
      }
    }
  }
  return [...by.values()].sort((x, y) => x.at - y.at);
}

function Growth({ game, a }: { game: GameState; a: Alliance }) {
  const hist = growthOf(game, a);
  if (hist.length < 2) return <p className="muted">History builds up every 5 game hours. Come back a little later.</p>;
  const series = (label: string, pick: (p: ClanPoint) => number) => [{ id: label, label, points: hist.map((p) => ({ at: p.at, value: pick(p) })) }];
  return (
    <>
      <p className="muted small">The clans that belong to it today, added up.</p>
      <div className="dossier-charts">
        <LineChart unit="villages" caption={<><Icon name="village" /> Villages</>} series={series('Villages', (p) => p.villages)} />
        <LineChart unit="people" caption={<><Icon name="population" /> People</>} series={series('People', (p) => p.people)} />
        <LineChart unit="troops" caption={<><Icon name="spears" /> Army</>} series={series('Army', (p) => p.army)} />
        <LineChart unit="resources an hour" caption={<><Icon name="grain" /> Production an hour</>} series={series('Production', (p) => RESOURCE_KEYS.reduce((n, k) => n + Math.max(0, p.production[k]), 0))} />
      </div>
    </>
  );
}
