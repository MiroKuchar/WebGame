import { useState } from 'react';
import {
  BUILDINGS,
  EXCHANGE_PER_LEVEL,
  EXCHANGE_RATE,
  expansionSlots,
  hallSpeedFactor,
  MERCHANT_CAPACITY,
  merchantsFor,
  storageCapacity,
  wallBonus,
  watchtowerWarning,
} from '../../data/buildings';
import { fieldOutput } from '../../data/fields';
import { RESOURCE_INFO, RESOURCE_KEYS, zeroResources, type ResourceKey, type Resources } from '../../data/resources';
import { TRAINING_BUILDINGS, trainingPointsPerTurn, UNIT_IDS, UNITS, type TrainingBuilding, type UnitId } from '../../data/units';
import { DOCTRINE_IDS, DOCTRINES } from '../../data/tactics';
import { checkTrain, totalExpansionSlots, totalUnits, trainingTurnsLeft, unitsUpkeep, usedExpansionSlots } from '../../engine/army';
import { checkExchange, checkSendResources, exchangeLeft, exchangeReturn, merchantsAvailable, merchantsNeeded } from '../../engine/market';
import { oasesHeldBy, oasisSlots } from '../../engine/oasis';
import { trainingSpeed, unitCost } from '../../engine/realm';
import { guardBonus, warlordAt } from '../../engine/warlord';
import { describeStrength } from '../../engine/barbarians';
import { ownerName } from '../../engine/diplomacy';
import { builders, checkUpgrade, currentLevel, isBuilding, targetName } from '../../engine/construction';
import type { ConstructionTarget, GameState, Village } from '../../engine/types';
import { netProduction, playerVillages, popPerLevel, population, storageCaps } from '../../engine/village';
import { useGame, useGameState } from '../../store/gameStore';
import { Cost } from '../components/Cost';
import { GuideBanner } from '../components/GuidePanel';
import { Pager } from '../components/Pager';
import { UnitList } from '../components/Units';
import { VillageScene } from '../components/VillageScene';
import { useFit, usePaged } from '../hooks/useFit';
import { movementLabel } from '../format';

type SideTab = 'selected' | 'troops' | 'queue' | 'log';

export function VillageView({ village }: { village: Village }) {
  const [selected, setSelected] = useState<ConstructionTarget>({ type: 'building', id: 'hall' });
  const [tab, setTab] = useState<SideTab>('selected');
  const game = useGameState();
  const incoming = game.movements.filter((m) => m.toId === village.id && m.spotted && m.homeId !== village.id && m.kind !== 'return').length;
  const queued = village.queue.length + TRAINING_BUILDINGS.reduce((s, b) => s + village.training[b].length, 0);

  const select = (t: ConstructionTarget) => {
    setSelected(t);
    setTab('selected');
  };

  const tabs: { id: SideTab; label: string; badge?: number; warn?: boolean }[] = [
    { id: 'selected', label: targetName(village, selected) },
    { id: 'troops', label: 'Troops', badge: incoming || undefined, warn: incoming > 0 },
    { id: 'queue', label: 'Queue', badge: queued || undefined },
    { id: 'log', label: 'Chronicle' },
  ];

  return (
    <main className="village-view">
      <div className="scene-col">
        <GuideBanner />
        <div className="scene-wrap">
          <VillageScene game={game} village={village} selected={selected} onSelect={select} />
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
          {tab === 'selected' && <SelectedPanel game={game} village={village} target={selected} />}
          {tab === 'troops' && <TroopsPanel game={game} village={village} />}
          {tab === 'queue' && <QueuePanel game={game} village={village} />}
          {tab === 'log' && <EventLog villageId={village.id} />}
        </div>
      </aside>
    </main>
  );
}

/** What a field or building does at a given level. */
function effectAt(target: ConstructionTarget, level: number): string {
  if (target.type === 'field') {
    return `${fieldOutput(target.kind, level)} ${RESOURCE_INFO[target.kind].name.toLowerCase()} per turn`;
  }
  switch (target.id) {
    case 'hall':
      return `Building ${Math.round((1 - hallSpeedFactor(level)) * 100)}% faster · ${level >= 10 ? 3 : 2} builders · ${oasisSlots(level)} oasis slot${oasisSlots(level) === 1 ? '' : 's'}`;
    case 'warehouse':
      return `Stores ${storageCapacity(level)} wood, clay and iron`;
    case 'granary':
      return `Stores ${storageCapacity(level)} grain`;
    case 'wall':
      return level === 0 ? 'No wall' : `Defenders +${Math.round((wallBonus(level) - 1) * 100)}%`;
    case 'watchtower':
      return level === 0 ? 'No warning: attacks arrive unseen' : `Spots attacks ${watchtowerWarning(level)} turn${watchtowerWarning(level) > 1 ? 's' : ''} ahead`;
    case 'barracks':
    case 'stable':
    case 'workshop':
      return level === 0 ? 'Not built' : `${trainingPointsPerTurn(level)} training points per turn`;
    case 'market':
      return level === 0 ? 'No merchants' : `${merchantsFor(level)} merchants · trade up to ${level * EXCHANGE_PER_LEVEL} a turn`;
    case 'lodge':
      return level === 0 ? 'Not built' : `${expansionSlots(level)} Noble slot${expansionSlots(level) > 1 ? 's' : ''} · ${trainingPointsPerTurn(level)} training points per turn`;
  }
}

const TRAINS: Partial<Record<string, TrainingBuilding>> = { barracks: 'barracks', stable: 'stable', workshop: 'workshop', lodge: 'lodge' };

function SelectedPanel({ game, village, target }: { game: GameState; village: Village; target: ConstructionTarget }) {
  const trains = target.type === 'building' ? TRAINS[target.id] : undefined;
  return (
    <div className="selected-panel">
      <Details game={game} village={village} target={target} />
      {trains && <TrainPanel game={game} village={village} building={trains} />}
      {target.type === 'building' && target.id === 'market' && <MarketPanel game={game} village={village} />}
      {!trains && !(target.type === 'building' && target.id === 'market') && <Overview game={game} village={village} />}
    </div>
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
        <span className="muted">Each turn</span>
        <span className="cost">
          {RESOURCE_KEYS.map((k) => (
            <span key={k} className={net[k] < 0 ? 'cost-item short' : 'cost-item'} title={RESOURCE_INFO[k].name}>
              {RESOURCE_INFO[k].icon} {net[k] >= 0 ? '+' : ''}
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
      <h3>
        {target.type === 'field' && `${RESOURCE_INFO[target.kind].icon} `}
        {targetName(village, target)} <span className="muted">level {level}</span>
      </h3>
      {def && <p className="muted small">{def.description}</p>}
      <div className="effect-grid">
        <span className="muted">Now</span>
        <span>{effectAt(target, level)}</span>
        {!isMax && (
          <>
            <span className="muted">Level {check.toLevel}</span>
            <span>{effectAt(target, check.toLevel)}</span>
          </>
        )}
      </div>
      {isMax ? (
        <p className="muted small">Maximum level reached.</p>
      ) : (
        <div className="upgrade-box">
          <Cost cost={check.cost} have={village.resources} />
          <span className="muted small">
            ⏱ {check.turns} turn{check.turns > 1 ? 's' : ''} · 👥 +{popPerLevel(target)}
          </span>
          <button className="primary" disabled={!check.ok} onClick={upgrade}>
            {level === 0 && check.toLevel === 1 ? 'Build' : `Upgrade to ${check.toLevel}`}
          </button>
          {!check.ok && <span className="reason">{check.reason}</span>}
        </div>
      )}
    </section>
  );
}

function TrainPanel({ game, village, building }: { game: GameState; village: Village; building: TrainingBuilding }) {
  const dispatch = useGame((s) => s.dispatch);
  const [counts, setCounts] = useState<Partial<Record<UnitId, number>>>({});
  const units = UNIT_IDS.filter((id) => UNITS[id].building === building && !UNITS[id].wild);
  const queue = village.training[building];
  const turnsLeft = trainingTurnsLeft(village, building, trainingSpeed(game, 'player', building));
  const built = village.buildings[building] > 0;

  return (
    <section className="train">
      <div className="row-between">
        <h3>Train</h3>
        {building === 'lodge' && (
          <span className="muted small" title="Each extra village and each Noble takes a slot">
            Noble slots {usedExpansionSlots(game)}/{totalExpansionSlots(game)}
          </span>
        )}
        {queue.length > 0 && (
          <span className="muted small">
            {queue.reduce((s, t) => s + t.remaining, 0)} in training · {turnsLeft} turn{turnsLeft === 1 ? '' : 's'}
          </span>
        )}
      </div>
      {!built && <p className="muted small">Build the {BUILDINGS[building].name} first.</p>}
      <div className="train-list">
        {units.map((id) => {
          const def = UNITS[id];
          const count = counts[id] ?? 1;
          const check = checkTrain(game, village, id, count);
          const locked = village.buildings[building] < def.buildingLevel;
          return (
            <div key={id} className={locked ? 'train-row locked' : 'train-row'} title={def.description}>
              <span className="train-name">
                {def.icon} {def.name}
                {village.troops[id] > 0 && <span className="muted"> ×{village.troops[id]}</span>}
              </span>
              <span className="muted small stats" title="Attack · defense vs infantry / cavalry / archers · speed · carry · grain upkeep">
                ⚔️{def.attack} 🛡️{def.defInf}/{def.defCav}/{def.defArch} 👣{def.speed} 🎒{def.carry} 🌾{def.upkeep}
              </span>
              {locked ? (
                <span className="reason small train-ctrl">Needs {BUILDINGS[building].name} level {def.buildingLevel}</span>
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
          {RESOURCE_INFO[k].icon} {RESOURCE_INFO[k].name}
        </option>
      ))}
    </select>
  );

  return (
    <section className="market">
      <h3>
        Trade <span className="muted small">{Math.round(EXCHANGE_RATE * 100)}% back · {exchangeLeft(village)} left this turn</span>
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
                {RESOURCE_INFO[k].icon}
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
              {merchantsNeeded(goods)} merchant{merchantsNeeded(goods) === 1 ? '' : 's'} · {sendCheck?.travel ?? '?'} turn(s) · what does not fit comes back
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
  const setView = useGame((s) => s.setView);
  const dispatch = useGame((s) => s.dispatch);
  const away = game.movements.filter((m) => m.homeId === village.id);
  const incoming = game.movements.filter((m) => m.toId === village.id && m.spotted && m.homeId !== village.id && m.kind !== 'return');
  const upkeep = unitsUpkeep(village.troops) + away.reduce((s, m) => s + unitsUpkeep(m.troops), 0);
  const [ref, rows] = useFit<HTMLUListElement>(27, 1);
  const paged = usePaged(away, rows);

  return (
    <div className="troops-panel">
      {incoming.length > 0 && (
        <div className="incoming">
          {incoming.slice(0, 3).map((m) => (
            <p key={m.id}>
              ⚠ {attackerLabel(game, m.homeId)} <strong>{game.villages[m.homeId]?.name}</strong>:{' '}
              {describeStrength(totalUnits(m.troops), village.buildings.watchtower)}, strikes when day {m.arriveTurn - 1} ends.
            </p>
          ))}
          {incoming.length > 3 && <p className="small">…and {incoming.length - 3} more.</p>}
        </div>
      )}
      <div className="kv">
        <span className="muted">At home</span>
        <UnitList units={village.troops} />
        <span className="muted">Upkeep</span>
        <span>🌾 {upkeep} a turn</span>
        {warlordAt(game, village.id) && (
          <>
            <span className="muted">Hero</span>
            <span>
              👑{' '}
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

      <h3>Defensive doctrine</h3>
      <div className="doctrine-grid">
        {DOCTRINE_IDS.map((d) => (
          <button
            key={d}
            className={village.doctrine === d ? 'option selected' : 'option'}
            title={DOCTRINES[d].description}
            onClick={() => dispatch({ type: 'setDoctrine', villageId: village.id, doctrine: d })}
          >
            <span className="option-name">
              {DOCTRINES[d].icon} {DOCTRINES[d].name}
            </span>
            <span className="option-desc">{DOCTRINES[d].description}</span>
          </button>
        ))}
      </div>
      {village.buildings.watchtower === 0 && <p className="muted small">Without a Watchtower you will not see attacks coming.</p>}

      <div className="row-between">
        <h3>Away from home</h3>
        <button className="link-btn" onClick={() => setView('map')}>
          Send troops on the map
        </button>
      </div>
      <ul className="movements fill" ref={ref}>
        {away.length === 0 && <li className="muted small">No one is away.</li>}
        {paged.items.map((m) => (
          <li key={m.id}>
            <span className="mv-what">
              {movementLabel(m)} {game.villages[m.kind === 'return' ? m.fromId : m.toId]?.name}
            </span>
            {m.merchants ? <span className="muted">{m.merchants} 🐪</span> : <UnitList units={m.troops} />}
            <span className="muted">day {m.arriveTurn}</span>
          </li>
        ))}
      </ul>
      <Pager {...paged} />
    </div>
  );
}

function QueuePanel({ game, village }: { game: GameState; village: Village }) {
  const dispatch = useGame((s) => s.dispatch);
  const training = TRAINING_BUILDINGS.flatMap((b) => village.training[b].map((t, i) => ({ b, t, i })));
  return (
    <div className="queue-panel">
      <h3>
        Construction <span className="muted small">{builders(village)} builders</span>
      </h3>
      {village.queue.length === 0 && <p className="muted small">Builders are idle. Pick a field or building in the village.</p>}
      <ol className="queue">
        {village.queue.map((q, i) => (
          <li key={i}>
            <span>
              {targetName(village, q.target)} → {q.toLevel}
            </span>
            <span className="muted">{isBuilding(village, i) ? `${q.turnsLeft} turn${q.turnsLeft > 1 ? 's' : ''}` : 'waiting'}</span>
            <button
              className="ghost danger"
              title={isBuilding(village, i) ? 'Cancel (75% back)' : 'Cancel (all back)'}
              onClick={() => dispatch({ type: 'cancelQueueItem', villageId: village.id, index: i })}
            >
              ✕
            </button>
          </li>
        ))}
      </ol>
      <h3>Training</h3>
      {training.length === 0 && <p className="muted small">Nobody is training.</p>}
      <ol className="queue">
        {training.map(({ b, t, i }) => (
          <li key={`${b}-${i}`}>
            <span>
              {UNITS[t.unitId].icon} {t.remaining} {UNITS[t.unitId].name}
            </span>
            <span className="muted">{i === 0 ? `${trainingTurnsLeft(village, b, trainingSpeed(game, 'player', b))} turn(s)` : 'waiting'}</span>
            <button
              className="ghost danger"
              title="Cancel (untrained units are refunded)"
              onClick={() => dispatch({ type: 'cancelTraining', villageId: village.id, building: b, index: i })}
            >
              ✕
            </button>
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
            <span className="log-turn">{e.turn}</span>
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
  const setView = useGame((s) => s.setView);
  const selectTile = useGame((s) => s.selectTile);
  const held = oasesHeldBy(game, village.id);
  const slots = oasisSlots(village.buildings.hall);
  if (held.length === 0 && slots === 0) return null;
  return (
    <>
      <span className="muted">
        Oases {held.length}/{slots}
      </span>
      <span>
        {held.length === 0 && <span className="muted small">Clear an oasis within 7 tiles, then claim it on the map.</span>}
        {held.map((o, i) => (
          <span key={o.id}>
            {i > 0 && ', '}
            <button
              className="link"
              onClick={() => {
                selectTile({ x: o.x, y: o.y });
                setView('map');
              }}
            >
              {o.name}
            </button>{' '}
            +{o.oasis!.bonus * 100}% {RESOURCE_INFO[o.oasis!.kind].icon}
          </span>
        ))}
      </span>
    </>
  );
}
