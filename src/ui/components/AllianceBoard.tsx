import { useState } from 'react';
import { ALLIANCE_START } from '../../data/alliances';
import { checkFound, checkJoin, checkTarget } from '../../engine/aiAlliance';
import { allianceOf, memberLimit, sideStandings } from '../../engine/alliance';
import { whenText } from '../../engine/calendar';
import { ownerName, standing } from '../../engine/diplomacy';
import { villagesOf } from '../../engine/lookup';
import type { Alliance, GameState, Owner, Side, TribeId } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { fmt } from '../charts/chartUtils';
import { ClanLink } from '../dossier/Links';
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
  const [picked, setPicked] = useState<string | null>(null);
  const shown = rows.find((a) => a.id === picked) ?? rows[0];
  const people = (a: Alliance) => a.members.reduce((n, o) => n + standing(game, o).population, 0);
  const ask = !game.observer && !game.playerAlliance;
  return (
    <>
      <div ref={ref} className="fill-body">
        {rows.length === 0 ? (
          <p className="muted small nothing">No alliances yet. The clans found their first ones from {whenText(ALLIANCE_START)}.</p>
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
                {ask && <th />}
              </tr>
            </thead>
            <tbody>
              {paged.items.map((a) => {
                const join = ask ? checkJoin(game, a.id) : null;
                return (
                  <tr key={a.id} className={`clickable ${a.id === game.playerAlliance ? 'me' : ''} ${a === shown ? 'sel' : ''}`} onClick={() => setPicked(a.id)} title="Show its members">
                    <td>
                      <ClanLink owner={a.id} />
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
      {shown && <Members key={shown.id} game={game} a={shown} />}
    </>
  );
}

const MEMBER_COLUMNS = 3;

function Members({ game, a }: { game: GameState; a: Alliance }) {
  const [ref, fit] = useFit<HTMLUListElement>(27, 2);
  const size = (o: Owner) => villagesOf(game, o).length;
  // The leader first, then by size.
  const members = [a.members[0], ...a.members.slice(1).sort((p, q) => size(q) - size(p))];
  const paged = usePaged(members, Math.max(1, fit) * MEMBER_COLUMNS);
  return (
    <section className="alliance-members">
      <h3>
        <i className="swatch-dot" style={{ background: a.color }} /> Members of {a.name} <span className="muted small">founded {whenText(a.foundedAt)}</span>
      </h3>
      <ul ref={ref} className="member-list columns">
        {paged.items.map((o) => (
          <li key={o}>
            <ClanLink owner={o} />
            <span className="muted small">
              {size(o)} village{size(o) === 1 ? '' : 's'}{o === a.members[0] ? ', leads' : a.submitted.includes(o) ? ', submitted' : ''}
            </span>
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </section>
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
  const targets = sideStandings(game).sides.filter((s) => checkTarget(game, s.side).ok).slice(0, 30);
  return (
    <section className="panel your-alliance">
      <div className="row-between">
        <h2>
          <i className="swatch-dot" style={{ background: a.color }} /> {a.name} <Help to="topic:alliances" label="About alliances" />
        </h2>
        <button
          onClick={() => {
            if (confirm(`Leave ${a.name}? Its members will trust you less.`)) dispatch({ type: 'leaveAlliance' });
          }}
        >
          Leave
        </button>
      </div>
      <p className="small muted">
        {a.members.length - a.submitted.length} of {memberLimit(game)} places taken{a.submitted.length ? `, ${a.submitted.length} more submitted` : ''}. {leads ? 'You lead it.' : `Led by ${ownerName(game, a.members[0])}.`}
      </p>
      <label className="war-row small">
        <Icon name="assault" /> At war with{' '}
        {leads ? (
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
            {a.submitted.includes(o) && <span className="muted small"> submitted</span>}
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
