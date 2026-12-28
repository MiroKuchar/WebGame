import { hoursText, whenText } from '../../engine/calendar';
import { cellarCapacity } from '../../data/buildings';
import { realmMods } from '../../engine/realm';
import { useEffect, useMemo, useState } from 'react';
import { APPROACHES, defaultPlan, OPENINGS, type BattlePlan } from '../../data/tactics';
import { emptyUnits, UNIT_IDS, UNITS, type UnitCounts, type UnitId } from '../../data/units';
import { attackStrength, carryCapacity, totalUnits } from '../../engine/army';
import { advise } from '../../engine/combat/advisor';
import { estimateDefenders, estimateLoyalty } from '../../engine/intel';
import { attitude, findPact, ownerName } from '../../engine/diplomacy';
import { checkSend } from '../../engine/movement';
import { attitudeLabel, PERSONALITIES } from '../../data/tribes';
import { RESOURCE_INFO } from '../../data/resources';
import { RELICS } from '../../data/relics';
import { checkClaim, checkRelease, OASIS_QUIET_HOURS, OASIS_RANGE, oasisSlots } from '../../engine/oasis';
import { oasesHeldBy } from '../../engine/lookup';
import { canLead, leaderBonus } from '../../engine/warlord';
import type { ArmyMission, GameState, Village } from '../../engine/types';
import { population } from '../../engine/village';
import { distance, isExplored, terrainAt, villageAt } from '../../engine/world';
import { useGame, useGameState } from '../../store/gameStore';
import { BattlePlanner, PredictionPanel } from '../components/BattlePlanner';
import { usePrediction } from '../hooks/usePrediction';
import { useFit, usePaged } from '../hooks/useFit';
import { IntelPanel } from '../components/IntelPanel';
import { Pager } from '../components/Pager';
import { UnitList } from '../components/Units';
import { movementIcon, movementLabel } from '../format';
import { Icon } from '../icons/Icon';
import { Eta, RealDuration } from '../components/Eta';
import { useWiki } from '../../wiki/store';
import { OASIS_NAME, TERRAIN_NAME } from '../map/mapDraw';
import { villageKind } from '../map/villageKind';
import { VillagePicture } from '../map/VillagePicture';
import { WorldMap } from '../map/WorldMap';
import { ClanLink } from '../dossier/Links';
import { openVillage } from '../dossier/store';
import { allied } from '../../engine/alliance';
import { isSafe } from '../../engine/restart';
import { GuardNote } from '../components/GuardNote';
import { Guests, StationedTroops } from '../components/Support';

export function MapView({ village }: { village: Village }) {
  const game = useGameState();
  const selection = useGame((s) => s.mapSelection);
  const selectTile = useGame((s) => s.selectTile);
  const [warRoom, setWarRoom] = useState<{ targetId: string; mission: ArmyMission } | null>(null);
  const target = warRoom ? game.villages[warRoom.targetId] : undefined;

  return (
    <main className="map-view">
      <WorldMap
        game={game}
        home={village}
        activeId={village.id}
        selection={selection}
        onSelect={selectTile}
        hint="Click a village to scout or attack it. Drag to move, scroll to zoom. Red routes are enemy armies."
      />
      <aside className="map-side">
        <TilePanel game={game} home={village} selection={selection} onAct={(targetId, mission) => setWarRoom({ targetId, mission })} />
        <ArmiesPanel game={game} />
      </aside>
      {warRoom && target && (
        <WarRoom key={`${warRoom.targetId}-${village.id}`} game={game} home={village} target={target} initial={warRoom.mission} onClose={() => setWarRoom(null)} />
      )}
    </main>
  );
}

type Act = (targetId: string, mission: ArmyMission) => void;

function ActionButtons({ target, missions, onAct }: { target: Village; missions: ArmyMission[]; onAct: Act }) {
  return (
    <div className="send-actions">
      {missions.map((m) => (
        <button key={m} className={m === 'raid' || m === 'reinforce' || m === 'support' ? 'primary' : ''} onClick={() => onAct(target.id, m)}>
          <Icon name={MISSIONS[m].icon} /> {MISSIONS[m].label}
        </button>
      ))}
    </div>
  );
}

function TilePanel({ game, home, selection, onAct }: { game: GameState; home: Village; selection: { x: number; y: number } | null; onAct: Act }) {
  const setView = useGame((s) => s.setView);
  const setActive = useGame((s) => s.setActiveVillage);
  if (!selection) {
    return (
      <section className="panel">
        <h2>Map</h2>
        <p className="muted small">Select a village on the map. Scouts tell you what its walls hide.</p>
      </section>
    );
  }
  const { x, y } = selection;
  const w = game.world;
  if (!isExplored(w, x, y)) {
    return (
      <section className="panel">
        <h2>
          Unexplored ({x}, {y})
        </h2>
        <p className="muted small">Nobody from your tribe has been here. Armies reveal the land around their targets.</p>
      </section>
    );
  }
  const v = villageAt(game, x, y);
  if (!v) {
    return (
      <section className="panel">
        <h2>
          {TERRAIN_NAME[terrainAt(w, x, y)]} ({x}, {y})
        </h2>
        <p className="muted small">Empty land. Your tribe grows by winning over existing villages with Nobles.</p>
      </section>
    );
  }
  if (v.owner === 'player') {
    return (
      <section className="panel">
        <h2>
          {v.name} <span className="muted">your village{v.id === home.id ? ' (selected)' : ''}</span>
        </h2>
        <p className="muted small">
          {villageKind(v)}, {population(v)} people · ({x}, {y}) · loyalty {v.loyalty} · <UnitList units={v.troops} />
        </p>
        <div className="send-actions">
          <button
            onClick={() => {
              setActive(v.id);
              setView('village');
            }}
          >
            Go to village
          </button>
          <button onClick={() => openVillage(v.id)}>
            <Icon name="eye" /> Details
          </button>
          {v.id !== home.id && (
            <button className="primary" onClick={() => onAct(v.id, 'reinforce')}>
              <Icon name="reinforce" /> {MISSIONS.reinforce.label} from {home.name}
            </button>
          )}
        </div>
        <GuardNote game={game} v={v} />
        {v.guests && <Guests game={game} village={v} />}
      </section>
    );
  }

  if (v.oasis) return <OasisPanel game={game} home={home} oasis={v} onAct={onAct} />;

  const dist = distance(home, v);
  const tribe = v.owner !== 'barbarian' ? game.tribes[v.owner] : null;
  const pact = tribe ? findPact(game, 'player', tribe.id) : undefined;
  return (
    <section className="panel tile-panel">
      <VillagePicture game={game} v={v} width="5.2rem" />
      <h2>
        {v.name}{' '}
        {tribe ? (
          <span className="muted">
            <ClanLink owner={tribe.id} />
          </span>
        ) : (
          <span className="muted">{villageKind(v)}</span>
        )}
      </h2>
      <p className="muted small">
        {tribe && (
          <>
            {villageKind(v)}, {population(v)} people · <Icon name={PERSONALITIES[tribe.personality].icon} /> {PERSONALITIES[tribe.personality].name} ·{' '}
          </>
        )}({x}, {y}) ·{' '}
        {TERRAIN_NAME[terrainAt(w, x, y)]} · {dist.toFixed(1)} tiles from {home.name}
      </p>
      {v.relic && (
        <p className="relic-note small">
          <Icon name={RELICS[v.relic].icon} /> Keeps the <strong>{RELICS[v.relic].name}</strong>: {RELICS[v.relic].effect}. {v.owner === 'barbarian' ? 'Its guardians grow stronger with time.' : 'Whoever holds this village holds the relic.'}
        </p>
      )}
      {tribe && (
        <p className="small">
          {pact ? (
            <span className="rel ok"><Icon name="loyalty" /> Pact until {whenText(pact.until)}</span>
          ) : (
            <span className={attitude(tribe, 'player') < -15 ? 'rel warn' : 'rel'}>{attitudeLabel(attitude(tribe, 'player'))}</span>
          )}{' '}
          <button className="link" onClick={() => setView('tribes')}>
            Diplomacy
          </button>
        </p>
      )}
      <GuardNote game={game} v={v} />
      {isSafe(game, v.owner) && <p className="small rel ok">Started again: nobody may attack them until {whenText(game.safeUntil![v.owner]!)}.</p>}
      <StationedTroops game={game} at={v} />
      <IntelPanel game={game} village={v} />
      <div className="row-between">
        <ActionButtons target={v} missions={allied(game, 'player', v.owner) ? ['support', 'scout'] : ['scout', 'raid', 'assault']} onAct={onAct} />
        <button onClick={() => openVillage(v.id)} title="Everything you know about this village">
          <Icon name="eye" /> Details
        </button>
      </div>
    </section>
  );
}

/** The Hero leads battles and moves between your villages, but neither scouts nor stands guard for others. */
const heroMay = (mission: ArmyMission): boolean => mission !== 'scout' && mission !== 'support';

/** Which units may go on a mission: only Scouts scout, Nobles never raid, siege engines never reinforce far. */
const unitFits = (mission: ArmyMission, id: UnitId): boolean => {
  if (mission === 'scout') return id === 'scout';
  if (mission === 'reinforce') return true;
  if (mission === 'support') return id !== 'noble';
  if (mission === 'raid') return id !== 'scout' && id !== 'noble';
  return id !== 'scout';
};

const MISSIONS: Record<ArmyMission, { label: string; icon: string; help: string }> = {
  scout: {
    label: 'Scout',
    icon: 'scout',
    help: 'Scouts sneak in and report back. More survivors see more: 1 → rough troop count, 3 → exact troops and stores, 6 → hidden traits.',
  },
  raid: { label: 'Raid', icon: 'raid', help: 'Grab loot and pull back once the fight turns. Fewer losses on both sides.' },
  assault: {
    label: 'Assault',
    icon: 'assault',
    help: 'Fight to break the garrison. Defenders who lose are wiped out. Rams lower the wall, catapults damage a building, Nobles win the village over.',
  },
  support: { label: 'Support', icon: 'reinforce', help: 'They stand guard here and fight for the village, but stay yours: their home feeds them, and you can call them back.' },
  reinforce: { label: 'Reinforce', icon: 'reinforce', help: 'Move troops into this village for good. It will feed and command them.' },
};

/** Choosing troops, the plan and seeing the forecast, side by side over the map. */
function WarRoom({ game, home, target, initial, onClose }: { game: GameState; home: Village; target: Village; initial: ArmyMission; onClose: () => void }) {
  const dispatch = useGame((s) => s.dispatch);
  const own = target.owner === 'player';
  const missions: ArmyMission[] = own ? ['reinforce', 'support'] : allied(game, 'player', target.owner) ? ['support', 'scout'] : target.oasis ? ['raid', 'assault'] : ['scout', 'raid', 'assault'];
  const lead = canLead(game, home.id);
  const [withHero, setWithHero] = useState(false);
  const hero = withHero && lead.ok;
  const [troops, setTroops] = useState<UnitCounts>(emptyUnits());
  const [mission, setMission] = useState<ArmyMission>(initial);
  const [plan, setPlan] = useState<BattlePlan>(defaultPlan(initial === 'assault' ? 'assault' : 'raid'));
  const [advice, setAdvice] = useState<string | null>(null);
  const available = home.troops;

  // Esc closes the war room (the wiki or a menu above it closes first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.repeat || useWiki.getState().open || useGame.getState().menuOpen || document.querySelector('.modal-backdrop')) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Only units that fit the mission, and never more than are at home.
  const clamped = useMemo(() => {
    const out = emptyUnits();
    for (const id of UNIT_IDS) out[id] = unitFits(mission, id) ? Math.min(troops[id], available[id]) : 0;
    return out;
  }, [troops, available, mission]);

  const estimate = useMemo(() => estimateDefenders(game, target.id), [game, target.id]);
  const battleMission = mission === 'raid' || mission === 'assault' ? mission : null;
  const check = checkSend(game, home.id, target.id, clamped, mission, battleMission ? plan : undefined, hero && heroMay(mission));
  const leader = useMemo(() => (hero && battleMission ? leaderBonus(game.warlord, target) : undefined), [hero, battleMission, game.warlord, target]);
  // Loyalty when the army gets there: it recovers every turn on the way.
  const loyalty = estimateLoyalty(game, target.id, check.travel);
  // Cultures, relics and research of both sides; the Hiding Place as far as scouts have seen it.
  const realm = useMemo(() => realmMods(game, 'player', target), [game, target]);
  const hidden = cellarCapacity(game.intel[target.id]?.buildings?.levels.cellar ?? 0);
  const prediction = usePrediction(battleMission ?? 'raid', battleMission ? clamped : emptyUnits(), plan, estimate, loyalty, leader, realm, hidden);
  const count = totalUnits(clamped);

  const chooseMission = (m: ArmyMission) => {
    setMission(m);
    setAdvice(null);
    if (m === 'raid' || m === 'assault') setPlan({ ...plan, retreatAt: defaultPlan(m).retreatAt });
  };

  const askAdvisor = () => {
    if (!battleMission) return null;
    const a = advise({ mission: battleMission, attacker: clamped, defenders: estimate, traits: estimate.knownTraits, loyalty, leader, realm, hidden }, plan.retreatAt);
    const chosen = { ...a.plan, catapultTarget: plan.catapultTarget };
    setPlan(chosen);
    setAdvice(`${APPROACHES[a.plan.approach].name} + ${OPENINGS[a.plan.opening].name}: ${Math.round(a.prediction.winChance * 100)}% to win.`);
    return chosen;
  };

  const send = (withPlan: BattlePlan = plan) => {
    const leads = hero && heroMay(mission);
    dispatch({ type: 'sendArmy', fromId: home.id, toId: target.id, troops: clamped, mission, plan: battleMission ? withPlan : undefined, warlord: leads || undefined });
    onClose();
  };

  const unitsForMission = UNIT_IDS.filter((id) => available[id] > 0 && unitFits(mission, id));
  const heroHere = heroMay(mission) && !game.warlord.away && game.warlord.homeId === home.id;
  const bonus = leaderBonus(game.warlord, target);
  const setAll = (fill: boolean) => {
    const out = emptyUnits();
    if (fill) for (const id of unitsForMission) out[id] = available[id];
    setTroops(out);
  };

  return (
    <div className="war-room" role="dialog" aria-label={`Send troops to ${target.name}`}>
      <div className="war-head">
        <h2>
          {home.name} → {target.name} <span className="muted">{distance(home, target).toFixed(1)} tiles</span>
        </h2>
        <div className="segmented">
          {missions.map((m) => (
            <button key={m} className={mission === m ? 'active' : ''} onClick={() => chooseMission(m)}>
              <Icon name={MISSIONS[m].icon} /> {MISSIONS[m].label}
            </button>
          ))}
        </div>
        <button className="ghost" onClick={onClose} aria-label="Close">
          <Icon name="close" />
        </button>
      </div>
      <div className={battleMission ? 'war-cols three' : 'war-cols two'}>
        <section className="panel war-troops">
          <h3>Troops</h3>
          <p className="muted small">{MISSIONS[mission].help}</p>
          {unitsForMission.length === 0 ? (
            <p className="muted">{mission === 'scout' ? 'No Scouts at home. Train them at the Barracks (level 2).' : 'No suitable troops at home.'}</p>
          ) : (
            <>
              <div className="send-grid">
                {unitsForMission.map((id) => (
                  <label key={id} className="send-row">
                    <span className="send-name" title={UNITS[id].name}>
                      <Icon name={UNITS[id].icon} /> {UNITS[id].name}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={available[id]}
                      value={clamped[id]}
                      onChange={(e) => setTroops({ ...clamped, [id]: Math.max(0, Math.min(available[id], Math.floor(Number(e.target.value) || 0))) })}
                    />
                    <button className="ghost small-btn send-max" onClick={() => setTroops({ ...clamped, [id]: available[id] })}>
                      /{available[id].toLocaleString('en')}
                    </button>
                  </label>
                ))}
              </div>
              <div className="send-actions">
                <button className="link-btn" onClick={() => setAll(true)}>
                  all
                </button>
                <button className="link-btn" onClick={() => setAll(false)}>
                  none
                </button>
              </div>
            </>
          )}
          {heroHere && (
            <label className="hero-toggle" title={lead.ok ? 'Might adds attack, Cunning adds loot' : lead.reason}>
              <input type="checkbox" checked={hero} disabled={!lead.ok} onChange={(e) => setWithHero(e.target.checked)} />
              <span>
                <Icon name="hero" /> {game.warlord.name} leads{' '}
                {lead.ok ? (
                  battleMission ? (
                    <span className="muted small">
                      (attack ×{bonus.att.toFixed(2)}, loot ×{bonus.loot.toFixed(2)})
                    </span>
                  ) : (
                    <span className="muted small">(moves to {target.name} and stays)</span>
                  )
                ) : (
                  <span className="reason small">{lead.reason}</span>
                )}
              </span>
            </label>
          )}
          <div className="send-summary">
            {battleMission && <span title="Total attack"><Icon name="attack" /> {attackStrength(clamped)}</span>}
            {battleMission && <span title="Carry capacity"><Icon name="carry" /> {carryCapacity(clamped)}</span>}
            <span title={count > 0 || hero ? `Arrives ${whenText(game.time + check.travel)} (${hoursText(check.travel)} of game time)` : 'Travel time'}>
              ⏱ {count > 0 || hero ? <RealDuration hours={check.travel} /> : '—'}
            </span>
          </div>
          {!battleMission && (
            <>
              <button className="primary wide" disabled={!check.ok} onClick={() => send()}>
                {MISSIONS[mission].label} {target.name}
                {hero && mission === 'reinforce' && count === 0 ? ` (${game.warlord.name} alone)` : ''}
              </button>
              {!check.ok && (count > 0 || hero) && <p className="reason">{check.reason}</p>}
            </>
          )}
          {battleMission && (
            <div className="war-intel">
              <IntelPanel game={game} village={target} />
            </div>
          )}
        </section>

        {battleMission ? (
          <>
            <section className="panel war-plan">
              {count > 0 ? (
                <BattlePlanner troops={clamped} mission={battleMission} plan={plan} setPlan={setPlan} estimate={estimate} />
              ) : (
                <p className="muted">Choose troops first: the plans that fit them light up here.</p>
              )}
            </section>
            <section className="panel war-forecast">
              <h3>Forecast</h3>
              <PredictionPanel prediction={prediction} estimate={estimate} totalTroops={count} nobles={mission === 'assault' ? clamped.noble : 0} loyalty={loyalty} />
              {advice && <p className="advice"><Icon name="info" /> Advisor: {advice}</p>}
              <div className="send-actions bottom">
                <button onClick={askAdvisor} disabled={count === 0} title="Fill in the plan the Advisor thinks best, with what you know">
                  Ask Advisor
                </button>
                <button
                  onClick={() => {
                    const chosen = askAdvisor();
                    if (chosen) send(chosen);
                  }}
                  disabled={count === 0}
                  title="Send right away with the Advisor's plan"
                >
                  Auto-resolve
                </button>
                <button className="primary" disabled={!check.ok} onClick={() => send()}>
                  {mission === 'raid' ? 'Raid' : 'Assault'}
                </button>
              </div>
              {!check.ok && (count > 0 || hero) && <p className="reason">{check.reason}</p>}
            </section>
          </>
        ) : (
          <section className="panel">
            {mission === 'support' ? (
              <>
                <p className="muted">They answer to {home.name}, which goes on feeding them. Recall them from here or from the village's Troops panel.</p>
                {own ? <Guests game={game} village={target} /> : <StationedTroops game={game} at={target} />}
              </>
            ) : own ? (
              <p className="muted">Troops sent here stay for good: {target.name} will feed them and can send them on.</p>
            ) : (
              <IntelPanel game={game} village={target} />
            )}
          </section>
        )}
      </div>
    </div>
  );
}

function ArmiesPanel({ game }: { game: GameState }) {
  const selectTile = useGame((s) => s.selectTile);
  const own = game.movements.filter((m) => game.villages[m.homeId]?.owner === 'player');
  const [ref, rows] = useFit<HTMLUListElement>(27, 1);
  const paged = usePaged(own, rows);
  return (
    <section className="panel armies">
      <h2>Armies in the field</h2>
      <ul className="movements fill" ref={ref}>
        {own.length === 0 && <li className="muted small">None. Pick a target on the map.</li>}
        {paged.items.map((m) => {
          const target = game.villages[m.kind === 'return' ? m.fromId : m.toId];
          return (
            <li key={m.id} onClick={() => target && selectTile({ x: target.x, y: target.y })} className="clickable">
              <span className="mv-what">
                <Icon name={movementIcon(m)} /> {movementLabel(m)} {target?.name}
                {m.warlord && <span title={game.warlord.name}> <Icon name="hero" /></span>}
              </span>
              {m.merchants ? <span className="muted">{m.merchants} <Icon name="trade" /></span> : <UnitList units={m.troops} />}
              <Eta at={m.arriveAt} total={m.arriveAt - m.departAt} />
            </li>
          );
        })}
      </ul>
      <Pager {...paged} />
    </section>
  );
}

function OasisPanel({ game, home, oasis, onAct }: { game: GameState; home: Village; oasis: Village; onAct: Act }) {
  const dispatch = useGame((s) => s.dispatch);
  const o = oasis.oasis!;
  const res = RESOURCE_INFO[o.kind];
  const holder = o.holder ? game.villages[o.holder] : undefined;
  const beasts = totalUnits(oasis.troops);
  const claim = checkClaim(game, home.id, oasis.id);
  const release = checkRelease(game, oasis.id);
  const slots = oasisSlots(home.buildings.hall);
  const held = oasesHeldBy(game, home.id).length;
  const quietFor = o.clearedAt !== undefined ? OASIS_QUIET_HOURS - (game.time - o.clearedAt) : 0;
  return (
    <section className="panel tile-panel">
      <h2>
        {oasis.name} <span className="muted">{OASIS_NAME[o.tier]}</span>
      </h2>
      <p className="muted small">
        ({oasis.x}, {oasis.y}) · {TERRAIN_NAME[terrainAt(game.world, oasis.x, oasis.y)]} · {distance(home, oasis).toFixed(1)} tiles from {home.name}
      </p>
      <p className="small">
        Holding it gives a village within {OASIS_RANGE} tiles{' '}
        <strong>
          +{o.bonus * 100}% <Icon name={res.icon} /> {res.name}
        </strong>
        .
      </p>
      {beasts > 0 ? (
        <>
          <p className="small">
            Beasts roam in the open, so you can count them without scouts: <UnitList units={oasis.troops} />
          </p>
          <p className="muted small">Slay them for hides and meat. An unclaimed oasis fills up again after {OASIS_QUIET_HOURS} quiet hours.</p>
          <ActionButtons target={oasis} missions={['raid', 'assault']} onAct={onAct} />
        </>
      ) : holder ? (
        <p className="small">
          Held by <strong>{holder.name}</strong>
          {holder.owner !== 'player' && ` (${ownerName(game, holder.owner)})`}.
        </p>
      ) : (
        <p className="good small">
          Cleared. Nobody holds it yet{quietFor > 0 ? `; beasts drift back in ${hoursText(quietFor)}` : ''}.
        </p>
      )}
      {holder?.owner === 'player' ? (
        <button disabled={!release.ok} onClick={() => confirm(`Give up ${oasis.name}?`) && dispatch({ type: 'releaseOasis', oasisId: oasis.id })}>
          Release
        </button>
      ) : (
        beasts === 0 &&
        !holder && (
          <>
            <button className="primary" disabled={!claim.ok} onClick={() => dispatch({ type: 'claimOasis', villageId: home.id, oasisId: oasis.id })}>
              Claim for {home.name}
            </button>
            {!claim.ok && <p className="reason">{claim.reason}</p>}
          </>
        )
      )}
      <p className="muted small">
        {home.name} holds {held} of {slots} oas{slots === 1 ? 'is' : 'es'} (one more at Main Building 5, 10 and 15).
      </p>
    </section>
  );
}
