import { whenText } from '../../engine/calendar';
import { RELICS_TO_WIN, RELIC_HOLD_HOURS } from '../../data/relics';
import { isTribe, ownerName, rankings, standing } from '../../engine/diplomacy';
import { villagesOf } from '../../engine/lookup';
import { DOMINION_HOLD_HOURS } from '../../data/alliances';
import { membersOf, onSide, sideOf, sideStandings } from '../../engine/alliance';
import { relicsOf } from '../../engine/realm';
import { RELICS } from '../../data/relics';
import { useGame, useGameState } from '../../store/gameStore';
import { Emblem } from '../components/Emblem';
import { Icon } from '../icons/Icon';

/** Shown when the game ends: a victory (relics or dominion) or a defeat (fallen, or a rival's relic victory). */
export function EndScreen() {
  const game = useGameState();
  const quit = useGame((s) => s.quitToMenu);
  const dispatch = useGame((s) => s.dispatch);
  const o = game.outcome!;
  const won = o.kind === 'relicWin' || o.kind === 'dominion';
  const top = rankings(game)[0];
  const leader = top && isTribe(top.owner) ? game.tribes[top.owner] : null;
  const fall = [...game.log].reverse().find((e) => e.kind === 'warning' && e.text.includes('has fallen to'));
  const mine = standing(game, 'player').population;
  const by = o.by ?? sideOf(game, 'player');
  const { sides } = sideStandings(game);
  const share = Math.round(100 * (sides.find((s) => s.side === by)?.share ?? 0));
  const together = won && membersOf(game, by).length > 1 && onSide(game, by, 'player');
  const us = together ? `your alliance, ${ownerName(game, by)},` : 'your tribe';

  const title = {
    relicWin: 'The relics are yours',
    dominion: 'Dominion',
    defeat: 'Your tribe is scattered',
    relicLoss: 'Another side rules the land',
    dominionLoss: 'Another side rules the land',
  }[o.kind];
  const line = {
    relicWin: `On ${whenText(o.at)} ${us} had held ${RELICS_TO_WIN} relics for ${RELIC_HOLD_HOURS} hours. Every hearth in the land now pays you homage.`,
    dominion: `On ${whenText(o.at)}, ${us} held ${share}% of all settled villages, and had kept them for ${DOMINION_HOLD_HOURS} hours. None can stand against you.`,
    dominionLoss: `On ${whenText(o.at)}, ${o.by ? ownerName(game, o.by) : 'a rival'} held ${share}% of all settled villages, and had kept them for ${DOMINION_HOLD_HOURS} hours.`,
    defeat: `On ${whenText(o.at)} your last village fell.`,
    relicLoss: `On ${whenText(o.at)}, ${o.by ? ownerName(game, o.by) : 'a rival'} had held ${RELICS_TO_WIN} relics for ${RELIC_HOLD_HOURS} hours and claimed the land.`,
  }[o.kind];

  return (
    <div className={won ? 'menu victory' : 'menu defeat'}>
      {won && <Emblem size={130} />}
      <h1>{title}</h1>
      <div className="panel end-card">
        <p className="tagline">{line}</p>
        {o.kind === 'defeat' && fall && <p className="muted">{fall.text}</p>}
        {o.kind === 'defeat' && leader && (
          <p className="muted">
            {leader.name}, led by {leader.chieftain}, now rules these lands.
          </p>
        )}
        <div className="end-stats">
          <span>
            <strong>{villagesOf(game, 'player').length}</strong> villages
          </span>
          <span>
            <strong>{mine}</strong> people
          </span>
          <span>
            <strong>{relicsOf(game, 'player').length ? relicsOf(game, 'player').map((r) => <Icon key={r} name={RELICS[r].icon} />) : '—'}</strong> relics
          </span>
          <span>
            <strong>{game.warlord.level}</strong> Hero level
          </span>
          <span>
            <strong>{game.reports.filter((r) => r.kind === 'battle' && r.attackerOwner === 'player' && r.attackerWon).length}</strong> recent victories
          </span>
        </div>
        <div className="menu-actions">
          {won && (
            <button className="primary" onClick={() => dispatch({ type: 'playOn' })}>
              Keep playing
            </button>
          )}
          <button className={won ? '' : 'primary'} onClick={quit}>
            Back to menu
          </button>
        </div>
        {(o.kind === 'relicLoss' || o.kind === 'dominionLoss') && <p className="muted small">Tip: take a village or a shrine from the leading side before the count runs out, or join it while it still has room.</p>}
        {!won && game.ironman && (
          <p className="muted small">
            <Icon name="assault" /> Ironman: this game’s save has been erased.
          </p>
        )}
      </div>
    </div>
  );
}
