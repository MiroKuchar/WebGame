import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { RESOURCE_INFO } from '../../data/resources';
import { RELICS } from '../../data/relics';
import { ownerName } from '../../engine/diplomacy';
import type { GameState } from '../../engine/types';
import { isExplored, terrainAt, villageAt } from '../../engine/world';
import { useClock } from '../../store/clock';
import { Icon } from '../icons/Icon';
import { drawMap, drawMinimap, OASIS_COLOR, TERRAIN_NAME, TIER_COLOR, TILE } from './mapDraw';
import type { Halo } from './mapDraw';

const MAP_PX = (w: { width: number }) => w.width * TILE;
const MAX_ZOOM = 8;
/** Minimap size in CSS pixels. */
const MINI = 132;

type Tile = { x: number; y: number };

/**
 * The world map: a canvas that fills its panel, with zoom (wheel, buttons), drag to pan, a minimap,
 * a hover line and a legend. Used by the game's map screen and by observer mode.
 */
export function WorldMap({
  game,
  home,
  homeLabel = 'Centre on this village',
  activeId = '',
  selection,
  onSelect,
  onOpen,
  hint,
  showYou = true,
  focus,
  halo,
}: {
  game: GameState;
  /** Where the map opens, and what the centre button goes back to. */
  home?: Tile | null;
  homeLabel?: string;
  /** A village drawn as the active one. */
  activeId?: string;
  selection: Tile | null;
  onSelect: (tile: Tile | null) => void;
  /** A double click on a tile. */
  onOpen?: (tile: Tile) => void;
  /** Shown in the hover line while the pointer is off the map. */
  hint: ReactNode;
  showYou?: boolean;
  /** Overlay halos around villages (observer). */
  halo?: Halo | null;
  /** Pans (and zooms in, if needed) to this tile whenever a new one is given. */
  focus?: { x: number; y: number; key: number } | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState({ w: 600, h: 600 });
  // The view: zoom (1 = whole map) and the tile at the centre.
  const [view, setView] = useState(() =>
    // “Show on map” from another screen opens the map right there.
    focus ? { zoom: 3, cx: focus.x + 0.5, cy: focus.y + 0.5 } : home ? { zoom: 3, cx: home.x + 0.5, cy: home.y + 0.5 } : { zoom: 1, cx: game.world.width / 2, cy: game.world.height / 2 },
  );
  const drag = useRef<{ x: number; y: number; cx: number; cy: number; moved: boolean } | null>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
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

  // Draw now, and again whenever the clock moves, so armies glide along their road.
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
    drawMap(ctx, game, view, selection, activeId, Math.max(game.time, useClock.getState().now), halo);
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
        if (c.now !== prev.now && game.movements.length) drawRef.current();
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
  // A new focus moves the view (adjusted while rendering, as React suggests, rather than in an effect).
  const [focusKey, setFocusKey] = useState(focus?.key);
  if (focus && focus.key !== focusKey) {
    setFocusKey(focus.key);
    setView((v) => clampView({ zoom: Math.max(v.zoom, 2.5), cx: focus.x + 0.5, cy: focus.y + 0.5 }));
  }

  const hoverVillage = hover && isExplored(w, hover.x, hover.y) ? villageAt(game, hover.x, hover.y) : undefined;

  return (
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
          <span className="muted">{hint}</span>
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
            if (!moved) onSelect(tileFromEvent(e));
          }}
          onDoubleClick={(e) => {
            const tile = tileFromEvent(e);
            if (tile) onOpen?.(tile);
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
          {home && (
            <button onClick={() => centreOn(home.x, home.y)} title={homeLabel} aria-label={homeLabel}>
              <Icon name="village" />
            </button>
          )}
          <button onClick={() => setView({ zoom: 1, cx: w.width / 2, cy: w.height / 2 })} title="Whole map" aria-label="Whole map">
            <Icon name="globe" />
          </button>
        </div>
      </div>
      <div className="legend">
        {showYou && (
          <span>
            <i style={{ background: '#e0893a', borderRadius: '50%' }} /> You
          </span>
        )}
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
  );
}
