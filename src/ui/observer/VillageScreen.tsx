import { useMemo } from 'react';
import { RESOURCE_KEYS } from '../../data/resources';
import { PHASE_NAME, ROLE_NAME } from '../../engine/aiPlan';
import { villagesOf } from '../../engine/diplomacy';
import type { GameState, TribeId, Village } from '../../engine/types';
import { netProduction, population, storageCaps } from '../../engine/village';
import { fmt } from '../charts/chartUtils';
import { LiveResource } from '../components/TopBar';
import { ClanLink } from '../dossier/Links';
import { openVillage, showOnMap } from '../dossier/store';
import { Icon } from '../icons/Icon';
import { VillageView } from '../screens/VillageView';
import { useObserver } from './store';

/** Any clan's village as its own ruler sees it, to look at but not to touch. */
export function VillageScreen({ game, village }: { game: GameState; village: Village }) {
  return <VillageView village={village} header={<VillageHeader game={game} village={village} />} />;
}

function VillageHeader({ game, village }: { game: GameState; village: Village }) {
  const enter = useObserver((s) => s.enter);
  const setTab = useObserver((s) => s.setTab);
  const net = netProduction(game, village);
  const caps = storageCaps(village);
  const clan = village.owner === 'player' || village.owner === 'barbarian' ? null : game.tribes[village.owner];
  const siblings = clan ? villagesOf(game, clan.id) : [village];
  const at = siblings.findIndex((v) => v.id === village.id);
  const step = (by: number) => enter(siblings[(at + by + siblings.length) % siblings.length].id);
  // The menu lists villages by clan, the living clans in their usual order.
  const owners = game.villageOrder.map((id) => game.villages[id].owner).join();
  const groups = useMemo(
    () => game.tribeOrder.map((id: TribeId) => ({ id, name: game.tribes[id].name, villages: villagesOf(game, id) })).filter((g) => g.villages.length > 0),
    // Only a change of hands alters the menu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game.gameId, owners],
  );
  const role = clan?.ai?.roles[village.id];

  return (
    <header className="panel watch-head">
      <div className="watch-row">
        <button onClick={() => setTab('villages')} title="Back to the list of villages (2)">
          <Icon name="back" /> All villages
        </button>
        <div className="watch-switch">
          <button className="ghost icon-btn" disabled={siblings.length < 2} onClick={() => step(-1)} title="Previous village of this clan" aria-label="Previous village of this clan">
            ‹
          </button>
          <select value={village.id} onChange={(e) => enter(e.target.value)} aria-label="Village">
            {!clan && <option value={village.id}>{village.name}</option>}
            {groups.map((g) => (
              <optgroup key={g.id} label={g.name}>
                {g.villages.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <button className="ghost icon-btn" disabled={siblings.length < 2} onClick={() => step(1)} title="Next village of this clan" aria-label="Next village of this clan">
            ›
          </button>
        </div>
        <span className="watch-who small">
          <ClanLink owner={village.owner} />
          {clan?.ai && (
            <>
              {role && <span className={`role-tag ${role}`} title="What the clan uses this village for">{ROLE_NAME[role]}</span>}
              <span className="muted" title="How far the clan's plan has come">
                {PHASE_NAME[clan.ai.phase]}
              </span>
            </>
          )}
        </span>
        <span className="spacer" />
        <button onClick={() => openVillage(village.id)}>
          <Icon name="eye" /> Details
        </button>
        <button onClick={() => showOnMap(village.x, village.y)}>
          <Icon name="map" /> Show on map
        </button>
      </div>
      <div className="watch-row stores">
        {RESOURCE_KEYS.map((k) => (
          <LiveResource key={k} village={village} k={k} net={net[k]} cap={caps[k]} />
        ))}
        <span className="spacer" />
        <span className="small" title="People">
          <Icon name="population" /> {fmt(population(village))}
        </span>
        <span className="small" title="Loyalty: at 0 the village changes hands">
          <Icon name="loyalty" /> {Math.floor(village.loyalty)}
        </span>
      </div>
    </header>
  );
}
