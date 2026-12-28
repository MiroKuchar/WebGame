import { hoursText } from '../../engine/calendar';
import { estimateLoyalty } from '../../engine/intel';
import { intelFor } from '../../engine/world';
import type { GameState, Village } from '../../engine/types';
import { RESOURCE_INFO, RESOURCE_KEYS } from '../../data/resources';
import { TRAITS } from '../../data/traits';
import { UNIT_IDS, UNITS } from '../../data/units';
import { Help } from './Help';
import { Icon } from '../icons/Icon';

const ago = (game: GameState, at: number) => {
  const a = game.time - at;
  return a < 1 / 60 ? 'just now' : `${hoursText(a)} ago`;
};

/** Everything the player knows about a village. */
export function IntelPanel({ game, village }: { game: GameState; village: Village }) {
  const intel = intelFor(game, village.id);
  const t = intel.troops;
  const exact = t && UNIT_IDS.every((u) => t.min[u] === t.max[u]);
  const traitSlots = intel.traitsComplete ? 0 : Math.max(1, 3 - intel.traits.length);

  return (
    <div className="intel">
      <h3>
        Intel <Help to="topic:scouting" label="About scouting" />
      </h3>
      {!t ? (
        <p className="muted">No scout has been here. Send Scouts to learn about the garrison.</p>
      ) : (
        <>
          <p className="muted small">
            Troops {exact ? 'counted exactly' : 'estimated'} {ago(game, t.at)}
            {intel.wall && ` · Wall level ${intel.wall.level}`}
            {intel.loyalty && ` · Loyalty ~${estimateLoyalty(game, village.id)}`}
          </p>
          <table className="unit-table compact">
            <tbody>
              <tr>
                {UNIT_IDS.filter((u) => t.max[u] > 0).map((u) => (
                  <td key={u} title={UNITS[u].name}>
                    <Icon name={UNITS[u].icon} /> {t.min[u] === t.max[u] ? t.min[u] : `${t.min[u]}–${t.max[u]}`}
                  </td>
                ))}
                {UNIT_IDS.every((u) => t.max[u] === 0) && <td className="muted">no troops</td>}
              </tr>
            </tbody>
          </table>
        </>
      )}
      {intel.resources && (
        <p className="small">
          <span className="muted">Stores {ago(game, intel.resources.at)}:</span>{' '}
          <span className="cost">
            {RESOURCE_KEYS.map((k) => (
              <span key={k}>
                <Icon name={RESOURCE_INFO[k].icon} /> {Math.round(intel.resources!.amount[k])}
              </span>
            ))}
          </span>
        </p>
      )}

      <div className="traits">
        {intel.traits.map((id) => (
          <span key={id} className={`trait ${TRAITS[id].kind}`} title={`${TRAITS[id].description} ${TRAITS[id].effect}`}>
            <Icon name={TRAITS[id].icon} /> {TRAITS[id].name}
            <Help to={`trait:${id}`} />
          </span>
        ))}
        {Array.from({ length: traitSlots }, (_, i) => (
          <span key={`u${i}`} className="trait unknown" title="6 surviving Scouts reveal every trait">
            ? unknown
          </span>
        ))}
      </div>
      {!intel.traitsComplete && <p className="muted small">Hidden traits can swing a battle. 6 surviving Scouts reveal them all.</p>}
    </div>
  );
}
