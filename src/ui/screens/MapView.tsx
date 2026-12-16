import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { APPROACHES, defaultPlan, OPENINGS, type BattlePlan } from '../../data/tactics';
import { emptyUnits, UNIT_IDS, UNITS, type UnitCounts, type UnitId } from '../../data/units';
import { attackStrength, carryCapacity, totalUnits } from '../../engine/army';
import { advise } from '../../engine/combat/advisor';
import { estimateDefenders, estimateLoyalty } from '../../engine/intel';
import { attitude, findPact, ownerColor, ownerName } from '../../engine/diplomacy';
import { checkSend } from '../../engine/movement';
import { attitudeLabel, PERSONALITIES } from '../../data/tribes';
import { CULTURES } from '../../data/cultures';
import { RESOURCE_INFO, type ResourceKey } from '../../data/resources';
import { RELICS } from '../../data/relics';
import { checkClaim, checkRelease, OASIS_QUIET_TURNS, OASIS_RANGE, oasesHeldBy, oasisSlots } from '../../engine/oasis';
import { canLead, leaderBonus } from '../../engine/warlord';
import type { ArmyMission, GameState, Terrain, Village } from '../../engine/types';
import { distance, isExplored, terrainAt, villageAt } from '../../engine/world';
import { useGame, useGameState } from '../../store/gameStore';
import { BattlePlanner, PredictionPanel } from '../components/BattlePlanner';
import { usePrediction } from '../hooks/usePrediction';
import { useFit, usePaged } from '../hooks/useFit';
import { IntelPanel } from '../components/IntelPanel';
import { Pager } from '../components/Pager';
import { UnitList } from '../components/Units';
import { movementLabel } from '../format';

const TILE = 15;

const TERRAIN_COLOR: Record<Terrain, string> = {
  plains: '#5f6d3b',
  forest: '#34502c',
  hills: '#7b6b49',
  lake: '#2e4f66',
  mountain: '#5c5753',
};
const TERRAIN_NAME: Record<Terrain, string> = {
  plains: 'Plains',
  forest: 'Forest',
  hills: 'Hills',
  lake: 'Lake',
  mountain: 'Mountains',
};
const TIER_COLOR = ['', '#d8c7a0', '#c99a52', '#b25b3c', '#7a2c2c'];
const TIER_NAME = ['', 'Barbarian hamlet', 'Barbarian village', 'Barbarian stronghold', 'Barbarian fortress'];
const OASIS_COLOR: Record<ResourceKey, string> = { timber: '#7fc06a', clay: '#d0885a', ore: '#a9b4c2', grain: '#e8d36a' };
const OASIS_NAME = ['', 'Quiet oasis', 'Oasis', 'Wild oasis', 'Ancient oasis'];

/** Small terrain marks so the land reads at a glance: trees, hill bumps, peaks, ripples. */
function drawGlyph(ctx: CanvasRenderingContext2D, t: Terrain, x: number, y: number) {
  const h = ((x * 928371 + y * 123457) >>> 0) % 5;
  const px = x * TILE;
  const py = y * TILE;
  if (t === 'forest') {
    if (h === 0) return;
    const tx = px + 4 + (h % 3) * 3;
    const ty = py + 3 + (h % 2) * 3;
    ctx.fillStyle = 'rgba(16,36,16,0.75)';
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + 4, ty + 7);
    ctx.lineTo(tx - 4, ty + 7);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(tx - 0.5, ty + 7, 1.2, 2);
  } else if (t === 'hills') {
    if (h > 2) return;
    ctx.strokeStyle = 'rgba(40,30,15,0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(px + 7.5, py + 11, 4.5, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else if (t === 'mountain') {
    ctx.fillStyle = 'rgba(30,26,24,0.6)';
    ctx.beginPath();
    ctx.moveTo(px + 7.5, py + 2.5);
    ctx.lineTo(px + 13, py + 12.5);
    ctx.lineTo(px + 2, py + 12.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(235,235,240,0.75)';
    ctx.beginPath();
    ctx.moveTo(px + 7.5, py + 2.5);
    ctx.lineTo(px + 9.3, py + 5.8);
    ctx.lineTo(px + 5.7, py + 5.8);
    ctx.closePath();
    ctx.fill();
  } else if (t === 'lake') {
    if (h % 2) return;
    ctx.strokeStyle = 'rgba(180,215,235,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 3, py + 8);
    ctx.quadraticCurveTo(px + 5.5, py + 6, px + 8, py + 8);
    ctx.quadraticCurveTo(px + 10.5, py + 10, px + 13, py + 8);
    ctx.stroke();
  }
}

/** A five-pointed star (relic shrines). */
function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

/** A diamond for oases. */
function diamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
}

/** Small deterministic per-tile shade, so terrain does not look flat. */
const shade = (x: number, y: number) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 7 / 100 - 0.03;

function drawMap(ctx: CanvasRenderingContext2D, game: GameState, sel: { x: number; y: number } | null, activeId: string) {
  const w = game.world;
  ctx.clearRect(0, 0, w.width * TILE, w.height * TILE);
  for (let y = 0; y < w.height; y++) {
    for (let x = 0; x < w.width; x++) {
      if (!isExplored(w, x, y)) {
        ctx.fillStyle = (x + y) % 2 ? '#0f0c0a' : '#120f0c';
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        continue;
      }
      ctx.fillStyle = TERRAIN_COLOR[terrainAt(w, x, y)];
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      const s = shade(x, y);
      ctx.fillStyle = s > 0 ? `rgba(255,255,255,${s})` : `rgba(0,0,0,${-s})`;
      ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      drawGlyph(ctx, terrainAt(w, x, y), x, y);
    }
  }

  // Armies on the move: a dashed route and a dot at the current position.
  for (const m of game.movements) {
    const mine = game.villages[m.homeId]?.owner === 'player';
    if ((!mine && !m.spotted) || m.fromId === m.toId) continue;
    const from = game.villages[m.fromId];
    const to = game.villages[m.toId];
    if (!from || !to) continue;
    const t = Math.min(1, Math.max(0, (game.turn - m.departTurn) / Math.max(1, m.arriveTurn - m.departTurn)));
    const [ax, ay, bx, by] = [from.x, from.y, to.x, to.y].map((c) => c * TILE + TILE / 2);
    ctx.strokeStyle = !mine ? 'rgba(255,60,60,1)' : m.merchants ? 'rgba(242,180,107,0.9)' : m.kind === 'reinforce' ? 'rgba(255,255,255,0.8)' : m.kind === 'return' ? 'rgba(143,196,106,0.8)' : m.kind === 'scout' ? 'rgba(160,200,255,0.9)' : 'rgba(224,101,79,0.9)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    ctx.arc(ax + (bx - ax) * t, ay + (by - ay) * t, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const id of game.villageOrder) {
    const v = game.villages[id];
    if (!isExplored(w, v.x, v.y)) continue;
    const cx = v.x * TILE + TILE / 2;
    const cy = v.y * TILE + TILE / 2;
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#1a140f';
    if (v.relic) {
      // A relic shrine: a golden star with a glow, ringed in the holder's colour.
      const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, TILE);
      glow.addColorStop(0, 'rgba(255,210,110,0.55)');
      glow.addColorStop(1, 'rgba(255,210,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(cx - TILE, cy - TILE, TILE * 2, TILE * 2);
      if (v.owner !== 'barbarian') {
        ctx.fillStyle = v.owner === 'player' ? '#e0893a' : ownerColor(game, v.owner);
        ctx.beginPath();
        ctx.arc(cx, cy, TILE * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
      star(ctx, cx, cy, TILE * 0.5);
      ctx.fillStyle = '#ffd35c';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = '#5a3a0a';
      ctx.stroke();
    } else if (v.oasis) {
      const held = v.oasis.holder ? game.villages[v.oasis.holder] : undefined;
      diamond(ctx, cx, cy, TILE * 0.45);
      ctx.fillStyle = OASIS_COLOR[v.oasis.kind];
      ctx.globalAlpha = held ? 1 : 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = held ? (held.owner === 'player' ? '#e0893a' : ownerColor(game, held.owner)) : '#1a140f';
      ctx.lineWidth = held ? 2.5 : 1.2;
      ctx.stroke();
    } else if (v.owner === 'player') {
      ctx.fillStyle = '#e0893a';
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * 0.48, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff3e0';
      ctx.lineWidth = v.id === activeId ? 3 : 1.5;
      ctx.stroke();
    } else if (v.owner !== 'barbarian') {
      // A rival tribe's village: a disc in the tribe's colour.
      ctx.fillStyle = ownerColor(game, v.owner);
      ctx.beginPath();
      ctx.arc(cx, cy, TILE * 0.44, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = TIER_COLOR[v.barbarian?.tier ?? 1];
      ctx.fillRect(cx - TILE * 0.36, cy - TILE * 0.36, TILE * 0.72, TILE * 0.72);
      ctx.strokeRect(cx - TILE * 0.36, cy - TILE * 0.36, TILE * 0.72, TILE * 0.72);
    }
  }

  if (sel) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(sel.x * TILE + 1, sel.y * TILE + 1, TILE - 2, TILE - 2);
  }
}

const MAP_PX = (w: { width: number }) => w.width * TILE;

export function MapView({ village }: { village: Village }) {
  const game = useGameState();
  const selection = useGame((s) => s.mapSelection);
  const selectTile = useGame((s) => s.selectTile);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState(600);
  const [warRoom, setWarRoom] = useState<{ targetId: string; mission: ArmyMission } | null>(null);
  const w = game.world;

  // The map is square: as big as the free space allows.
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => setSize(Math.max(200, Math.floor(Math.min(box.clientWidth, box.clientHeight))));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const scale = (size / MAP_PX(w)) * dpr;
    canvas.width = Math.round(w.width * TILE * scale);
    canvas.height = Math.round(w.height * TILE * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawMap(ctx, game, selection, village.id);
  }, [game, selection, w, village.id, size]);

  const tileFromEvent = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * w.width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * w.height);
    return x >= 0 && y >= 0 && x < w.width && y < w.height ? { x, y } : null;
  };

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
                  {hoverVillage.relic && ` · ${RELICS[hoverVillage.relic].icon} ${RELICS[hoverVillage.relic].name}`}
                </strong>
              )}
            </>
          ) : (
            <span className="muted">Click a village to scout or attack it. Dark land is unexplored; red routes are enemy armies.</span>
          )}
        </div>
        <div className="map-box" ref={boxRef}>
          <canvas
            ref={canvasRef}
            className="map-canvas"
            style={{ width: size, height: size }}
            onMouseMove={(e) => setHover(tileFromEvent(e))}
            onMouseLeave={() => setHover(null)}
            onClick={(e) => selectTile(tileFromEvent(e))}
          />
        </div>
        <div className="legend">
          <span>
            <i style={{ background: '#e0893a', borderRadius: '50%' }} /> You
          </span>
          {game.tribeOrder
            .map((id) => game.tribes[id])
            .filter((t) => t.fallen === undefined)
            .map((t) => (
              <span key={t.id} title={t.name}>
                <i style={{ background: t.color, borderRadius: '50%' }} /> {CULTURES[t.culture].name}
              </span>
            ))}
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
          {MISSIONS[m].label}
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
        <p className="muted small">Select a tile on the map. Your armies reveal the land around their targets.</p>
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
              {MISSIONS.reinforce.label} from {home.name}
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
        {tribe ? `${PERSONALITIES[tribe.personality].icon} ${PERSONALITIES[tribe.personality].name} · ` : ''}({x}, {y}) ·{' '}
        {TERRAIN_NAME[terrainAt(w, x, y)]} · {dist.toFixed(1)} tiles from {home.name}
      </p>
      {v.relic && (
        <p className="relic-note small">
          {RELICS[v.relic].icon} Keeps the <strong>{RELICS[v.relic].name}</strong>: {RELICS[v.relic].effect}. Its guardians never leave and grow
          stronger with time.
        </p>
      )}
      {tribe && (
        <p className="small">
          {pact ? (
            <span className="rel ok">🤝 Pact until day {pact.until}</span>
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

const MISSIONS: Record<ArmyMission, { label: string; help: string }> = {
  scout: {
    label: '🦉 Scout',
    help: 'Scouts sneak in and report back. More survivors see more: 1 → rough troop count, 3 → exact troops and stores, 6 → hidden traits.',
  },
  raid: { label: '⚔️ Raid', help: 'Grab loot and pull back once the fight turns. Fewer losses on both sides.' },
  assault: {
    label: '🔥 Assault',
    help: 'Fight to break the garrison. Defenders who lose are wiped out. Rams lower the wall, catapults damage a building, Nobles win the village over.',
  },
  reinforce: { label: '🛡️ Reinforce', help: 'Move troops into this village for good. It will feed and command them.' },
};

/** Choosing troops, the plan and seeing the forecast, side by side over the map. */
function WarRoom({ game, home, target, initial, onClose }: { game: GameState; home: Village; target: Village; initial: ArmyMission; onClose: () => void }) {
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
  const prediction = usePrediction(battleMission ?? 'raid', battleMission ? clamped : emptyUnits(), plan, estimate, loyalty, leader);
  const count = totalUnits(clamped);

  const chooseMission = (m: ArmyMission) => {
    setMission(m);
    setAdvice(null);
    if (m === 'raid' || m === 'assault') setPlan({ ...plan, retreatAt: defaultPlan(m).retreatAt });
  };

  const askAdvisor = () => {
    if (!battleMission) return null;
    const a = advise({ mission: battleMission, attacker: clamped, defenders: estimate, traits: estimate.knownTraits, loyalty, leader }, plan.retreatAt);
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
              {MISSIONS[m].label}
            </button>
          ))}
        </div>
        <button className="ghost" onClick={onClose} aria-label="Close">
          ✕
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
                      {UNITS[id].icon} {UNITS[id].name}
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
                👑 {game.warlord.name} leads{' '}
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
            {battleMission && <span title="Total attack">⚔️ {attackStrength(clamped)}</span>}
            {battleMission && <span title="Carry capacity">🎒 {carryCapacity(clamped)}</span>}
            <span title="Travel time">⏱ {count > 0 || hero ? `${check.travel} turn${check.travel > 1 ? 's' : ''} · day ${game.turn + check.travel}` : '—'}</span>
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
              {advice && <p className="advice">🧙 Advisor: {advice}</p>}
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
                {movementLabel(m)} {target?.name}
                {m.warlord && <span title={game.warlord.name}> 👑</span>}
              </span>
              {m.merchants ? <span className="muted">{m.merchants} 🐪</span> : <UnitList units={m.troops} />}
              <span className="muted">day {m.arriveTurn}</span>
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
          +{o.bonus * 100}% {res.icon} {res.name}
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
