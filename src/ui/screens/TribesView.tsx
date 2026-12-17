import { hoursText, whenText } from '../../engine/calendar';
import { useState } from 'react';
import { RESOURCE_INFO, RESOURCE_KEYS, zeroResources, type Resources } from '../../data/resources';
import { attitudeLabel, DIFFICULTIES, PACT_HOURS, PERSONALITIES } from '../../data/tribes';
import {
  attitude,
  checkTribute,
  dominantOwner,
  findPact,
  ownerColor,
  ownerName,
  pactAnswer,
  rankings,
  tributeGain,
  villagesOf,
} from '../../engine/diplomacy';
import type { GameState, Owner, Tribe, TribeId, Village } from '../../engine/types';
import { distance, isExplored } from '../../engine/world';
import { CULTURES } from '../../data/cultures';
import { DOMINION_MIN_POP, DOMINION_SHARE, RELIC_HOLD_HOURS, RELIC_IDS, RELICS, RELICS_TO_WIN } from '../../data/relics';
import { peopleShare, relicCountdown, relicHolder, relicsOf } from '../../engine/realm';
import { useGame, useGameState } from '../../store/gameStore';
import { Modal } from '../components/Modal';
import { Help } from '../components/Help';
import { Icon } from '../icons/Icon';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { VillageLink } from '../dossier/Links';
import { openClan } from '../dossier/store';

type SortKey = 'rank' | 'near';

export function TribesView({ village }: { village: Village }) {
  const game = useGameState();
  const leader = dominantOwner(game);
  const peaceUntil = DIFFICULTIES[game.difficulty].peaceHours;
  const [sort, setSort] = useState<SortKey>('rank');
  const [selected, setSelected] = useState<TribeId | null>(null);
  const ranks = rankings(game);
  const rankOf = new Map(ranks.map((r, i) => [r.owner, i + 1]));
  const dist = (o: Owner) => (o === 'player' ? 0 : Math.round(Math.min(...villagesOf(game, o).map((v) => distance(v, village)))));
  const rows = sort === 'rank' ? ranks : [...ranks].sort((a, b) => dist(a.owner) - dist(b.owner));
  const [ref, fit] = useFit<HTMLDivElement>(31, 4);
  const paged = usePaged(rows, Math.max(1, fit - 1));
  const shown = selected && game.tribes[selected] ? game.tribes[selected] : game.tribes[rows.find((r) => r.owner !== 'player')?.owner as TribeId];
  const fallen = game.tribeOrder.filter((id) => game.tribes[id].fallen !== undefined).length;

  return (
    <main className="tribes-view">
      <section className="panel standing">
        <div className="row-between">
          <h2>
            The clans <span className="muted small">{ranks.length - 1} alive{fallen ? ` · ${fallen} fallen` : ''}</span>
            <Help to="topic:diplomacy" label="About diplomacy" />
          </h2>
          <div className="segmented">
            <button className={sort === 'rank' ? 'active' : ''} onClick={() => setSort('rank')}>
              By rank
            </button>
            <button className={sort === 'near' ? 'active' : ''} onClick={() => setSort('near')}>
              Nearest
            </button>
          </div>
        </div>
        <div className="rank-fit" ref={ref}>
          <table className="rank-table clans">
            <thead>
              <tr>
                <th>#</th>
                <th>Clan</th>
                <th>Culture</th>
                <th title="Distance from your selected village, in tiles">Dist.</th>
                <th title="Villages held">Vill.</th>
                <th title="People in all villages">People</th>
                <th title="Fighting value of all troops">Might</th>
                <th title="How the clan feels about you">Mood</th>
              </tr>
            </thead>
            <tbody>
              {paged.items.map((r) => {
                const t = r.owner === 'player' ? null : game.tribes[r.owner as TribeId];
                const pact = t && findPact(game, 'player', t.id);
                const mood = t ? Math.round(attitude(t, 'player')) : 0;
                return (
                  <tr
                    key={r.owner}
                    className={[r.owner === 'player' ? 'me' : 'clickable', t && t.id === shown?.id ? 'sel' : ''].join(' ')}
                    onClick={() => t && setSelected(t.id)}
                  >
                    <td>{rankOf.get(r.owner)}</td>
                    <td>
                      <span className="dot" style={{ background: ownerColor(game, r.owner) }} /> {t ? t.name : 'Your tribe'}
                      {leader === r.owner && (
                        <span className="rel warn" title="Far ahead of everyone else: the others band together against them">
                          feared
                        </span>
                      )}
                      {pact && <span className="rel ok">pact</span>}
                    </td>
                    <td>{t ? <Icon name={CULTURES[t.culture].icon} title={CULTURES[t.culture].name} /> : ''}</td>
                    <td>{r.owner === 'player' ? '–' : dist(r.owner)}</td>
                    <td>{r.villages}</td>
                    <td>{r.population}</td>
                    <td>{r.might}</td>
                    <td className={mood <= -15 ? 'bad' : mood >= 15 ? 'good' : 'muted'}>{t ? attitudeLabel(mood) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <Pager {...paged} />
        <p className="muted small">
          {game.time < peaceUntil ? `The clans are busy settling in: they leave you alone until ${whenText(peaceUntil)}.` : 'The clans now raid whoever they dislike and can beat.'} A
          clan far ahead of the rest makes the others band together against it.
        </p>
      </section>
      <div className="tribes-col">
        {shown && <TribeCard key={shown.id} game={game} tribe={shown} village={village} />}
        <VictoryPanel game={game} />
      </div>
    </main>
  );
}

function TribeCard({ game, tribe, village }: { game: GameState; tribe: Tribe; village: Village }) {
  const dispatch = useGame((s) => s.dispatch);
  const [tributeOpen, setTributeOpen] = useState(false);
  const nature = PERSONALITIES[tribe.personality];
  const known = villagesOf(game, tribe.id).filter((v) => isExplored(game.world, v.x, v.y));
  const pact = findPact(game, 'player', tribe.id);
  const feeling = Math.round(attitude(tribe, 'player'));
  const answer = pactAnswer(game, tribe.id);

  if (tribe.fallen !== undefined) {
    return (
      <section className="panel tribe-card fallen">
        <h2>
          <span className="dot" style={{ background: tribe.color }} /> {tribe.name}
        </h2>
        <p className="muted">Gone since {whenText(tribe.fallen)}: their last village fell.</p>
      </section>
    );
  }


  return (
    <section className="panel tribe-card">
      <div className="row-between">
        <h2>
          <span className="dot" style={{ background: tribe.color }} /> {tribe.name}
        </h2>
        <button onClick={() => openClan(tribe.id)} title="Everything known about this clan">
          <Icon name="eye" /> Details
        </button>
      </div>
      <p className="muted small">
        <Icon name={CULTURES[tribe.culture].icon} /> {CULTURES[tribe.culture].name}
        <Help to={`culture:${tribe.culture}`} /> · <Icon name={nature.icon} /> {nature.name}
        <Help to={`nature:${tribe.personality}`} /> · led by {tribe.chieftain}
      </p>
      <p className="small muted clamp2" title={nature.description}>
        {nature.description}
      </p>

      <div className="relation">
        {pact ? (
          <span className="rel ok"><Icon name="loyalty" /> Pact until {whenText(pact.until)}</span>
        ) : (
          <span className={feeling < -15 ? 'rel warn' : 'rel'}>{attitudeLabel(feeling)}</span>
        )}
        <div className="attitude-bar" title={`Attitude towards you: ${feeling} (−100 to 100)`}>
          <div
            className="attitude-fill"
            style={{ left: `${Math.min(50, 50 + feeling / 2)}%`, width: `${Math.abs(feeling) / 2}%`, background: feeling >= 0 ? '#8fc46a' : '#e0654f' }}
          />
          <div className="attitude-mid" />
        </div>
        <span className="muted small">{feeling}</span>
      </div>

      <p className="small clamp2">
        {known.length === 0 ? (
          <span className="muted">None of their villages found yet.</span>
        ) : (
          <>
            <span className="muted">Known: </span>
            {known.slice(0, 4).map((v, i) => (
              <span key={v.id}>
                {i > 0 && ', '}
                <VillageLink id={v.id} />
              </span>
            ))}
            {known.length > 4 && <span className="muted"> +{known.length - 4} more</span>}
          </>
        )}
      </p>

      <div className="send-actions bottom">
        {pact ? (
          <button
            onClick={() => {
              if (confirm(`Break your pact with ${tribe.name}? They will be furious, and the other tribes will trust you less.`)) {
                dispatch({ type: 'breakPact', tribeId: tribe.id });
              }
            }}
          >
            Break the pact
          </button>
        ) : (
          <button className="primary" disabled={!answer.ok} title={answer.ok ? `${tribe.chieftain} would accept.` : answer.reason} onClick={() => dispatch({ type: 'proposePact', tribeId: tribe.id })}>
            Offer a pact ({PACT_HOURS} game hours)
          </button>
        )}
        <button onClick={() => setTributeOpen(true)}>Send tribute…</button>
      </div>
      {!pact && <p className={answer.ok ? 'muted small' : 'reason small'}>{answer.ok ? `${tribe.chieftain} would accept.` : answer.reason}</p>}
      {tributeOpen && <TributeDialog game={game} tribe={tribe} village={village} onClose={() => setTributeOpen(false)} />}
    </section>
  );
}

function TributeDialog({ game, tribe, village, onClose }: { game: GameState; tribe: Tribe; village: Village; onClose: () => void }) {
  const dispatch = useGame((s) => s.dispatch);
  const [gift, setGift] = useState<Resources>(zeroResources());
  const nature = PERSONALITIES[tribe.personality];
  const tribute = checkTribute(game, village.id, tribe.id, gift);
  const gain = Math.round(tributeGain(tribe, gift));
  return (
    <Modal title={`Tribute to ${tribe.name}`} onClose={onClose}>
      <p className="muted small">
        Sent from {village.name}. {nature.name} tribes value gifts ×{nature.tributeValue}.
      </p>
      <div className="tribute">
        {RESOURCE_KEYS.map((k) => (
          <label key={k} title={RESOURCE_INFO[k].name}>
            <span><Icon name={RESOURCE_INFO[k].icon} /></span>
            <input
              type="number"
              min={0}
              step={50}
              max={village.resources[k]}
              value={gift[k]}
              onChange={(e) => setGift({ ...gift, [k]: Math.max(0, Math.min(village.resources[k], Math.floor(Number(e.target.value) || 0))) })}
            />
          </label>
        ))}
      </div>
      <p className="small">{gain > 0 ? `Their attitude rises by ${gain}.` : 'Choose what to send.'}</p>
      {!tribute.ok && RESOURCE_KEYS.some((k) => gift[k] > 0) && <p className="reason">{tribute.reason}</p>}
      <div className="modal-actions">
        <button onClick={onClose}>Cancel</button>
        <button
          className="primary"
          disabled={!tribute.ok}
          onClick={() => {
            dispatch({ type: 'sendTribute', villageId: village.id, tribeId: tribe.id, resources: gift });
            onClose();
          }}
        >
          Send tribute
        </button>
      </div>
    </Modal>
  );
}

/** The two roads to victory: relics and dominion. */
function VictoryPanel({ game }: { game: GameState }) {
  const selectTile = useGame((s) => s.selectTile);
  const setView = useGame((s) => s.setView);
  const left = relicCountdown(game);
  const racer = game.relicRace?.owner;
  const { mine, total } = peopleShare(game, 'player');
  const share = total > 0 ? mine / total : 0;
  const held = relicsOf(game, 'player').length;
  return (
    <section className="panel victory-panel">
      <h2>
        Relics &amp; victory <Help to="topic:victory" label="About victory" />
      </h2>
      {racer ? (
        <p className={racer === 'player' ? 'banner win' : 'banner loss'}>
          {racer === 'player'
            ? `You hold ${RELICS_TO_WIN} relics! Keep them ${hoursText(left ?? 0)} more to win.`
            : `${ownerName(game, racer)} holds ${RELICS_TO_WIN} relics and wins in ${hoursText(left ?? 0)} unless someone takes one away. The other tribes turn on them: join in.`}
        </p>
      ) : (
        <p className="muted small">
          Hold {RELICS_TO_WIN} of the 5 relics for {RELIC_HOLD_HOURS} game hours in a row to win. A relic belongs to whoever owns its shrine: take shrines with Nobles,
          like any village. You hold {held}.
        </p>
      )}
      <ul className="relic-list">
        {RELIC_IDS.map((r) => {
          const shrine = relicHolder(game, r);
          const seen = shrine && isExplored(game.world, shrine.x, shrine.y);
          const holder = shrine && shrine.owner !== 'barbarian' ? shrine.owner : null;
          return (
            <li key={r} className={holder === 'player' ? 'mine' : ''}>
              <span className="relic-icon"><Icon name={RELICS[r].icon} /></span>
              <span>
                <strong>{RELICS[r].name}</strong>
                <Help to={`relic:${r}`} />
                <span className="muted small"> · {RELICS[r].effect}</span>
                <br />
                <span className="small">
                  {holder ? (
                    <>
                      <span className="dot" style={{ background: ownerColor(game, holder) }} /> {holder === 'player' ? 'Yours' : ownerName(game, holder)}
                    </>
                  ) : (
                    <span className="muted">Guarded by its keepers</span>
                  )}
                </span>
              </span>
              {shrine && seen ? (
                <button
                  className="link-btn"
                  onClick={() => {
                    selectTile({ x: shrine.x, y: shrine.y });
                    setView('map');
                  }}
                >
                  {RELICS[r].shrine}
                </button>
              ) : (
                <span className="muted small">not yet found</span>
              )}
            </li>
          );
        })}
      </ul>
      <h3>Dominion</h3>
      <div className="bar-row" title={`${mine} of ${total} people in the land`}>
        <span>{Math.round(share * 100)}%</span>
        <div className="meter">
          <div className="meter-fill xp" style={{ width: `${Math.min(100, (share / DOMINION_SHARE) * 100)}%` }} />
        </div>
        <span className="muted small">goal {DOMINION_SHARE * 100}%</span>
      </div>
      <p className="muted small">
        Gather {DOMINION_SHARE * 100}% of all the tribes' people in your villages (at least {DOMINION_MIN_POP}) to win by dominion. You have {mine}.
      </p>
    </section>
  );
}
