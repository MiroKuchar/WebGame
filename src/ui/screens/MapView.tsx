import { cellarCapacity } from '../../data/buildings';
import { realmMods } from '../../engine/realm';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
import { checkClaim, checkRelease, OASIS_QUIET_TURNS, OASIS_RANGE, oasesHeldBy, oasisSlots } from '../../engine/oasis';
import { canLead, leaderBonus } from '../../engine/warlord';
import type { ArmyMission, GameState, Village } from '../../engine/types';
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
import { Eta } from '../components/Eta';
import { useHoldClock } from '../hooks/useClockTicker';
import { useClock } from '../../store/clock';
import { useWiki } from '../../wiki/store';
import { drawMap, drawMinimap, OASIS_COLOR, OASIS_NAME, TERRAIN_NAME, TIER_COLOR, TIER_NAME, TILE } from '../map/mapDraw';

const MAP_PX = (w: { width: number }) => w.width * TILE;
const MAX_ZOOM = 8;
/** Minimap size in CSS pixels. */
const MINI = 132;

export function MapView({ village }: { village: Village }) {
  const game = useGameState();
  const selection = useGame((s) => s.mapSelection);
  const selectTile = useGame((s) => s.selectTile);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState({ w: 600, h: 600 });
  // The view: zoom (1 = whole map) and the tile at the centre.
  const [view, setView] = useState(() => ({ zoom: 3, cx: village.x + 0.5, cy: village.y + 0.5 }));
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const [warRoom, setWarRoom] = useState<{ targetId: string; mission: ArmyMission } | null>(null);
  const w = game.world;

  // The canvas fills the free space.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setBox({ w: Math.max(200, el.clientWidth), h: Math.max(200, el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Screen pixels per map pixel; at zoom 1 the whole map fits.
  const pxPerUnit = (Math.min(box.w, box.h) / MAP_PX(w)) * view.zoom;
  const clampView = (v: { zoom: number; cx: number; cy: number }) => {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
    const k = (Math.min(box.w, box.h) / MAP_PX(w)) * zoom * TILE;
    const hw = Math.min(w.width / 2, box.w / k / 2);
    const hh = Math.min(w.height / 2, box.h / k / 2);
    return { zoom, cx: Math.min(w.width - hw, Math.max(hw, v.cx)), cy: Math.min(w.height - hh, Math.max(hh, v.cy)) };
  };
  const shown = clampView(view);

  // Draw now, and again every frame while the day runs, so armies glide between days.
  const drawRef = useRef<() => void>(() => {});
  const draw = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(box.w * dpr) || canvas.height !== Math.round(box.h * dpr)) {
      canvas.width = Math.round(box.w * dpr);
      canvas.height = Math.round(box.h * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#1d140b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const k = pxPerUnit * dpr;
    ctx.setTransform(k, 0, 0, k, canvas.width / 2 - shown.cx * TILE * k, canvas.height / 2 - shown.cy * TILE * k);
    const span = { w: box.w / (pxPerUnit * TILE), h: box.h / (pxPerUnit * TILE) };
    const view = {
      scale: pxPerUnit,
      x0: Math.floor(shown.cx - span.w / 2) - 1,
      y0: Math.floor(shown.cy - span.h / 2) - 1,
      x1: Math.ceil(shown.cx + span.w / 2) + 1,
      y1: Math.ceil(shown.cy + span.h / 2) + 1,
    };
    drawMap(ctx, game, view, selection, village.id, useClock.getState().progress);
    const mini = miniRef.current;
    if (mini) {
      const size = MINI * dpr;
      if (mini.width !== size) mini.width = mini.height = size;
      drawMinimap(mini.getContext('2d')!, game, size, { x: shown.cx - span.w / 2, y: shown.cy - span.h / 2, w: span.w, h: span.h });
    }
  };
  useLayoutEffect(() => {
    drawRef.current = draw;
    draw();
  });
  useEffect(
    () =>
      useClock.subscribe((c, prev) => {
        if (c.progress !== prev.progress && game.movements.length) drawRef.current();
      }),
    [game.movements.length],
  );

  const tileFromEvent = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const k = pxPerUnit * TILE;
    const x = Math.floor(shown.cx + (e.clientX - rect.left - rect.width / 2) / k);
    const y = Math.floor(shown.cy + (e.clientY - rect.top - rect.height / 2) / k);
    return x >= 0 && y >= 0 && x < w.width && y < w.height ? { x, y } : null;
  };

  // Zoom with the wheel around the cursor; a native listener, because React's wheel handler is passive.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      setView((v0) => {
        const v = clampView(v0);
        const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom * Math.exp(-e.deltaY * 0.0015)));
        const k0 = (Math.min(box.w, box.h) / MAP_PX(w)) * v.zoom * TILE;
        const k1 = (Math.min(box.w, box.h) / MAP_PX(w)) * zoom * TILE;
        const dx = e.clientX - rect.left - rect.width / 2;
        const dy = e.clientY - rect.top - rect.height / 2;
        return clampView({ zoom, cx: v.cx + dx / k0 - dx / k1, cy: v.cy + dy / k0 - dy / k1 });
      });
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  });

  // When something elsewhere selects a far tile (an army's target, say), bring it into view.
  const [seenSelection, setSeenSelection] = useState(selection);
  if (selection !== seenSelection) {
    setSeenSelection(selection);
    if (selection) {
      const k = pxPerUnit * TILE;
      const inX = Math.abs(selection.x + 0.5 - shown.cx) < box.w / k / 2 - 1;
      const inY = Math.abs(selection.y + 0.5 - shown.cy) < box.h / k / 2 - 1;
      if (!inX || !inY) setView(clampView({ ...shown, cx: selection.x + 0.5, cy: selection.y + 0.5 }));
    }
  }

  const zoomBy = (f: number) => setView((v) => clampView({ ...clampView(v), zoom: clampView(v).zoom * f }));
  const centreOn = (x: number, y: number) => setView((v) => clampView({ ...v, cx: x + 0.5, cy: y + 0.5 }));

  const hoverVillage = hover && isExplored(w, hover.x, hover.y) ? villageAt(game, hover.x, hover.y) : undefined;
  const target = warRoom ? game.villages[warRoom.targetId] : undefined;

  return (
    <main className="map-view">
      <section className="panel map-panel">
        <div className="map-hover">
          {hover ? (
            <>
              ({hover.x}, {hover.y}) {isExplored(w, hover.x, hover.y) ? TERRAIN_NAME[terrainAt(w, hover.x, hover.y)] : 'Unexplored'}
              {hoverVillage && (
                <strong>
                  {' '}
                  · {hoverVillage.name}
                  {hoverVillage.owner !== 'barbarian' && hoverVillage.owner !== 'player' && ` (${ownerName(game, hoverVillage.owner)})`}
                  {hoverVillage.oasis && ` (+${hoverVillage.oasis.bonus * 100}% ${RESOURCE_INFO[hoverVillage.oasis.kind].name.toLowerCase()})`}
                  {hoverVillage.relic && (
                    <>
                      {' · '}
                      <Icon name={RELICS[hoverVillage.relic].icon} /> {RELICS[hoverVillage.relic].name}
                    </>
                  )}
                </strong>
              )}
            </>
          ) : (
            <span className="muted">Click a village to scout or attack it. Drag to move, scroll to zoom. Red routes are enemy armies.</span>
          )}
        </div>
        <div className="map-box" ref={boxRef}>
          <canvas
            ref={canvasRef}
            className="map-canvas"
            style={{ width: box.w, height: box.h }}
            onMouseDown={(e) => {
              if (e.button === 0) drag.current = { x: e.clientX, y: e.clientY, cx: shown.cx, cy: shown.cy, moved: false };
            }}
            onMouseMove={(e) => {
              const d = drag.current;
              if (d && e.buttons & 1) {
                const k = pxPerUnit * TILE;
                if (d.moved || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) {
                  d.moved = true;
                  setView(clampView({ zoom: shown.zoom, cx: d.cx - (e.clientX - d.x) / k, cy: d.cy - (e.clientY - d.y) / k }));
                }
              }
              setHover(tileFromEvent(e));
            }}
            onMouseLeave={() => {
              setHover(null);
              drag.current = null;
            }}
            onClick={(e) => {
              const moved = drag.current?.moved;
              drag.current = null;
              if (!moved) selectTile(tileFromEvent(e));
            }}
          />
          <canvas
            ref={miniRef}
            className="map-mini"
            style={{ width: MINI, height: MINI }}
            aria-label="Minimap: click to look there"
            onMouseDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              centreOn(Math.floor(((e.clientX - r.left) / r.width) * w.width), Math.floor(((e.clientY - r.top) / r.height) * w.height));
            }}
            onMouseMove={(e) => {
              if (!(e.buttons & 1)) return;
              const r = e.currentTarget.getBoundingClientRect();
              centreOn(Math.floor(((e.clientX - r.left) / r.width) * w.width), Math.floor(((e.clientY - r.top) / r.height) * w.height));
            }}
          />
          <div className="map-zoom">
            <button onClick={() => zoomBy(1.5)} title="Zoom in (mouse wheel)" aria-label="Zoom in">
              +
            </button>
            <button onClick={() => zoomBy(1 / 1.5)} title="Zoom out (mouse wheel)" aria-label="Zoom out">
              −
            </button>
            <button onClick={() => centreOn(village.x, village.y)} title="Centre on this village" aria-label="Centre on this village">
              <Icon name="village" />
            </button>
            <button onClick={() => setView({ zoom: 1, cx: w.width / 2, cy: w.height / 2 })} title="Whole map" aria-label="Whole map">
              <Icon name="globe" />
            </button>
          </div>
        </div>
        <div className="legend">
          <span>
            <i style={{ background: '#e0893a', borderRadius: '50%' }} /> You
          </span>
          <span title="Each clan has its own colour: hover a village to see whose it is">
            {game.tribeOrder.slice(0, 5).map((id) => (
              <i key={id} style={{ background: game.tribes[id].color, borderRadius: '50%', marginRight: 1 }} />
            ))}{' '}
            Clans
          </span>
          <span title="Barbarian villages: lighter is weaker">
            {[1, 2, 3, 4].map((t) => (
              <i key={t} style={{ background: TIER_COLOR[t] }} />
            ))}{' '}
            Barbarians
          </span>
          <span>
            <i style={{ background: OASIS_COLOR.timber, transform: 'rotate(45deg) scale(0.8)' }} /> Oasis
          </span>
          <span>
            <i style={{ background: '#ffd35c', borderRadius: '2px', boxShadow: '0 0 6px #ffd35c' }} /> Relic shrine
          </span>
        </div>
      </section>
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
        <button key={m} className={m === 'raid' || m === 'reinforce' ? 'primary' : ''} onClick={() => onAct(target.id, m)}>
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
          ({x}, {y}) · loyalty {v.loyalty} · <UnitList units={v.troops} />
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
          {v.id !== home.id && (
            <button className="primary" onClick={() => onAct(v.id, 'reinforce')}>
              <Icon name="reinforce" /> {MISSIONS.reinforce.label} from {home.name}
            </button>
          )}
        </div>
      </section>
    );
  }

  if (v.oasis) return <OasisPanel game={game} home={home} oasis={v} onAct={onAct} />;

  const dist = distance(home, v);
  const tribe = v.owner !== 'barbarian' ? game.tribes[v.owner] : null;
  const pact = tribe ? findPact(game, 'player', tribe.id) : undefined;
  return (
    <section className="panel tile-panel">
      <h2>
        {v.name}{' '}
        {tribe ? (
          <span className="muted">
            <span className="dot" style={{ background: tribe.color }} /> {tribe.name}
          </span>
        ) : (
          <span className="muted">{v.relic ? 'Relic shrine' : TIER_NAME[v.barbarian?.tier ?? 1]}</span>
        )}
      </h2>
      <p className="muted small">
        {tribe && (
          <>
            <Icon name={PERSONALITIES[tribe.personality].icon} /> {PERSONALITIES[tribe.personality].name} ·{' '}
          </>
        )}({x}, {y}) ·{' '}
        {TERRAIN_NAME[terrainAt(w, x, y)]} · {dist.toFixed(1)} tiles from {home.name}
      </p>
      {v.relic && (
        <p className="relic-note small">
          <Icon name={RELICS[v.relic].icon} /> Keeps the <strong>{RELICS[v.relic].name}</strong>: {RELICS[v.relic].effect}. Its guardians never leave and grow
          stronger with time.
        </p>
      )}
      {tribe && (
        <p className="small">
          {pact ? (
            <span className="rel ok"><Icon name="loyalty" /> Pact until day {pact.until}</span>
          ) : (
            <span className={attitude(tribe, 'player') < -15 ? 'rel warn' : 'rel'}>{attitudeLabel(attitude(tribe, 'player'))}</span>
          )}{' '}
          <button className="link" onClick={() => setView('tribes')}>
            Diplomacy
          </button>
        </p>
      )}
      <IntelPanel game={game} village={v} />
      <ActionButtons target={v} missions={['scout', 'raid', 'assault']} onAct={onAct} />
    </section>
  );
}

/** Which units may go on a mission: only Scouts scout, Nobles never raid, siege engines never reinforce far. */
const unitFits = (mission: ArmyMission, id: UnitId): boolean => {
  if (mission === 'scout') return id === 'scout';
  if (mission === 'reinforce') return true;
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
  reinforce: { label: 'Reinforce', icon: 'reinforce', help: 'Move troops into this village for good. It will feed and command them.' },
};

/** Choosing troops, the plan and seeing the forecast, side by side over the map. */
function WarRoom({ game, home, target, initial, onClose }: { game: GameState; home: Village; target: Village; initial: ArmyMission; onClose: () => void }) {
  useHoldClock();
  const dispatch = useGame((s) => s.dispatch);
  const own = target.owner === 'player';
  const missions: ArmyMission[] = own ? ['reinforce'] : target.oasis ? ['raid', 'assault'] : ['scout', 'raid', 'assault'];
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
  const check = checkSend(game, home.id, target.id, clamped, mission, battleMission ? plan : undefined, hero && mission !== 'scout');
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
    const leads = hero && mission !== 'scout';
    dispatch({ type: 'sendArmy', fromId: home.id, toId: target.id, troops: clamped, mission, plan: battleMission ? withPlan : undefined, warlord: leads || undefined });
    onClose();
  };

  const unitsForMission = UNIT_IDS.filter((id) => available[id] > 0 && unitFits(mission, id));
  const heroHere = mission !== 'scout' && !game.warlord.away && game.warlord.homeId === home.id;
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
                    <button className="ghost small-btn" onClick={() => setTroops({ ...clamped, [id]: available[id] })}>
                      /{available[id]}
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
            <span title="Travel time">⏱ {count > 0 || hero ? `${check.travel} day${check.travel > 1 ? 's' : ''} · day ${game.turn + check.travel}` : '—'}</span>
          </div>
          {!battleMission && (
            <>
              <button className="primary wide" disabled={!check.ok} onClick={() => send()}>
                {mission === 'scout' ? 'Scout' : 'Reinforce'} {target.name}
                {hero && mission === 'reinforce' && count === 0 ? ` (${game.warlord.name} alone)` : ''}
              </button>
              {!check.ok && (count > 0 || hero) && <p className="reason">{check.reason}</p>}
            </>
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
            {own ? (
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
              <Eta days={m.arriveTurn - game.turn} total={m.arriveTurn - m.departTurn} />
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
  const quietFor = o.clearedTurn !== undefined ? OASIS_QUIET_TURNS - (game.turn - o.clearedTurn) : 0;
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
          <p className="muted small">Slay them for hides and meat. An unclaimed oasis fills up again after {OASIS_QUIET_TURNS} quiet days.</p>
          <ActionButtons target={oasis} missions={['raid', 'assault']} onAct={onAct} />
        </>
      ) : holder ? (
        <p className="small">
          Held by <strong>{holder.name}</strong>
          {holder.owner !== 'player' && ` (${ownerName(game, holder.owner)})`}.
        </p>
      ) : (
        <p className="good small">
          Cleared. Nobody holds it yet{quietFor > 0 ? `; beasts drift back in ${quietFor} day${quietFor > 1 ? 's' : ''}` : ''}.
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
