import type { ResourceKey } from '../../data/resources';
import { seasonOf } from '../../data/seasons';
import { ownerColor } from '../../engine/diplomacy';
import type { GameState, Movement, Terrain, Village, World } from '../../engine/types';
import { isExplored, terrainAt } from '../../engine/world';

/*
 * The world map, drawn on a canvas in "map units" (TILE per tile); the caller sets the transform
 * for zoom and pan. The land is painted once per world into a cached canvas: terrain colours
 * blended softly into each other, with crisp marks (trees, hills, peaks, ripples) on top.
 * Villages, armies and the selection are drawn over it every frame.
 */

export const TILE = 15;
/** The cached land is drawn at this many pixels per map unit, so it stays sharp when zoomed in. */
const CACHE_SCALE = 2;
export const PLAYER_COLOR = '#e0893a';

const TERRAIN_COLOR: Record<Terrain, [number, number, number]> = {
  plains: [116, 134, 70],
  forest: [56, 86, 46],
  hills: [139, 121, 82],
  lake: [52, 92, 120],
  mountain: [104, 98, 92],
};
export const TERRAIN_NAME: Record<Terrain, string> = {
  plains: 'Plains',
  forest: 'Forest',
  hills: 'Hills',
  lake: 'Lake',
  mountain: 'Mountains',
};
export const TIER_COLOR = ['', '#d8c7a0', '#c99a52', '#b25b3c', '#7a2c2c'];
export const TIER_NAME = ['', 'Barbarian hamlet', 'Barbarian village', 'Barbarian stronghold', 'Barbarian fortress'];
export const OASIS_COLOR: Record<ResourceKey, string> = { timber: '#7fc06a', clay: '#d0885a', ore: '#a9b4c2', grain: '#e8d36a' };
export const OASIS_NAME = ['', 'Quiet oasis', 'Oasis', 'Wild oasis', 'Ancient oasis'];

const hash = (x: number, y: number) => ((x * 928371 + y * 123457) >>> 0) % 997;

/** Crisp marks so the land reads at a glance: trees, hill bumps, peaks, ripples. In map units. */
function drawGlyph(ctx: CanvasRenderingContext2D, t: Terrain, x: number, y: number) {
  const h = hash(x, y);
  const px = x * TILE;
  const py = y * TILE;
  if (t === 'forest') {
    const n = 1 + (h % 2);
    for (let i = 0; i < n; i++) {
      const tx = px + 4 + ((h >> (i * 2)) % 3) * 3 + i * 4;
      const ty = py + 3 + ((h >> (i + 1)) % 2) * 3;
      ctx.fillStyle = 'rgba(12,30,12,0.8)';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + 3.6, ty + 7);
      ctx.lineTo(tx - 3.6, ty + 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(120,160,80,0.35)';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx - 3.6, ty + 7);
      ctx.lineTo(tx - 0.5, ty + 7);
      ctx.closePath();
      ctx.fill();
    }
  } else if (t === 'hills') {
    if (h % 5 > 2) return;
    ctx.strokeStyle = 'rgba(50,36,18,0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(px + 7.5, py + 11, 4.5, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
  } else if (t === 'mountain') {
    ctx.fillStyle = 'rgba(40,36,34,0.75)';
    ctx.beginPath();
    ctx.moveTo(px + 7.5, py + 1.5);
    ctx.lineTo(px + 14, py + 13);
    ctx.lineTo(px + 1, py + 13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(150,144,138,0.9)';
    ctx.beginPath();
    ctx.moveTo(px + 7.5, py + 1.5);
    ctx.lineTo(px + 1, py + 13);
    ctx.lineTo(px + 6.5, py + 13);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(240,240,245,0.9)';
    ctx.beginPath();
    ctx.moveTo(px + 7.5, py + 1.5);
    ctx.lineTo(px + 9.4, py + 5);
    ctx.lineTo(px + 5.6, py + 5);
    ctx.closePath();
    ctx.fill();
  } else if (t === 'lake') {
    if (h % 2) return;
    ctx.strokeStyle = 'rgba(190,220,240,0.35)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(px + 3, py + 8);
    ctx.quadraticCurveTo(px + 5.5, py + 6, px + 8, py + 8);
    ctx.quadraticCurveTo(px + 10.5, py + 10, px + 13, py + 8);
    ctx.stroke();
  }
}

const cache = new WeakMap<World, HTMLCanvasElement>();

/** The painted land of a world, made once and kept. */
export function landCanvas(w: World): HTMLCanvasElement {
  const hit = cache.get(w);
  if (hit) return hit;
  // One pixel per tile, then scaled up smoothly: terrain blends at its edges like a painted map.
  const small = document.createElement('canvas');
  small.width = w.width;
  small.height = w.height;
  const sctx = small.getContext('2d')!;
  const img = sctx.createImageData(w.width, w.height);
  for (let y = 0; y < w.height; y++) {
    for (let x = 0; x < w.width; x++) {
      const [r, g, b] = TERRAIN_COLOR[terrainAt(w, x, y)];
      const s = 1 + ((hash(x, y) % 9) - 4) / 100;
      const i = (y * w.width + x) * 4;
      img.data[i] = r * s;
      img.data[i + 1] = g * s;
      img.data[i + 2] = b * s;
      img.data[i + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);

  const c = document.createElement('canvas');
  c.width = w.width * TILE * CACHE_SCALE;
  c.height = w.height * TILE * CACHE_SCALE;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, c.width, c.height);
  // Lakes and mountains keep firmer edges.
  ctx.setTransform(CACHE_SCALE, 0, 0, CACHE_SCALE, 0, 0);
  for (let y = 0; y < w.height; y++) {
    for (let x = 0; x < w.width; x++) {
      const t = terrainAt(w, x, y);
      if (t === 'lake' || t === 'mountain') {
        const [r, g, b] = TERRAIN_COLOR[t];
        ctx.fillStyle = `rgba(${r},${g},${b},0.55)`;
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      }
    }
  }
  for (let y = 0; y < w.height; y++) for (let x = 0; x < w.width; x++) drawGlyph(ctx, terrainAt(w, x, y), x, y);
  cache.set(w, c);
  return c;
}

/** Share of its journey a movement has covered at this moment (progress is the share of today gone by). */
export function journey(m: Movement, turn: number, progress: number): number {
  return Math.min(1, Math.max(0, (turn - m.departTurn + progress) / Math.max(1, m.arriveTurn - m.departTurn)));
}

const villageColor = (game: GameState, v: Village) => (v.owner === 'player' ? PLAYER_COLOR : ownerColor(game, v.owner));

/** A small house: walls, a pitched roof in the owner's colour. Centre-bottom at (cx, cy), in map units. */
function house(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, roof: string, wall: string) {
  ctx.lineWidth = 0.9;
  ctx.strokeStyle = '#1a140f';
  ctx.fillStyle = wall;
  ctx.fillRect(cx - s * 0.42, cy - s * 0.5, s * 0.84, s * 0.5);
  ctx.strokeRect(cx - s * 0.42, cy - s * 0.5, s * 0.84, s * 0.5);
  ctx.fillStyle = roof;
  ctx.beginPath();
  ctx.moveTo(cx - s * 0.56, cy - s * 0.48);
  ctx.lineTo(cx, cy - s * 0.98);
  ctx.lineTo(cx + s * 0.56, cy - s * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2a1b0e';
  ctx.fillRect(cx - s * 0.08, cy - s * 0.24, s * 0.16, s * 0.24);
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function diamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
}

export interface View {
  /** Screen pixels per map unit. */
  scale: number;
  /** Visible tiles (inclusive bounds, with a margin). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Draws the whole map for one frame. The context's transform maps map units to the screen.
 * `progress` (0–1) moves armies smoothly between days.
 */
/** Halos around villages, 0–1 each, in one colour: the observer's map overlays. */
export interface Halo {
  values: Map<string, number>;
  color: string;
}

export function drawMap(
  ctx: CanvasRenderingContext2D,
  game: GameState,
  view: View,
  sel: { x: number; y: number } | null,
  activeId: string,
  progress: number,
  halo?: Halo | null,
) {
  const w = game.world;
  const tilePx = view.scale * TILE;
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(landCanvas(w), 0, 0, w.width * TILE, w.height * TILE);

  // The season on the land.
  const season = seasonOf(game.turn).id;
  if (season === 'winter') {
    ctx.fillStyle = 'rgba(236,242,248,0.42)';
    ctx.fillRect(0, 0, w.width * TILE, w.height * TILE);
  } else if (season === 'autumn') {
    ctx.fillStyle = 'rgba(200,130,50,0.14)';
    ctx.fillRect(0, 0, w.width * TILE, w.height * TILE);
  } else if (season === 'spring') {
    ctx.fillStyle = 'rgba(170,230,110,0.06)';
    ctx.fillRect(0, 0, w.width * TILE, w.height * TILE);
  }

  // A faint grid once tiles are big enough to aim at.
  if (tilePx >= 18) {
    ctx.strokeStyle = 'rgba(20,14,8,0.12)';
    ctx.lineWidth = 1 / view.scale;
    ctx.beginPath();
    for (let x = view.x0; x <= view.x1 + 1; x++) {
      ctx.moveTo(x * TILE, view.y0 * TILE);
      ctx.lineTo(x * TILE, (view.y1 + 1) * TILE);
    }
    for (let y = view.y0; y <= view.y1 + 1; y++) {
      ctx.moveTo(view.x0 * TILE, y * TILE);
      ctx.lineTo((view.x1 + 1) * TILE, y * TILE);
    }
    ctx.stroke();
  }

  // Overlay halos under the villages: bigger and stronger for larger values.
  if (halo) {
    for (const [id, f] of halo.values) {
      const v = game.villages[id];
      if (!v || f <= 0 || v.x < view.x0 - 3 || v.x > view.x1 + 3 || v.y < view.y0 - 3 || v.y > view.y1 + 3) continue;
      const cx = v.x * TILE + TILE / 2;
      const cy = v.y * TILE + TILE / 2;
      const r = TILE * (0.7 + 2.6 * Math.sqrt(f));
      const g = ctx.createRadialGradient(cx, cy, TILE * 0.2, cx, cy, r);
      g.addColorStop(0, halo.color + 'dd');
      g.addColorStop(0.55, halo.color + '77');
      g.addColorStop(1, halo.color + '00');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Armies on the move: a dashed route and a marker gliding along it.
  const px = 1 / view.scale;
  for (const m of game.movements) {
    const mine = game.villages[m.homeId]?.owner === 'player';
    // An observer sees every army, in its clan's colour.
    if ((!mine && !m.spotted && !game.observer) || m.fromId === m.toId) continue;
    const from = game.villages[m.fromId];
    const to = game.villages[m.toId];
    if (!from || !to) continue;
    const t = journey(m, game.turn, progress);
    const [ax, ay, bx, by] = [from.x, from.y, to.x, to.y].map((c) => c * TILE + TILE / 2);
    const home = game.villages[m.homeId];
    const color = game.observer
      ? home
        ? villageColor(game, home)
        : '#cccccc'
      : !mine
      ? '#ff3c3c'
      : m.merchants
        ? '#f2b46b'
        : m.kind === 'reinforce'
          ? '#ffffff'
          : m.kind === 'return'
            ? '#8fc46a'
            : m.kind === 'scout'
              ? '#a0c8ff'
              : '#e0654f';
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = Math.max(1.5, 2 * px);
    ctx.setLineDash([4 * Math.max(1, px * 2), 4 * Math.max(1, px * 2)]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    const mx = ax + (bx - ax) * t;
    const my = ay + (by - ay) * t;
    const r = Math.max(3.5, 5 * px);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#1a140f';
    ctx.lineWidth = Math.max(1, 1.5 * px);
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Villages: houses when there is room, dots when zoomed far out.
  const big = tilePx >= 14;
  const named = tilePx >= 26;
  const minR = 3 * px;
  for (const id of game.villageOrder) {
    const v = game.villages[id];
    if (v.x < view.x0 || v.x > view.x1 || v.y < view.y0 || v.y > view.y1 || !isExplored(w, v.x, v.y)) continue;
    const cx = v.x * TILE + TILE / 2;
    const cy = v.y * TILE + TILE / 2;
    ctx.lineWidth = Math.max(1, 1.2 * px);
    ctx.strokeStyle = '#1a140f';
    if (v.relic) {
      const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, TILE * 1.1);
      glow.addColorStop(0, 'rgba(255,210,110,0.6)');
      glow.addColorStop(1, 'rgba(255,210,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(cx - TILE * 1.1, cy - TILE * 1.1, TILE * 2.2, TILE * 2.2);
      if (v.owner !== 'barbarian') {
        ctx.fillStyle = villageColor(game, v);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(minR, TILE * 0.52), 0, Math.PI * 2);
        ctx.fill();
      }
      star(ctx, cx, cy, Math.max(minR * 1.3, TILE * 0.5));
      ctx.fillStyle = '#ffd35c';
      ctx.fill();
      ctx.strokeStyle = '#5a3a0a';
      ctx.stroke();
    } else if (v.oasis) {
      const held = v.oasis.holder ? game.villages[v.oasis.holder] : undefined;
      diamond(ctx, cx, cy, Math.max(minR, TILE * 0.42));
      ctx.fillStyle = OASIS_COLOR[v.oasis.kind];
      ctx.fill();
      ctx.strokeStyle = held ? villageColor(game, held) : '#1a140f';
      ctx.lineWidth = held ? Math.max(2, 2.4 * px) : Math.max(1, 1.2 * px);
      ctx.stroke();
    } else if (v.owner === 'barbarian') {
      const roof = TIER_COLOR[v.barbarian?.tier ?? 1];
      if (big) house(ctx, cx, cy + TILE * 0.38, TILE * 0.8, roof, '#8a7a5e');
      else {
        const r = Math.max(minR * 0.85, TILE * 0.32);
        ctx.fillStyle = roof;
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.strokeRect(cx - r, cy - r, r * 2, r * 2);
      }
    } else {
      const color = villageColor(game, v);
      const mine = v.owner === 'player';
      if (big) {
        // A ring in the owner's colour under the house, so ownership reads even on busy ground.
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.35;
        ctx.beginPath();
        ctx.ellipse(cx, cy + TILE * 0.32, TILE * 0.62, TILE * 0.28, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        house(ctx, cx - TILE * 0.06, cy + TILE * 0.36, TILE * 0.86, color, '#ece0c4');
        // A banner on a pole.
        ctx.strokeStyle = '#1a140f';
        ctx.lineWidth = Math.max(0.8, px);
        ctx.beginPath();
        ctx.moveTo(cx + TILE * 0.46, cy + TILE * 0.34);
        ctx.lineTo(cx + TILE * 0.46, cy - TILE * 0.62);
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(cx + TILE * 0.46, cy - TILE * 0.62);
        ctx.lineTo(cx + TILE * 0.82, cy - TILE * 0.52);
        ctx.lineTo(cx + TILE * 0.46, cy - TILE * 0.42);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (mine && v.id === activeId) {
          ctx.strokeStyle = '#fff3e0';
          ctx.lineWidth = Math.max(1.5, 2 * px);
          ctx.beginPath();
          ctx.ellipse(cx, cy + TILE * 0.32, TILE * 0.72, TILE * 0.34, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(minR * (mine ? 1.3 : 1.1), TILE * (mine ? 0.5 : 0.44)), 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = mine ? '#fff3e0' : '#1a140f';
        ctx.lineWidth = Math.max(1, (mine && v.id === activeId ? 2.5 : 1.2) * px);
        ctx.stroke();
      }
    }
    if (named && !v.oasis && (v.owner !== 'barbarian' || v.relic || tilePx >= 40)) {
      const size = 11 * px;
      ctx.font = `600 ${size}px "Source Sans 3 Variable", "Source Sans 3", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.lineWidth = 3 * px;
      ctx.strokeStyle = 'rgba(20,14,8,0.85)';
      ctx.fillStyle = v.owner === 'player' ? '#ffe2b8' : '#f4ead2';
      ctx.strokeText(v.name, cx, cy + TILE * 0.55);
      ctx.fillText(v.name, cx, cy + TILE * 0.55);
    }
  }

  if (sel) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, 2 * px);
    ctx.strokeRect(sel.x * TILE + 0.5, sel.y * TILE + 0.5, TILE - 1, TILE - 1);
  }
}

/** The minimap: the land, every village as a dot, and the visible area as a frame. */
export function drawMinimap(ctx: CanvasRenderingContext2D, game: GameState, size: number, frame: { x: number; y: number; w: number; h: number }) {
  const w = game.world;
  const k = size / w.width;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(landCanvas(w), 0, 0, size, size);
  if (seasonOf(game.turn).id === 'winter') {
    ctx.fillStyle = 'rgba(236,242,248,0.35)';
    ctx.fillRect(0, 0, size, size);
  }
  for (const id of game.villageOrder) {
    const v = game.villages[id];
    if (v.oasis) continue;
    ctx.fillStyle = v.relic ? '#ffd35c' : v.owner === 'barbarian' ? 'rgba(40,30,20,0.55)' : villageColor(game, v);
    const r = v.owner === 'player' || v.relic ? 2.2 : v.owner === 'barbarian' ? 0.9 : 1.6;
    ctx.fillRect((v.x + 0.5) * k - r, (v.y + 0.5) * k - r, r * 2, r * 2);
  }
  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(frame.x * k, frame.y * k, frame.w * k, frame.h * k);
}
