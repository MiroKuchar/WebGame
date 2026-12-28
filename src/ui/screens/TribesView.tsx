import { whenText } from '../../engine/calendar';
import { useState } from 'react';
import { RESOURCE_INFO, RESOURCE_KEYS, zeroResources, type Resources } from '../../data/resources';
import { attitudeLabel, DIFFICULTIES, PACT_HOURS, PERSONALITIES } from '../../data/tribes';
import { attitude, checkTribute, dominantOwner, findPact, ownerColor, pactAnswer, rankings, tributeGain } from '../../engine/diplomacy';
import { villagesOf } from '../../engine/lookup';
import type { GameState, Owner, Tribe, TribeId, Village } from '../../engine/types';
import { distance, isExplored } from '../../engine/world';
import { CULTURES } from '../../data/cultures';
import { checkInvite, submissionAnswer } from '../../engine/aiAlliance';
import { allianceOf, allied, sideOf } from '../../engine/alliance';
import { useGame, useGameState } from '../../store/gameStore';
import { Modal } from '../components/Modal';
import { AllianceTable, YourAlliance } from '../components/AllianceBoard';
import { VictoryBoard } from '../components/VictoryBoard';
import { Help } from '../components/Help';
import { Icon } from '../icons/Icon';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { ClanLink, VillageLink } from '../dossier/Links';
import { openClan } from '../dossier/store';

type SortKey = 'rank' | 'near';
type Board = SortKey | 'alliances' | 'victory';
const BOARDS: [Board, string][] = [
  ['rank', 'By rank'],
  ['near', 'Nearest'],
  ['alliances', 'Alliances'],
  ['victory', 'Victory'],
];

export function TribesView({ village }: { village: Village }) {
  const game = useGameState();
  const leader = dominantOwner(game);
  const peaceUntil = DIFFICULTIES[game.difficulty].peaceHours;
  const [board, setBoard] = useState<Board>('rank');
  const sort: SortKey = board === 'near' ? 'near' : 'rank';
  const list = board === 'rank' || board === 'near';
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
            {board === 'victory' ? 'How to win' : board === 'alliances' ? 'Alliances' : 'The clans'} <span className="muted small">{ranks.length - 1} alive{fallen ? ` · ${fallen} fallen` : ''}</span>
            <Help to={board === 'victory' ? 'topic:victory' : board === 'alliances' ? 'topic:alliances' : 'topic:diplomacy'} label="How this works" />
          </h2>
          <div className="segmented">
            {BOARDS.map(([b, label]) => (
              <button key={b} className={board === b ? 'active' : ''} onClick={() => setBoard(b)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {board === 'victory' && <VictoryBoard game={game} />}
        {board === 'alliances' && <AllianceTable game={game} />}
        <div className="rank-fit" ref={ref} hidden={!list}>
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
                      {t && allied(game, 'player', t.id) && <span className="rel ok">ally</span>}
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
        {list && <Pager {...paged} />}
        <p className="muted small" hidden={!list}>
          {game.time < peaceUntil ? `The clans are busy settling in: they leave you alone until ${whenText(peaceUntil)}.` : 'The clans now raid whoever they dislike and can beat.'} A
          clan far ahead of the rest makes the others band together against it.
        </p>
      </section>
      <div className="tribes-col">
        {shown && <TribeCard key={shown.id} game={game} tribe={shown} village={village} />}
        <YourAlliance game={game} />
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
  const ally = allied(game, 'player', tribe.id);
  const theirs = allianceOf(game, tribe.id);
  const ours = allianceOf(game, 'player');
  const lead = ours && (ours.members[0] === 'player' || ours.posts.envoy === 'player');
  const invite = checkInvite(game, tribe.id);
  const yields = submissionAnswer(game, tribe.id, sideOf(game, 'player'));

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

      {theirs && (
        <p className="small">
          <span className="muted">Alliance: </span>
          <ClanLink owner={theirs.id} />
          {ally && <span className="rel ok">yours</span>}
        </p>
      )}

      <div className="send-actions bottom">
        {ally ? null : pact ? (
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
        {lead && !ally && (
          <button disabled={!invite.ok} title={invite.ok ? (theirs ? `${tribe.chieftain} would leave ${theirs.name} for you. Its other clans will like you less` : `${tribe.chieftain} would join`) : invite.reason} onClick={() => dispatch({ type: 'inviteClan', tribeId: tribe.id })}>
            Invite to alliance
          </button>
        )}
        {!ally && (
          <button disabled={!yields.ok} title={yields.ok ? 'They would give in and join your side' : yields.reason} onClick={() => dispatch({ type: 'demandSubmission', tribeId: tribe.id })}>
            Demand submission
          </button>
        )}
      </div>
      {!pact && !ally && <p className={answer.ok ? 'muted small' : 'reason small'}>{answer.ok ? `${tribe.chieftain} would accept.` : answer.reason}</p>}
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
