import { RESOURCE_KEYS } from '../../data/resources';
import { whenText } from '../../engine/calendar';
import type { BattleReport, GameState, Report } from '../../engine/types';
import { fmt } from '../charts/chartUtils';
import { Pager } from '../components/Pager';
import { useFit, usePaged } from '../hooks/useFit';
import { Icon } from '../icons/Icon';
import { VillageLink } from './Links';
import { openReportAnywhere } from './store';

/** Reports matching a filter, newest first; click one to read it. */
export function ReportList({ game, filter, empty }: { game: GameState; filter: (r: Report) => boolean; empty: string }) {
  const list = game.reports.filter(filter).reverse();
  const [ref, rows] = useFit<HTMLUListElement>(34, 3);
  const paged = usePaged(list, rows);
  return (
    <section className="dossier-card fill">
      <ul ref={ref} className="dossier-reports">
        {list.length === 0 && <li className="muted small empty">{empty}</li>}
        {paged.items.map((r) => (
          <li key={r.id} className="clickable" onClick={() => openReportAnywhere(r.id)} title="Read the report">
            <span className="muted small">{whenText(r.at)}</span>
            {r.kind === 'scout' ? (
              <>
                <Icon name="scout" />
                <span>
                  Scouts from <VillageLink id={r.attackerVillageId} /> at <VillageLink id={r.targetVillageId} />
                </span>
                <span className={r.seen ? 'good small' : 'bad small'}>{r.seen ? 'seen' : 'caught'}</span>
              </>
            ) : (
              <BattleLine r={r} />
            )}
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </section>
  );
}

function BattleLine({ r }: { r: BattleReport }) {
  const loot = RESOURCE_KEYS.reduce((n, k) => n + r.loot[k], 0);
  // Green or red only from the player's side; others' battles stay neutral.
  const mine = r.attackerOwner === 'player' ? r.attackerWon : r.defenderOwner === 'player' ? !r.attackerWon : undefined;
  const tone = mine === undefined ? 'muted small' : mine ? 'good small' : 'bad small';
  const result = r.captured ? 'captured' : r.attackerWon ? (r.mission === 'raid' ? 'raiders won' : 'stormed') : 'held';
  return (
    <>
      <Icon name={r.mission === 'raid' ? 'raid' : 'assault'} />
      <span>
        <VillageLink id={r.attackerVillageId} /> {r.mission === 'raid' ? 'raided' : 'assaulted'} <VillageLink id={r.defenderVillageId} />
      </span>
      <span className={tone}>
        {result}
        {loot > 0 && ` · ${fmt(loot)} loot`}
      </span>
    </>
  );
}

/** The last few reports matching a filter, as plain lines (the Battles tab has them all). */
export function RecentBattles({ game, filter }: { game: GameState; filter: (r: Report) => boolean }) {
  const list = game.reports.filter(filter).slice(-4).reverse();
  if (!list.length) return null;
  return (
    <>
      <h3>Latest battles</h3>
      <ul className="dossier-reports recent">
        {list.map((r) => (
          <li key={r.id} className="clickable" onClick={() => openReportAnywhere(r.id)} title="Read the report">
            <span className="muted small">{whenText(r.at)}</span>
            {r.kind === 'scout' ? (
              <>
                <Icon name="scout" />
                <span>
                  Scouts at <VillageLink id={r.targetVillageId} />
                </span>
                <span className={r.seen ? 'good small' : 'bad small'}>{r.seen ? 'seen' : 'caught'}</span>
              </>
            ) : (
              <BattleLine r={r} />
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
