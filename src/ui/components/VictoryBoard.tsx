import { DOMINION_HOLD_HOURS, DOMINION_SHARE } from '../../data/alliances';
import { RELIC_HOLD_HOURS, RELIC_IDS, RELICS, RELICS_TO_WIN } from '../../data/relics';
import { dominionCountdown, relicCountdown, sideRelics } from '../../engine/realm';
import { membersOf, sideOf, sideStandings, villagesToRule } from '../../engine/alliance';
import { hoursText } from '../../engine/calendar';
import { ownerName } from '../../engine/diplomacy';
import { relicHolder } from '../../engine/world';
import type { GameState, Side } from '../../engine/types';
import { ClanLink, VillageLink } from '../dossier/Links';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { Help } from './Help';
import { Pager } from './Pager';

const pct = (x: number) => `${(100 * x).toFixed(x > 0 && x < 0.1 ? 1 : 0)}%`;

/** Every way to win and lose, and how near each side is. The same board serves the player and the observer. */
export function VictoryBoard({ game }: { game: GameState }) {
  const { total, sides } = sideStandings(game);
  const need = villagesToRule(total);
  const mine = game.observer ? null : sideOf(game, 'player');
  const [ref, fit] = useFit<HTMLDivElement>(30, 3);
  const paged = usePaged(sides, Math.max(1, fit - 1));
  const lead = sides[0];
  const relicCount = (s: Side) => sideRelics(game, s).length;
  const name = (s: Side) => (s === mine && s === 'player' ? 'Your tribe' : ownerName(game, s));

  return (
    <div className="victory-board">
      <div className="victory-roads">
        <section className="road">
          <h3>
            <Icon name="crown" /> Rule the land
          </h3>
          <ul>
            <li>
              One side holds <b>{pct(DOMINION_SHARE)} of all settled villages</b>: {need} of {total} right now.
            </li>
            <li>
              It keeps them for <b>{DOMINION_HOLD_HOURS} game hours</b> in a row. Falling below stops the count.
            </li>
          </ul>
          <Status game={game} side={game.dominion?.side} left={dominionCountdown(game)} idle={lead ? `Nearest: ${name(lead.side)} with ${lead.villages}, ${Math.max(0, need - lead.villages)} short.` : ''} />
        </section>
        <section className="road">
          <h3>
            <Icon name="relic" /> Hold the relics
          </h3>
          <ul>
            <li>
              One side holds <b>{RELICS_TO_WIN} of the {RELIC_IDS.length} relics</b>. A relic belongs to whoever owns its shrine.
            </li>
            <li>
              It keeps them for <b>{RELIC_HOLD_HOURS} game hours</b> in a row.
            </li>
          </ul>
          <Status game={game} side={game.relicRace?.side} left={relicCountdown(game)} idle="Nobody holds enough relics." />
        </section>
        <section className="road">
          <h3>
            <Icon name="tribes" /> Who counts
          </h3>
          <ul>
            <li>
              A <b>side</b> is a whole alliance, or a clan that stands alone. An alliance wins together, every member of it.
            </li>
            <li>
              <b>Settled villages</b> belong to a clan{game.observer ? '' : ' or to you'}. Barbarian villages, guarded shrines and oases don't count.
            </li>
            {!game.observer && <li>You lose when another side wins{game.ironman ? ', or with your last village' : ''}.</li>}
            <li>A clan that loses its last village starts again elsewhere, alone{game.observer || game.ironman ? '' : '; so do you'}.</li>
          </ul>
        </section>
      </div>
      <div className="relic-strip">
        {RELIC_IDS.map((r) => {
          const shrine = relicHolder(game, r);
          return (
            <span key={r} title={RELICS[r].effect}>
              <Icon name={RELICS[r].icon} /> <b>{RELICS[r].name}</b>
              <Help to={`relic:${r}`} />
              <br />
              <span className="small">{shrine && <VillageLink id={shrine.id} />}</span>
              <br />
              <span className="small">{shrine && shrine.owner !== 'barbarian' ? <ClanLink owner={shrine.owner} /> : <span className="muted">still guarded</span>}</span>
            </span>
          );
        })}
      </div>
      <div ref={ref} className="fill-body">
        <table className="ledger-table victory-table">
          <thead>
            <tr>
              <th>Side</th>
              <th title="Clans on this side">Clans</th>
              <th title="Settled villages held">Villages</th>
              <th className="share-cell">Share of the land, goal {pct(DOMINION_SHARE)}</th>
              <th title={`Relics held; ${RELICS_TO_WIN} win`}>Relics</th>
            </tr>
          </thead>
          <tbody>
            {paged.items.map((s) => (
              <tr key={s.side} className={s.side === mine ? 'me' : ''}>
                <td>
                  <ClanLink owner={s.side} />
                  {s.side === mine && s.side !== 'player' && <span className="rel ok">yours</span>}
                </td>
                <td>{membersOf(game, s.side).length}</td>
                <td>{s.villages}</td>
                <td className="share-cell">
                  <span className="share-bar" title={`${s.villages} of ${total} villages; ${need} rule the land`}>
                    <i style={{ width: `${100 * s.share}%` }} />
                    <em style={{ left: `${100 * DOMINION_SHARE}%` }} />
                  </span>
                  {pct(s.share)}
                </td>
                <td>
                  {relicCount(s.side)}/{RELICS_TO_WIN}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager {...paged} />
    </div>
  );
}

function Status({ game, side, left, idle }: { game: GameState; side: Side | undefined; left: number | null; idle: string }) {
  if (!side || left === null) return <p className="road-status muted">{idle}</p>;
  const mine = !game.observer && side === sideOf(game, 'player');
  return (
    <p className={`road-status ${mine || game.observer ? 'good' : 'bad'}`}>
      <Icon name="hourglass" /> {mine ? 'Your side wins' : `${ownerName(game, side)} wins`} in {hoursText(left)}.
    </p>
  );
}
