import { ownerName } from '../../engine/diplomacy';
import { stationedAbroad } from '../../engine/guests';
import type { GameState, Village } from '../../engine/types';
import { playerVillages } from '../../engine/village';
import { useGame } from '../../store/gameStore';
import { VillageLink } from '../dossier/Links';
import { Icon } from '../icons/Icon';
import { UnitList } from './Units';

/** Troops of other villages that stand guard in this one. */
export function Guests({ game, village }: { game: GameState; village: Village }) {
  return (
    <ul className="support-list">
      {Object.entries(village.guests ?? {}).map(([homeId, troops]) => {
        const home = game.villages[homeId];
        return (
          <li key={homeId}>
            <span>
              <Icon name="reinforce" /> <VillageLink id={homeId} />
              {home && home.owner !== village.owner && <span className="muted"> of {ownerName(game, home.owner)}</span>}
            </span>
            <UnitList units={troops} />
          </li>
        );
      })}
    </ul>
  );
}

/** The player's troops that stand guard elsewhere: from one village, or (with `at`) all of those in one place. */
export function StationedTroops({ game, from, at }: { game: GameState; from?: Village; at?: Village }) {
  const dispatch = useGame((s) => s.dispatch);
  const posts = (from ? [from] : playerVillages(game)).flatMap((home) => stationedAbroad(game, home).map((s) => ({ ...s, home }))).filter((s) => !at || s.host.id === at.id);
  if (!posts.length) return null;
  return (
    <ul className="support-list">
      {posts.map(({ home, host, troops }) => (
        <li key={`${home.id}-${host.id}`}>
          <span>
            <Icon name="reinforce" /> {at ? <>Yours, from <VillageLink id={home.id} /></> : <>On guard in <VillageLink id={host.id} /></>}
          </span>
          <UnitList units={troops} />
          {!game.observer && (
            <button className="small-btn" onClick={() => dispatch({ type: 'recallTroops', homeId: home.id, hostId: host.id })} title={`Bring them home to ${home.name}`}>
              Recall
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
