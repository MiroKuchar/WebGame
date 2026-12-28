import { useState } from 'react';
import { checkFound, checkJoin, checkTarget } from '../../engine/aiAlliance';
import { allianceOf, memberLimit, sideStandings } from '../../engine/alliance';
import { ownerName, standing } from '../../engine/diplomacy';
import type { Alliance, GameState, Side, TribeId } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { fmt } from '../charts/chartUtils';
import { rankOf } from '../dossier/allianceRank';
import { ClanLink } from '../dossier/Links';
import { openAlliance } from '../dossier/store';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { Help } from './Help';
import { Pager } from './Pager';

/** Every alliance of the land; in your own game you can ask to join one. */
export function AllianceTable({ game }: { game: GameState }) {
  const dispatch = useGame((s) => s.dispatch);
  const { sides } = sideStandings(game);
  const share = new Map(sides.map((s) => [s.side, s]));
  const rows = Object.values(game.alliances).sort((a, b) => (share.get(b.id)?.villages ?? 0) - (share.get(a.id)?.villages ?? 0));
  const [ref, fit] = useFit<HTMLDivElement>(30, 3);
  const paged = usePaged(rows, Math.max(1, fit - 1));
  const people = (a: Alliance) => a.members.reduce((n, o) => n + standing(game, o).population, 0);
  const ask = !game.observer && !game.playerAlliance;
  return (
    <>
      <div ref={ref} className="fill-body">
        {rows.length === 0 ? (
          <p className="muted small nothing">No alliances right now. Any clan may found one at any time.</p>
        ) : (
          <table className="ledger-table alliance-table">
            <thead>
              <tr>
                <th>Alliance</th>
                <th>Led by</th>
                <th title={`Clans that joined, of at most ${memberLimit(game)}, plus those beaten into it`}>Clans</th>
                <th title="Settled villages">
                  <Icon name="village" />
                </th>
                <th title="People">
                  <Icon name="population" />
                </th>
                <th title="Share of all settled villages">Share</th>
                <th>At war with</th>
                {game.observer && <th>Motto</th>}
                {ask && <th />}
              </tr>
            </thead>
            <tbody>
              {paged.items.map((a) => {
                const join = ask ? checkJoin(game, a.id) : null;
                return (
                  <tr key={a.id} className={`clickable ${a.id === game.playerAlliance ? 'me' : ''}`} onClick={() => openAlliance(a.id)} title="Open its page">
                    <td>
                      <b className="tag" style={{ background: a.color }}>{a.tag}</b> <ClanLink owner={a.id} dot={false} />
                    </td>
                    <td className="text-cell">
                      <ClanLink owner={a.members[0]} dot={false} />
                    </td>
                    <td>
                      {a.members.length - a.submitted.length}
                      {a.submitted.length > 0 && <span className="muted" title={`${a.submitted.length} clans submitted to it`}> +{a.submitted.length}</span>}
                    </td>
                    <td>{share.get(a.id)?.villages ?? 0}</td>
                    <td>{fmt(people(a))}</td>
                    <td>{Math.round(100 * (share.get(a.id)?.share ?? 0))}%</td>
                    <td className="text-cell">{a.target ? <ClanLink owner={a.target} /> : <span className="muted">nobody</span>}</td>
                    {game.observer && <td className="text-cell motto muted">{a.motto && `“${a.motto}”`}</td>}
                    {join && (
                      <td>
                        <button className="mini" disabled={!join.ok} title={join.ok ? 'They would take you in' : join.reason} onClick={(e) => (e.stopPropagation(), dispatch({ type: 'joinAlliance', allianceId: a.id }))}>
                          Join
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <Pager {...paged} />
    </>
  );
}

/** The player's own alliance: found one, see its members, pick its war, leave. */
export function YourAlliance({ game }: { game: GameState }) {
  const dispatch = useGame((s) => s.dispatch);
  const [name, setName] = useState('');
  const a = allianceOf(game, 'player');
  const [ref, fit] = useFit<HTMLUListElement>(27, 1);
  const paged = usePaged(a?.members ?? [], fit);
  if (!a) {
    const can = checkFound(game, name);
    return (
      <section className="panel your-alliance">
        <h2>
          Your alliance <Help to="topic:alliances" label="About alliances" />
        </h2>
        <p className="small muted">You stand alone. Members of an alliance never attack each other, share a war and win together.</p>
        <div className="found-row">
          <input value={name} maxLength={28} placeholder="Name of your alliance" aria-label="Name of your alliance" onChange={(e) => setName(e.target.value)} />
          <button className="primary" disabled={!can.ok} title={can.ok ? 'Then invite clans that trust you' : can.reason} onClick={() => dispatch({ type: 'foundAlliance', name })}>
            Found it
          </button>
        </div>
        <p className="small muted">Or ask to join one under Alliances.</p>
      </section>
    );
  }
  const leads = a.members[0] === 'player';
  const picksWar = leads || a.posts.marshal === 'player';
  const targets = sideStandings(game).sides.filter((s) => checkTarget(game, s.side).ok).slice(0, 30);
  return (
    <section className="panel your-alliance">
      <div className="row-between">
        <h2>
          <ClanLink owner={a.id} /> <Help to="topic:alliances" label="About alliances" />
        </h2>
        <span className="button-pair">
        <button onClick={() => openAlliance(a.id)} title={leads ? 'Its description, ranks, members and chronicle. You can change them there' : 'Its description, ranks, members and chronicle'}>
          <Icon name="eye" /> Open
        </button>
        <button
          onClick={() => {
            if (confirm(`Leave ${a.name}? Its members will trust you less.`)) dispatch({ type: 'leaveAlliance' });
          }}
        >
          Leave
        </button>
        </span>
      </div>
      <p className="small muted">
        {a.members.length - a.submitted.length} of {memberLimit(game)} places taken{a.submitted.length ? `, ${a.submitted.length} more submitted` : ''}. {leads ? 'You lead it.' : `Led by ${ownerName(game, a.members[0])}; you are ${rankOf(a, 'player').name}.`}
      </p>
      <label className="war-row small">
        <Icon name="assault" /> At war with{' '}
        {picksWar ? (
          <select value={a.target ?? ''} onChange={(e) => dispatch({ type: 'setWarTarget', side: (e.target.value || null) as Side | null })}>
            <option value="">nobody</option>
            {a.target && !targets.some((t) => t.side === a.target) && <option value={a.target}>{ownerName(game, a.target)}</option>}
            {targets.map((t) => (
              <option key={t.side} value={t.side}>
                {ownerName(game, t.side)} ({t.villages} villages)
              </option>
            ))}
          </select>
        ) : a.target ? (
          <ClanLink owner={a.target} />
        ) : (
          'nobody'
        )}
      </label>
      <ul ref={ref} className="member-list">
        {paged.items.map((o) => (
          <li key={o}>
            <ClanLink owner={o} />
            <span className="muted small"> {rankOf(a, o).name}</span>
            {leads && o !== 'player' && (
              <button className="mini" title="Send them away from the alliance" onClick={() => dispatch({ type: 'expelClan', tribeId: o as TribeId })}>
                Send away
              </button>
            )}
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </section>
  );
}
