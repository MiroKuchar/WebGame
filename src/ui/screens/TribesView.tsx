import { useState } from 'react';
import { RESOURCE_INFO, RESOURCE_KEYS, zeroResources, type Resources } from '../../data/resources';
import { attitudeLabel, DIFFICULTIES, PACT_TURNS, PERSONALITIES } from '../../data/tribes';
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
import type { GameState, Tribe, Village } from '../../engine/types';
import { isExplored } from '../../engine/world';
import { CULTURES } from '../../data/cultures';
import { DOMINION_MIN_POP, DOMINION_SHARE, RELIC_HOLD_TURNS, RELIC_IDS, RELICS, RELICS_TO_WIN } from '../../data/relics';
import { peopleShare, relicCountdown, relicHolder, relicsOf } from '../../engine/realm';
import { useGame, useGameState } from '../../store/gameStore';
import { Modal } from '../components/Modal';

export function TribesView({ village }: { village: Village }) {
  const game = useGameState();
  const leader = dominantOwner(game);
  const peaceUntil = DIFFICULTIES[game.difficulty].peaceTurns;
  const otherPacts = game.pacts.filter((p) => p.a !== 'player' && p.b !== 'player');
  return (
    <main className="tribes-view">
      <div className="tribes-col">
      <section className="panel standing">
        <h2>Standing</h2>
        <table className="rank-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Tribe</th>
              <th title="Villages held">Villages</th>
              <th title="People in all villages">Population</th>
              <th title="Fighting value of all troops">Might</th>
              <th title="Population + might / 25">Score</th>
            </tr>
          </thead>
          <tbody>
            {rankings(game).map((r, i) => (
              <tr key={r.owner} className={r.owner === 'player' ? 'me' : ''}>
                <td>{i + 1}</td>
                <td>
                  <span className="dot" style={{ background: ownerColor(game, r.owner) }} /> {r.owner === 'player' ? 'Your tribe' : ownerName(game, r.owner)}
                  {leader === r.owner && <span className="rel warn" title="Far ahead of everyone else: the others band together against them">feared</span>}
                </td>
                <td>{r.villages}</td>
                <td>{r.population}</td>
                <td>{r.might}</td>
                <td>{r.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted small">
          {game.turn < peaceUntil
            ? `The tribes are busy settling in: they will leave you alone until day ${peaceUntil}.`
            : 'The tribes now raid whoever they dislike and can beat.'}{' '}
          A tribe far ahead of the rest makes the others band together against it.
        </p>
        <h3>Pacts between tribes</h3>
        {otherPacts.length === 0 ? (
          <p className="muted small">None known.</p>
        ) : (
          <ul className="pact-list">
            {otherPacts.slice(0, 4).map((p) => (
              <li key={`${p.a}-${p.b}`}>
                <span className="dot" style={{ background: ownerColor(game, p.a) }} /> {ownerName(game, p.a)} ⇄{' '}
                <span className="dot" style={{ background: ownerColor(game, p.b) }} /> {ownerName(game, p.b)}{' '}
                <span className="muted">until day {p.until}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <VictoryPanel game={game} />
      </div>
      <div className={`tribe-cards n${game.tribeOrder.length}`}>
        {game.tribeOrder.map((id) => (
          <TribeCard key={id} game={game} tribe={game.tribes[id]} village={village} />
        ))}
      </div>
    </main>
  );
}

function TribeCard({ game, tribe, village }: { game: GameState; tribe: Tribe; village: Village }) {
  const dispatch = useGame((s) => s.dispatch);
  const selectTile = useGame((s) => s.selectTile);
  const setView = useGame((s) => s.setView);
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
        <p className="muted">Gone since day {tribe.fallen}: their last village fell.</p>
      </section>
    );
  }

  const showVillage = (v: Village) => {
    selectTile({ x: v.x, y: v.y });
    setView('map');
  };

  return (
    <section className="panel tribe-card">
      <h2>
        <span className="dot" style={{ background: tribe.color }} /> {tribe.name}
      </h2>
      <p className="muted small">
        {CULTURES[tribe.culture].icon} {CULTURES[tribe.culture].name} · {nature.icon} {nature.name} · led by {tribe.chieftain}
      </p>
      <p className="small muted clamp2" title={nature.description}>
        {nature.description}
      </p>

      <div className="relation">
        {pact ? (
          <span className="rel ok">🤝 Pact until day {pact.until}</span>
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
                <button className="link" onClick={() => showVillage(v)}>
                  {v.name}
                </button>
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
            Offer a pact ({PACT_TURNS} days)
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
            <span>{RESOURCE_INFO[k].icon}</span>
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
      <h2>Relics &amp; victory</h2>
      {racer ? (
        <p className={racer === 'player' ? 'banner win' : 'banner loss'}>
          {racer === 'player'
            ? `You hold ${RELICS_TO_WIN} relics! Keep them ${left} more days to win.`
            : `${ownerName(game, racer)} holds ${RELICS_TO_WIN} relics and wins in ${left} days unless someone takes one away. The other tribes turn on them: join in.`}
        </p>
      ) : (
        <p className="muted small">
          Hold {RELICS_TO_WIN} of the 5 relics for {RELIC_HOLD_TURNS} days in a row to win. A relic belongs to whoever owns its shrine: take shrines with Nobles,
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
              <span className="relic-icon">{RELICS[r].icon}</span>
              <span>
                <strong>{RELICS[r].name}</strong>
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
