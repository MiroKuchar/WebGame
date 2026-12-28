import { fmt } from '../charts/chartUtils';
import { stationedAbroad } from '../../engine/guests';
import { GuardNote } from '../components/GuardNote';
import { Guests, StationedTroops } from '../components/Support';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { BUILDING_IDS, BUILDINGS, EXCHANGE_RATE, MERCHANT_CAPACITY, merchantsFor, wallBonus } from '../../data/buildings';
import { RESOURCE_INFO, RESOURCE_KEYS, zeroResources, type ResourceKey, type Resources } from '../../data/resources';
import { TRAINING_BUILDINGS, UNIT_IDS, UNITS, type TrainingBuilding, type UnitId } from '../../data/units';
import { DOCTRINE_IDS, DOCTRINES } from '../../data/tactics';
import { checkTrain, totalExpansionSlots, totalUnits, trainingHoursLeft, unitsUpkeep, usedExpansionSlots } from '../../engine/army';
import { checkExchange, checkSendResources, exchangeLeft, exchangeReturn, merchantsAvailable, merchantsNeeded } from '../../engine/market';
import { oasisSlots } from '../../engine/oasis';
import { oasesHeldBy } from '../../engine/lookup';
import { unitCost } from '../../engine/realm';
import { guardBonus, warlordAt } from '../../engine/warlord';
import { describeStrength } from '../../engine/barbarians';
import { ownerName } from '../../engine/diplomacy';
import { builders, checkUpgrade, currentLevel, pendingLevel, targetName } from '../../engine/construction';
import type { ConstructionTarget, GameState, Village } from '../../engine/types';
import type { BuildingId } from '../../data/buildings';
import { netProduction, playerVillages, popPerLevel, population, storageCaps } from '../../engine/village';
import { useGame, useGameState } from '../../store/gameStore';
import { Cost } from '../components/Cost';
import { GuideBanner } from '../components/GuidePanel';
import { effectAt } from '../effects';
import { Help } from '../components/Help';
import { Pager } from '../components/Pager';
import { UnitList } from '../components/Units';
import { VillageScene } from '../village/VillageScene';
import { useFit, usePaged } from '../hooks/useFit';
import { movementIcon, movementLabel } from '../format';
import { Medallion, UnitStats } from '../kit/Kit';
import { VillageReports } from '../dossier/DossierOverlay';
import { showOnMap } from '../dossier/store';
import { Icon } from '../icons/Icon';
import { Eta, RealDuration } from '../components/Eta';
import { clockOf, dayOf, whenText } from '../../engine/calendar';
import { checkResearch, RESEARCHABLE, researchLevel, researchOf, smithyLevel } from '../../engine/research';
import { RESEARCH_MAX, RESEARCH_STEP, researchCap, researchFactor } from '../../data/research';

type SideTab = 'selected' | 'troops' | 'queue' | 'log';

/** Set while an observer looks at a clan's village: everything shows, nothing can be ordered. */
const Watching = createContext(false);

export function VillageView({ village, header }: { village: Village; header?: ReactNode }) {
  const watching = header !== undefined;
  const [selected, setSelected] = useState<ConstructionTarget>({ type: 'building', id: 'hall' });
  const [tab, setTab] = useState<SideTab>('selected');
  const [names, setNames] = useState(false);
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'l') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement) return;
      setNames((n) => !n);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const game = useGameState();
  const incoming = threatsTo(game, village, watching).length;
  const queued = village.queue.length + TRAINING_BUILDINGS.reduce((s, b) => s + village.training[b].length, 0);

  const select = (t: ConstructionTarget) => {
    setSelected(t);
    setTab('selected');
  };

  const tabs: { id: SideTab; label: string; badge?: number; warn?: boolean }[] = [
    { id: 'selected', label: targetName(village, selected) },
    { id: 'troops', label: 'Troops', badge: incoming || undefined, warn: incoming > 0 },
    { id: 'queue', label: 'Queue', badge: queued || undefined },
    { id: 'log', label: watching ? 'Battles' : 'Log' },
  ];

  return (
    <Watching.Provider value={watching}>
      <main className="village-view">
        <div className="scene-col">
          {header ?? <GuideBanner />}
          <div className="scene-wrap">
            <VillageScene game={game} village={village} selected={selected} onSelect={select} showNames={names} />
            <button className={names ? 'scene-toggle on' : 'scene-toggle'} onClick={() => setNames(!names)} title="Show every name (L)">
              Names
            </button>
          </div>
        </div>
        <aside className="panel side-tabs">
          <nav className="subtabs">
            {tabs.map((t) => (
              <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
                {t.label}
                {t.badge !== undefined && <span className={t.warn ? 'badge warn' : 'badge'}>{t.badge}</span>}
              </button>
            ))}
          </nav>
          <div className="side-body">
            {tab === 'selected' && <SelectedPanel game={game} village={village} target={selected} onSelect={select} />}
            {tab === 'troops' && <TroopsPanel game={game} village={village} />}
            {tab === 'queue' && <QueuePanel game={game} village={village} />}
            {tab === 'log' && (watching ? <VillageReports game={game} id={village.id} /> : <EventLog villageId={village.id} />)}
          </div>
        </aside>
      </main>
    </Watching.Provider>
  );
}

/** Armies and Scouts on their way to do harm here. An observer sees them all; the player, those a Watchtower spotted. */
const threatsTo = (game: GameState, v: Village, all: boolean) =>
  game.movements.filter((m) =>
    m.toId === v.id && m.homeId !== v.id && (all ? (m.kind === 'raid' || m.kind === 'assault' || m.kind === 'scout') && game.villages[m.homeId]?.owner !== v.owner : m.spotted && m.kind !== 'return'),
  );

const TRAINS: Partial<Record<string, TrainingBuilding>> = { barracks: 'barracks', stable: 'stable', workshop: 'workshop', lodge: 'lodge' };

function SelectedPanel({ game, village, target, onSelect }: { game: GameState; village: Village; target: ConstructionTarget; onSelect: (t: ConstructionTarget) => void }) {
  const trains = target.type === 'building' ? TRAINS[target.id] : undefined;
  const isHall = target.type === 'building' && target.id === 'hall';
  const watching = useContext(Watching);
  const isMarket = target.type === 'building' && target.id === 'market' && !watching;
  const isSmithy = target.type === 'building' && target.id === 'smithy';
  return (
    <div className="selected-panel">
      <Details game={game} village={village} target={target} />
      {trains && <TrainPanel game={game} village={village} building={trains} />}
      {isMarket && <MarketPanel game={game} village={village} />}
      {isHall && <BuildList game={game} village={village} onSelect={onSelect} />}
      {isSmithy && <ResearchPanel game={game} village={village} />}
      {!trains && !isMarket && !isHall && !isSmithy && <Overview game={game} village={village} />}
    </div>
  );
}

/** Every building of the village: its level, or what it still needs. New buildings start here. */
function BuildList({ game, village, onSelect }: { game: GameState; village: Village; onSelect: (t: ConstructionTarget) => void }) {
  const watching = useContext(Watching);
  const [ref, rows] = useFit<HTMLUListElement>(34, 3);
  const ids = BUILDING_IDS.filter((id) => id !== 'hall');
  const paged = usePaged(ids, rows);
  return (
    <section className="build-list">
      <h3>Buildings</h3>
      <ul ref={ref}>
        {paged.items.map((id) => {
          const target: ConstructionTarget = { type: 'building', id };
          const level = village.buildings[id];
          const check = checkUpgrade(game, village, target);
          const req = BUILDINGS[id].requires ?? {};
          const missing = (Object.keys(req) as BuildingId[]).filter((b) => village.buildings[b] < (req[b] ?? 0));
          const busy = pendingLevel(village, target) > level;
          return (
            <li key={id} className={level === 0 && missing.length ? 'locked' : ''}>
              <button className="build-row" onClick={() => onSelect(target)}>
                <Icon name={id} size="1.4rem" />
                <span className="build-name">{BUILDINGS[id].name}</span>
                <span className="build-state">
                  {busy ? (
                    <span className="good">building…</span>
                  ) : level > 0 ? (
                    <span className="level-pill">Lv {level}</span>
                  ) : missing.length ? (
                    <span className="muted small">needs {missing.map((b) => `${BUILDINGS[b].name} ${req[b]}`).join(', ')}</span>
                  ) : (
                    <span className={check.ok && !watching ? 'good small' : 'muted small'}>{watching ? 'not built' : 'can be built'}</span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <Pager {...paged} />
    </section>
  );
}

/** The village at a glance, under the details when there is room. */
function Overview({ game, village }: { game: GameState; village: Village }) {
  const net = netProduction(game, village);
  const caps = storageCaps(village);
  return (
    <section className="overview">
      <h3>{village.name} at a glance</h3>
      <div className="kv">
        <span className="muted">Each hour</span>
        <span className="cost">
          {RESOURCE_KEYS.map((k) => (
            <span key={k} className={net[k] < 0 ? 'cost-item short' : 'cost-item'} title={RESOURCE_INFO[k].name}>
              <Icon name={RESOURCE_INFO[k].icon} /> {net[k] >= 0 ? '+' : ''}
              {net[k]}
            </span>
          ))}
        </span>
        <span className="muted">Storage</span>
        <span>
          Warehouse {caps.timber} · Granary {caps.grain}
        </span>
        <span className="muted">People</span>
        <span>{population(village)}</span>
        <span className="muted">Troops</span>
        <UnitList units={village.troops} />
        <span className="muted">Wall</span>
        <span>{village.buildings.wall > 0 ? `level ${village.buildings.wall}, defenders +${Math.round((wallBonus(village.buildings.wall) - 1) * 100)}%` : 'none'}</span>
      </div>
    </section>
  );
}

function Details({ game, village, target }: { game: GameState; village: Village; target: ConstructionTarget }) {
  const watching = useContext(Watching);
  const dispatch = useGame((s) => s.dispatch);
  const level = currentLevel(village, target);
  const check = checkUpgrade(game, village, target);
  const def = target.type === 'building' ? BUILDINGS[target.id] : null;
  const isMax = !check.ok && check.reason === 'Maximum level reached';

  const upgrade = () =>
    dispatch(
      target.type === 'field'
        ? { type: 'upgradeField', villageId: village.id, kind: target.kind }
        : { type: 'upgradeBuilding', villageId: village.id, buildingId: target.id },
    );

  return (
    <section className="details">
      <div className="details-head">
        <Medallion icon={target.type === 'field' ? RESOURCE_INFO[target.kind].icon : target.id} size="lg" />
        <div className="details-title">
          <h2>
            {targetName(village, target)}
            <Help to={target.type === 'field' ? `field:${target.kind}` : `building:${target.id}`} />
          </h2>
          <span className={level > 0 ? 'level-pill' : 'level-pill none'}>{level > 0 ? `Level ${level}` : 'Not built'}</span>
          {def && <p className="muted small clamp2">{def.description}</p>}
        </div>
      </div>
      <div className="effect-compare">
        <div>
          <span className="effect-label">Now</span>
          <span className="effect-value">{effectAt(target, level)}</span>
        </div>
        {!isMax && (
          <>
            <Icon name="forward" className="effect-arrow" />
            <div className="next">
              <span className="effect-label">Level {check.toLevel}</span>
              <span className="effect-value">{effectAt(target, check.toLevel)}</span>
            </div>
          </>
        )}
      </div>
      {isMax ? (
        <p className="muted small">Maximum level reached.</p>
      ) : (
        <div className="upgrade-box">
          <Cost cost={check.cost} have={village.resources} />
          <span className="muted small">
            <Icon name="hourglass" /> <RealDuration hours={check.hours} /> · <Icon name="population" /> +{popPerLevel(target)}
          </span>
          {!watching && (
            <button className="primary" disabled={!check.ok} onClick={upgrade}>
              {level === 0 && check.toLevel === 1 ? 'Build' : `Upgrade to ${check.toLevel}`}
            </button>
          )}
          {!check.ok && !watching && <span className="reason">{check.reason}</span>}
        </div>
      )}
    </section>
  );
}

function TrainPanel({ game, village, building }: { game: GameState; village: Village; building: TrainingBuilding }) {
  const watching = useContext(Watching);
  const dispatch = useGame((s) => s.dispatch);
  const [counts, setCounts] = useState<Partial<Record<UnitId, number>>>({});
  const units = UNIT_IDS.filter((id) => UNITS[id].building === building && !UNITS[id].wild);
  const queue = village.training[building];
  const doneAt = village.settledAt + trainingHoursLeft(game, village, building);
  const built = village.buildings[building] > 0;

  return (
    <section className="train">
      <div className="row-between">
        <h3>{watching ? 'Troops from here' : 'Train'}</h3>
        {building === 'lodge' && (
          <span className="muted small" title="Each extra village and each Noble takes a slot">
            Noble slots {usedExpansionSlots(game, village.owner)}/{totalExpansionSlots(game, village.owner)}
          </span>
        )}
        {queue.length > 0 && (
          <span className="muted small">
            {queue.reduce((s, t) => s + t.remaining, 0)} in training · <Eta at={doneAt} />
          </span>
        )}
      </div>
      {!built && <p className="muted small">{watching ? `No ${BUILDINGS[building].name} yet.` : `Build the ${BUILDINGS[building].name} first.`}</p>}
      <div className="train-list">
        {units.map((id) => {
          const def = UNITS[id];
          const count = counts[id] ?? 1;
          const check = checkTrain(game, village, id, count);
          const locked = village.buildings[building] < def.buildingLevel;
          return (
            <div key={id} className={locked ? 'train-row locked' : 'train-row'} title={def.description}>
              <Medallion icon={def.icon} size="sm" />
              <span className="train-name">
                {def.name}
                <Help to={`unit:${id}`} />
                {village.troops[id] > 0 && <span className="owned"> ×{village.troops[id]}</span>}
              </span>
              <UnitStats id={id} compact />
              {locked ? (
                <span className="reason small train-ctrl">Needs {BUILDINGS[building].name} level {def.buildingLevel}</span>
              ) : watching ? (
                <span className="train-ctrl">
                  <Cost cost={unitCost(game, village.owner, id)} />
                </span>
              ) : (
                <span className="train-ctrl">
                  <Cost cost={unitCost(game, 'player', id)} have={village.resources} />
                  <input
                    type="number"
                    min={1}
                    value={count}
                    aria-label={`${def.name} to train`}
                    onChange={(e) => setCounts({ ...counts, [id]: Math.max(1, Number(e.target.value) || 1) })}
                  />
                  <button className="ghost small-btn" onClick={() => setCounts({ ...counts, [id]: Math.max(1, check.maxAffordable) })} title="As many as you can afford">
                    max {check.maxAffordable}
                  </button>
                  <button
                    className="primary small-btn"
                    disabled={!check.ok}
                    title={check.ok ? '' : check.reason}
                    onClick={() => dispatch({ type: 'train', villageId: village.id, unitId: id, count })}
                  >
                    Train
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The Smithy: research one soldier at a time, for the whole tribe. */
function ResearchPanel({ game, village }: { game: GameState; village: Village }) {
  const watching = useContext(Watching);
  const dispatch = useGame((s) => s.dispatch);
  const job = researchOf(game, village.owner).job;
  const smithy = smithyLevel(game, village.owner);
  const [ref, rows] = useFit<HTMLDivElement>(58, 2);
  const paged = usePaged(RESEARCHABLE as UnitId[], rows);
  return (
    <section className="train">
      <div className="row-between">
        <h3>
          Research <Help to="topic:research" />
        </h3>
        <span className="muted small">
          Up to level {researchCap(smithy)} · +{RESEARCH_STEP * 100}% per level
        </span>
      </div>
      {job && (
        <div className="research-job">
          <Medallion icon={UNITS[job.unit].icon} size="sm" />
          <span>
            <b>{UNITS[job.unit].plural}</b> → level {job.toLevel}
          </span>
          <Eta at={job.finishAt} total={job.totalHours} />
          {!watching && (
            <button className="ghost small-btn" onClick={() => dispatch({ type: 'cancelResearch' })} title="Cancel and get everything back">
              Cancel
            </button>
          )}
        </div>
      )}
      {smithy === 0 && <p className="muted small">{watching ? `No ${BUILDINGS.smithy.name} yet.` : `Build the ${BUILDINGS.smithy.name} first.`}</p>}
      <div className="train-list" ref={ref}>
        {paged.items.map((id) => {
          const def = UNITS[id];
          const level = researchLevel(game, village.owner, id);
          const check = checkResearch(game, village.id, id);
          const maxed = level >= RESEARCH_MAX;
          return (
            <div key={id} className="train-row research-row" title={def.description}>
              <Medallion icon={def.icon} size="sm" />
              <span className="train-name">
                {def.name}
                <span className="research-pips" aria-label={`Research level ${level} of ${RESEARCH_MAX}`}>
                  {Array.from({ length: RESEARCH_MAX }, (_, i) => (
                    <i key={i} className={i < level ? 'on' : job?.unit === id && i === level ? 'busy' : ''} />
                  ))}
                </span>
              </span>
              <span className="muted small">{maxed ? 'Fully researched' : `+${Math.round((researchFactor(level + 1) - 1) * 100)}% · `}{!maxed && <RealDuration hours={check.hours} />}</span>
              {!maxed && !watching && (
                <span className="train-ctrl">
                  <Cost cost={check.cost} have={village.resources} />
                  <button
                    className="primary small-btn"
                    disabled={!check.ok}
                    title={check.ok ? '' : check.reason}
                    onClick={() => dispatch({ type: 'research', villageId: village.id, unitId: id })}
                  >
                    Research
                  </button>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <Pager {...paged} />
    </section>
  );
}

function MarketPanel({ game, village }: { game: GameState; village: Village }) {
  const dispatch = useGame((s) => s.dispatch);
  const others = playerVillages(game).filter((v) => v.id !== village.id);
  const [toId, setToId] = useState<string>(others[0]?.id ?? '');
  const [goods, setGoods] = useState<Resources>(zeroResources());
  const [give, setGive] = useState<ResourceKey>('timber');
  const [get, setGet] = useState<ResourceKey>('ore');
  const [amount, setAmount] = useState(100);
  if (village.buildings.market === 0) return null;

  const target = others.find((v) => v.id === toId) ?? others[0];
  const sendCheck = target ? checkSendResources(game, village.id, target.id, goods) : null;
  const exCheck = checkExchange(village, give, get, amount);
  const resSelect = (value: ResourceKey, set: (k: ResourceKey) => void, label: string) => (
    <select value={value} aria-label={label} onChange={(e) => set(e.target.value as ResourceKey)}>
      {RESOURCE_KEYS.map((k) => (
        <option key={k} value={k}>
          {RESOURCE_INFO[k].name}
        </option>
      ))}
    </select>
  );

  return (
    <section className="market">
      <h3>
        Trade <span className="muted small">{Math.round(EXCHANGE_RATE * 100)}% back · {exchangeLeft(village)} left this hour</span>
      </h3>
      <div className="exchange-row">
        <input type="number" min={1} value={amount} aria-label="Amount to trade" onChange={(e) => setAmount(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
        {resSelect(give, setGive, 'Give')}
        <span>→ {exchangeReturn(amount)}</span>
        {resSelect(get, setGet, 'Get')}
        <button
          className="primary small-btn"
          disabled={!exCheck.ok}
          title={exCheck.ok ? '' : exCheck.reason}
          onClick={() => dispatch({ type: 'exchange', villageId: village.id, give, get, amount })}
        >
          Trade
        </button>
      </div>

      <h3>
        Send goods{' '}
        {others.length > 0 && (
          <span className="muted small">
            {merchantsAvailable(game, village)}/{merchantsFor(village.buildings.market)} merchants free · {MERCHANT_CAPACITY} each
          </span>
        )}
      </h3>
      {others.length === 0 ? (
        <p className="muted small">Merchants can carry goods once your tribe holds a second village.</p>
      ) : (
        <>
          <div className="goods">
            <select value={target?.id} aria-label="Send to" onChange={(e) => setToId(e.target.value)}>
              {others.map((v) => (
                <option key={v.id} value={v.id}>
                  to {v.name}
                </option>
              ))}
            </select>
            {RESOURCE_KEYS.map((k) => (
              <label key={k} title={`${RESOURCE_INFO[k].name}: room for ${target ? storageCaps(target)[k] - target.resources[k] : 0} there`}>
                <Icon name={RESOURCE_INFO[k].icon} />
                <input
                  type="number"
                  min={0}
                  value={goods[k]}
                  onChange={(e) => setGoods({ ...goods, [k]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                />
              </label>
            ))}
          </div>
          <div className="row-between">
            <span className="muted small">
              {merchantsNeeded(goods)} merchant{merchantsNeeded(goods) === 1 ? '' : 's'} · {sendCheck ? <RealDuration hours={sendCheck.travel} /> : '?'} on the road · what does not fit comes back
            </span>
            <button
              className="primary small-btn"
              disabled={!sendCheck?.ok}
              title={sendCheck && !sendCheck.ok ? sendCheck.reason : ''}
              onClick={() => {
                dispatch({ type: 'sendResources', fromId: village.id, toId: target!.id, resources: goods });
                setGoods(zeroResources());
              }}
            >
              Send
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function TroopsPanel({ game, village }: { game: GameState; village: Village }) {
  const watching = useContext(Watching);
  const setView = useGame((s) => s.setView);
  const dispatch = useGame((s) => s.dispatch);
  const away = game.movements.filter((m) => m.homeId === village.id);
  const incoming = threatsTo(game, village, watching);
  const abroad = stationedAbroad(game, village);
  const upkeep = unitsUpkeep(village.troops) + away.reduce((s, m) => s + unitsUpkeep(m.troops), 0) + abroad.reduce((s, g) => s + unitsUpkeep(g.troops), 0);
  const [ref, rows] = useFit<HTMLUListElement>(27, 1);
  const paged = usePaged(away, rows);

  return (
    <div className="troops-panel">
      {incoming.length > 0 && (
        <div className="incoming">
          {incoming.slice(0, 3).map((m) => (
            <p key={m.id}>
              <Icon name="warning" /> {attackerLabel(game, m.homeId)} <strong>{game.villages[m.homeId]?.name}</strong>:{' '}
              {watching ? `${totalUnits(m.troops)} ${m.kind === 'scout' ? 'Scouts' : 'troops'}` : describeStrength(totalUnits(m.troops), village.buildings.watchtower)}, {m.kind === 'scout' ? 'here' : 'strikes'} in <Eta at={m.arriveAt} />.
            </p>
          ))}
          {incoming.length > 3 && <p className="small">…and {incoming.length - 3} more.</p>}
        </div>
      )}
      <GuardNote game={game} v={village} />
      <div className="kv">
        <span className="muted">At home</span>
        <UnitList units={village.troops} />
        {village.guests && (
          <>
            <span className="muted">Guests</span>
            <Guests game={game} village={village} />
          </>
        )}
        <span className="muted">Upkeep</span>
        <span><Icon name="grain" /> {fmt(Math.round(upkeep))} an hour</span>
        {!watching && warlordAt(game, village.id) && (
          <>
            <span className="muted">Hero</span>
            <span>
              <Icon name="hero" />{' '}
              <button className="link" onClick={() => setView('warlord')}>
                {game.warlord.name}
              </button>{' '}
              health {game.warlord.health}
              {guardBonus(game, village) > 1 ? ` · defense ×${guardBonus(game, village).toFixed(2)}` : ''}
            </span>
          </>
        )}
        <OasesLine game={game} village={village} />
      </div>

      <h3>
        Defensive doctrine <Help to={`doctrine:${village.doctrine}`} />
      </h3>
      {watching && (
        <p className="small">
          <Icon name={DOCTRINES[village.doctrine].icon} /> <strong>{DOCTRINES[village.doctrine].name}</strong>: {DOCTRINES[village.doctrine].description}
        </p>
      )}
      <div className="doctrine-grid">
        {!watching && DOCTRINE_IDS.map((d) => (
          <button
            key={d}
            className={village.doctrine === d ? 'option selected' : 'option'}
            title={DOCTRINES[d].description}
            onClick={() => dispatch({ type: 'setDoctrine', villageId: village.id, doctrine: d })}
          >
            <span className="option-name">
              <Icon name={DOCTRINES[d].icon} /> {DOCTRINES[d].name}
              <Help to={`doctrine:${d}`} />
            </span>
            <span className="option-desc">{DOCTRINES[d].description}</span>
          </button>
        ))}
      </div>
      {!watching && village.buildings.watchtower === 0 && <p className="muted small">Without a Watchtower you will not see attacks coming.</p>}

      <div className="row-between">
        <h3>Away from home</h3>
        {!watching && (
          <button className="link-btn" onClick={() => setView('map')}>
            Send troops on the map
          </button>
        )}
      </div>
      <StationedTroops game={game} from={village} />
      <ul className="movements fill" ref={ref}>
        {away.length === 0 && abroad.length === 0 && <li className="muted small">No one is away.</li>}
        {paged.items.map((m) => (
          <li key={m.id}>
            <span className="mv-what">
              <Icon name={movementIcon(m)} /> {movementLabel(m)} {game.villages[m.kind === 'return' ? m.fromId : m.toId]?.name}
            </span>
            {m.merchants ? <span className="muted">{m.merchants} <Icon name="trade" /></span> : <UnitList units={m.troops} />}
            <Eta at={m.arriveAt} total={m.arriveAt - m.departAt} />
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </div>
  );
}

function QueuePanel({ game, village }: { game: GameState; village: Village }) {
  const watching = useContext(Watching);
  const dispatch = useGame((s) => s.dispatch);
  const training = TRAINING_BUILDINGS.flatMap((b) => village.training[b].map((t, i) => ({ b, t, i })));
  return (
    <div className="queue-panel">
      <h3>
        Construction <span className="muted small">{builders(village)} builders</span>
      </h3>
      {village.queue.length === 0 && <p className="muted small">{watching ? 'Its builders are idle.' : 'Builders are idle. Pick a field or building in the village.'}</p>}
      <ol className="queue">
        {village.queue.map((q, i) => (
          <li key={i}>
            <span>
              {targetName(village, q.target)} → {q.toLevel}
            </span>
            {q.finishAt !== undefined ? <Eta at={q.finishAt} total={q.totalHours} /> : <span className="muted" title="Waiting for a free builder">waiting · <RealDuration hours={q.totalHours} /></span>}
            {!watching && (
              <button
                className="ghost danger"
                title={q.finishAt !== undefined ? 'Cancel (75% back)' : 'Cancel (all back)'}
                onClick={() => dispatch({ type: 'cancelQueueItem', villageId: village.id, index: i })}
              >
                <Icon name="close" />
              </button>
            )}
          </li>
        ))}
      </ol>
      <h3>Training</h3>
      {training.length === 0 && <p className="muted small">Nobody is training.</p>}
      <ol className="queue">
        {training.map(({ b, t, i }) => (
          <li key={`${b}-${i}`}>
            <span>
              <Icon name={UNITS[t.unitId].icon} /> {t.remaining} {UNITS[t.unitId].name}
            </span>
            {i === 0 ? <Eta at={village.settledAt + trainingHoursLeft(game, village, b)} /> : <span className="muted">waiting</span>}
            {!watching && (
              <button
                className="ghost danger"
                title="Cancel (untrained units are refunded)"
                onClick={() => dispatch({ type: 'cancelTraining', villageId: village.id, building: b, index: i })}
              >
                <Icon name="close" />
              </button>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}

function EventLog({ villageId }: { villageId: string }) {
  const log = useGame((s) => s.game?.log ?? []);
  const openReport = useGame((s) => s.openReport);
  const entries = log.filter((e) => !e.villageId || e.villageId === villageId).reverse();
  const [ref, rows] = useFit<HTMLUListElement>(25, 3);
  const paged = usePaged(entries, rows);
  return (
    <div className="log">
      <ul ref={ref}>
        {paged.items.map((e, i) => (
          <li key={i} className={`log-${e.kind}`} title={e.text}>
            <span className="log-turn" title={whenText(e.at)}>{dayOf(e.at)}·{clockOf(e.at)}</span>
            <span className="log-text">{e.text}</span>
            {e.reportId && (
              <button className="link-btn" onClick={() => openReport(e.reportId!)}>
                report
              </button>
            )}
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </div>
  );
}

/** "War party from" for barbarians, "Army of <tribe> from" for rival tribes. */
function attackerLabel(game: GameState, homeId: string): string {
  const owner = game.villages[homeId]?.owner;
  return owner && owner !== 'barbarian' && owner !== 'player' ? `Army of ${ownerName(game, owner)} from` : 'War party from';
}

/** The oases this village holds and the bonus they give. */
function OasesLine({ game, village }: { game: GameState; village: Village }) {
  const watching = useContext(Watching);
  const held = oasesHeldBy(game, village.id);
  const slots = oasisSlots(village.buildings.hall);
  if (held.length === 0 && slots === 0) return null;
  return (
    <>
      <span className="muted">
        Oases {held.length}/{slots}
      </span>
      <span>
        {held.length === 0 && <span className="muted small">{watching ? 'none held' : 'Clear an oasis within 7 tiles, then claim it on the map.'}</span>}
        {held.map((o, i) => (
          <span key={o.id}>
            {i > 0 && ', '}
            <button
              className="link"
              onClick={() => showOnMap(o.x, o.y)}
            >
              {o.name}
            </button>{' '}
            +{o.oasis!.bonus * 100}% <Icon name={RESOURCE_INFO[o.oasis!.kind].icon} />
          </span>
        ))}
      </span>
    </>
  );
}
