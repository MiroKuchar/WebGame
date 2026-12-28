import { GUARD_RANGE } from '../../data/relics';
import type { ResourceKey } from '../../data/resources';
import { seasonOf } from '../../data/seasons';
import { allianceOf } from '../../engine/alliance';
import { ownerColor } from '../../engine/diplomacy';
import type { GameState, Movement, Terrain, Village, World } from '../../engine/types';
import { isExplored, terrainAt } from '../../engine/world';
import { spriteTiles, stampVillage } from './villageSprites';
import { villageLevel } from './villageKind';

/*
 * The world map, drawn on a canvas in "map units" (TILE per tile); the caller sets the transform
 * for zoom and pan. The land is painted in blocks as they come into view, and kept: terrain colours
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

/** Tiles along each side of a painted block of land. */
const BLOCK = 25;
/** Most painted blocks kept (each about 2 MB). */
const MAX_BLOCKS = 80;

interface Land {
  /** One pixel per tile. */
  small: HTMLCanvasElement;
  /** Painted blocks, the least recently used first. */
  blocks: Map<number, HTMLCanvasElement>;
}
const lands = new Map<string, Land>();

function landOf(w: World): Land {
  const hit = lands.get(w.terrain);
  if (hit) return hit;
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
  const land = { small, blocks: new Map() };
  // One world at a time.
  lands.clear();
  lands.set(w.terrain, land);
  return land;
}

/** The whole land, one pixel per tile: for the minimap and far zooms. */
export const landCanvas = (w: World): HTMLCanvasElement => landOf(w).small;

/** One painted block: terrain blended at its edges, firmer lakes and mountains, trees and peaks. */
function blockOf(w: World, bx: number, by: number): HTMLCanvasElement {
  const { small, blocks } = landOf(w);
  const key = by * 1000 + bx;
  const hit = blocks.get(key);
  if (hit) {
    blocks.delete(key);
    blocks.set(key, hit);
    return hit;
  }
  const c = document.createElement('canvas');
  c.width = c.height = BLOCK * TILE * CACHE_SCALE;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(CACHE_SCALE, 0, 0, CACHE_SCALE, -bx * BLOCK * TILE * CACHE_SCALE, -by * BLOCK * TILE * CACHE_SCALE);
  // A margin around the block, so the blend runs on across its edges.
  const x0 = Math.max(0, bx * BLOCK - 2);
  const y0 = Math.max(0, by * BLOCK - 2);
  const x1 = Math.min(w.width, (bx + 1) * BLOCK + 2);
  const y1 = Math.min(w.height, (by + 1) * BLOCK + 2);
  ctx.drawImage(small, x0, y0, x1 - x0, y1 - y0, x0 * TILE, y0 * TILE, (x1 - x0) * TILE, (y1 - y0) * TILE);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const t = terrainAt(w, x, y);
      if (t === 'lake' || t === 'mountain') {
        const [r, g, b] = TERRAIN_COLOR[t];
        ctx.fillStyle = `rgba(${r},${g},${b},0.55)`;
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
      }
    }
  }
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) drawGlyph(ctx, terrainAt(w, x, y), x, y);
  blocks.set(key, c);
  if (blocks.size > MAX_BLOCKS) blocks.delete(blocks.keys().next().value!);
  return c;
}

/** Below this many pixels per tile the land is drawn from its small picture: details would not show. */
const BLOCK_TILE_PX = 7;
/** Milliseconds of painting new blocks in one frame; the rest follow in the next ones. */
const PAINT_MS = 14;

/** Draws the land; false when some of it is still plain and wants another frame. */
function drawLand(ctx: CanvasRenderingContext2D, w: World, view: View): boolean {
  const last = (n: number, size: number) => Math.min(Math.ceil(size / BLOCK) - 1, Math.floor(n / BLOCK));
  const [bx0, by0, bx1, by1] = [Math.max(0, Math.floor(view.x0 / BLOCK)), Math.max(0, Math.floor(view.y0 / BLOCK)), last(view.x1, w.width), last(view.y1, w.height)];
  // More blocks than are kept would be painted anew every frame.
  const detailed = view.scale * TILE >= BLOCK_TILE_PX && (bx1 - bx0 + 1) * (by1 - by0 + 1) <= MAX_BLOCKS;
  const { small, blocks } = landOf(w);
  let done = true;
  const until = performance.now() + PAINT_MS;
  const missing = (bx: number, by: number) => !blocks.has(by * 1000 + bx);
  let plain = !detailed;
  for (let by = by0; by <= by1 && !plain; by++) for (let bx = bx0; bx <= bx1; bx++) if (missing(bx, by)) plain = true;
  if (plain) ctx.drawImage(small, 0, 0, w.width * TILE, w.height * TILE);
  if (!detailed) return true;
  for (let by = by0; by <= by1; by++) {
    for (let bx = bx0; bx <= bx1; bx++) {
      if (missing(bx, by) && performance.now() > until) {
        done = false;
        continue;
      }
      ctx.drawImage(blockOf(w, bx, by), bx * BLOCK * TILE, by * BLOCK * TILE, BLOCK * TILE + 0.5, BLOCK * TILE + 0.5);
    }
  }
  return done;
}

/** Below this many pixels per tile camps, oases and armies shrink to specks. */
const FAR_TILE_PX = 4;

/** What the colours of the map stand for: each clan, or its whole side. */
export type MapColors = 'clans' | 'sides';
let mapColors: MapColors = 'clans';
export const setMapColors = (c: MapColors): void => void (mapColors = c);
/** Clans that stand alone, when the map shows sides. */
const ALONE_COLOR = '#8d8472';

/** Share of its journey a movement has covered at the game hour `now`. */
export function journey(m: Movement, now: number): number {
  return Math.min(1, Math.max(0, (now - m.departAt) / Math.max(1e-6, m.arriveAt - m.departAt)));
}

export function villageColor(game: GameState, v: Village): string {
  if (v.owner === 'player') return PLAYER_COLOR;
  if (mapColors === 'sides' && v.owner !== 'barbarian') return allianceOf(game, v.owner)?.color ?? ALONE_COLOR;
  return ownerColor(game, v.owner);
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

/** Halos around villages, 0–1 each, in one colour: the observer's map overlays. */
export interface Halo {
  values: Map<string, number>;
  color: string;
}

/** Places a news story is about: rings around villages and the roads between them. */
export interface Mark {
  villages: string[];
  roads: [string, string][];
  /** 0–1 while the rings spread out to catch the eye; 1 when at rest. */
  t: number;
}

/** Below this many pixels per tile, villages are dots. */
export const SPRITE_TILE_PX = 12.5;

/** How wide a village stands on the map, in tiles. */
export function villageTiles(v: Village): number {
  if (v.oasis) return 0.84;
  if (v.relic) return 1.7;
  return spriteTiles(v.owner === 'barbarian' ? 'camp' : 'clan', villageLevel(v));
}

/** From a village's middle to the near edge of its ground, in map units. */
const groundDepth = (v: Village): number => (v.relic ? 0.9 : villageTiles(v) * 0.36) * TILE;

/** The outline of a village's ground, a little wider than the picture. */
function groundRing(ctx: CanvasRenderingContext2D, cx: number, cy: number, width: number) {
  ctx.beginPath();
  ctx.ellipse(cx, cy + width * 0.02, width / 2, width * 0.31, 0, 0, Math.PI * 2);
}

/**
 * The village under a point of the map (in tiles, with fractions): pictures are bigger than their tile, so a
 * click on a roof counts. The tile's own village wins, then the nearest one in front.
 */
export function villageUnder(game: GameState, x: number, y: number, tilePx: number): Village | undefined {
  let best: Village | undefined;
  for (const id of game.villageOrder) {
    const v = game.villages[id];
    const dx = x - v.x - 0.5;
    const dy = y - v.y - 0.5;
    if (Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5) return v;
    const r = villageTiles(v) / 2;
    if (tilePx < SPRITE_TILE_PX || v.oasis || Math.abs(dx) > r || dy > r * 0.65 || dy < -r * 0.95) continue;
    if (!best || v.y > best.y) best = v;
  }
  return best;
}

function drawMark(ctx: CanvasRenderingContext2D, game: GameState, mark: Mark, px: number, big: boolean) {
  ctx.lineCap = 'round';
  for (const [a, b] of mark.roads) {
    const from = game.villages[a];
    const to = game.villages[b];
    if (!from || !to) continue;
    for (const [color, width] of [
      ['rgba(30,12,4,0.8)', 7],
      ['#ffe27a', 3.5],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * px;
      ctx.beginPath();
      ctx.moveTo((from.x + 0.5) * TILE, (from.y + 0.5) * TILE);
      ctx.lineTo((to.x + 0.5) * TILE, (to.y + 0.5) * TILE);
      ctx.stroke();
    }
  }
  ctx.lineCap = 'butt';
  for (const id of mark.villages) {
    const v = game.villages[id];
    if (!v) continue;
    const [cx, cy] = [(v.x + 0.5) * TILE, (v.y + 0.5) * TILE];
    const width = Math.max(big ? villageTiles(v) * TILE * 1.2 : 0, 18 * px);
    ctx.strokeStyle = 'rgba(30,12,4,0.8)';
    ctx.lineWidth = 6 * px;
    groundRing(ctx, cx, cy, width);
    ctx.stroke();
    ctx.strokeStyle = '#ffe27a';
    ctx.lineWidth = 3 * px;
    ctx.stroke();
    if (mark.t < 1) {
      ctx.globalAlpha = 1 - mark.t;
      groundRing(ctx, cx, cy, width + mark.t * 90 * px);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

/**
 * Draws the whole map for one frame. The context's transform maps map units to the screen.
 * `now` is the game hour on screen, so armies move smoothly between engine syncs.
 */
export function drawMap(
  ctx: CanvasRenderingContext2D,
  game: GameState,
  view: View,
  sel: { x: number; y: number } | null,
  activeId: string,
  now: number,
  halo?: Halo | null,
  mark?: Mark | null,
): boolean {
  const w = game.world;
  const tilePx = view.scale * TILE;
  ctx.imageSmoothingEnabled = true;
  const done = drawLand(ctx, w, view);
  // The whole of a wide land: only the clans stand out.
  const far = tilePx < FAR_TILE_PX;

  // The season on the land.
  const season = seasonOf(game.time).id;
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
    const t = journey(m, now);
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
        : m.kind === 'reinforce' || m.kind === 'support'
          ? '#ffffff'
          : m.kind === 'return'
            ? '#8fc46a'
            : m.kind === 'scout'
              ? '#a0c8ff'
              : '#e0654f';
    ctx.strokeStyle = color;
    ctx.globalAlpha = far ? 0.5 : 0.85;
    ctx.lineWidth = far ? px : Math.max(1.5, 2 * px);
    ctx.setLineDash([4 * Math.max(1, px * 2), 4 * Math.max(1, px * 2)]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    const mx = ax + (bx - ax) * t;
    const my = ay + (by - ay) * t;
    const r = far ? 2 * px : Math.max(3.5, 5 * px);
    ctx.fillStyle = color;
    ctx.strokeStyle = '#1a140f';
    ctx.lineWidth = Math.max(1, 1.5 * px);
    ctx.beginPath();
    ctx.arc(mx, my, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Villages: little pictures that grow with their level, or dots when zoomed far out. Far ones first, so near ones overlap them.
  const big = tilePx >= SPRITE_TILE_PX;
  const named = tilePx >= 21;
  const minR = 3 * px;
  const seen = game.villageOrder
    .map((id) => game.villages[id])
    .filter((v) => {
      const out = v.relic ? GUARD_RANGE : 0;
      return v.x >= view.x0 - 1 - out && v.x <= view.x1 + 1 + out && v.y >= view.y0 - 1 - out && v.y <= view.y1 + 2 + out && isExplored(w, v.x, v.y);
    })
    .sort((p, q) => p.y - q.y);
  for (const v of seen) {
    const cx = v.x * TILE + TILE / 2;
    const cy = v.y * TILE + TILE / 2;
    ctx.lineWidth = Math.max(1, 1.2 * px);
    ctx.strokeStyle = '#1a140f';
    if (v.relic) {
      if (v.owner === 'barbarian' && w.heart !== undefined) {
        // How far its guardians look: whoever settles inside is attacked.
        ctx.strokeStyle = 'rgba(200,60,40,0.55)';
        ctx.setLineDash([6 * px, 5 * px]);
        ctx.beginPath();
        ctx.arc(cx, cy, GUARD_RANGE * TILE, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = '#1a140f';
      }
      const glow = ctx.createRadialGradient(cx, cy, 1, cx, cy, TILE * 1.6);
      glow.addColorStop(0, 'rgba(255,210,110,0.6)');
      glow.addColorStop(1, 'rgba(255,210,110,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(cx - TILE * 1.6, cy - TILE * 1.6, TILE * 3.2, TILE * 3.2);
      if (v.owner !== 'barbarian') {
        ctx.fillStyle = villageColor(game, v);
        ctx.beginPath();
        ctx.arc(cx, cy, Math.max(minR, TILE * 0.86), 0, Math.PI * 2);
        ctx.fill();
      }
      star(ctx, cx, cy, Math.max(minR * 1.3, TILE * 0.84));
      ctx.fillStyle = '#ffd35c';
      ctx.fill();
      ctx.strokeStyle = '#5a3a0a';
      ctx.stroke();
    } else if (far && (v.oasis || v.owner === 'barbarian')) {
      ctx.fillStyle = v.oasis ? OASIS_COLOR[v.oasis.kind] : TIER_COLOR[villageLevel(v)];
      ctx.globalAlpha = 0.55;
      ctx.fillRect(cx - px, cy - px, 2 * px, 2 * px);
      ctx.globalAlpha = 1;
    } else if (v.oasis) {
      const held = v.oasis.holder ? game.villages[v.oasis.holder] : undefined;
      diamond(ctx, cx, cy, Math.max(minR, TILE * 0.42));
      ctx.fillStyle = OASIS_COLOR[v.oasis.kind];
      ctx.fill();
      ctx.strokeStyle = held ? villageColor(game, held) : '#1a140f';
      ctx.lineWidth = held ? Math.max(2, 2.4 * px) : Math.max(1, 1.2 * px);
      ctx.stroke();
    } else {
      const camp = v.owner === 'barbarian';
      const mine = v.owner === 'player';
      const level = villageLevel(v);
      const color = camp ? TIER_COLOR[level] : villageColor(game, v);
      if (big) {
        const width = spriteTiles(camp ? 'camp' : 'clan', level) * TILE;
        if (mine) {
          // Your own villages stand on a light rim, the active one on a wide one.
          ctx.strokeStyle = '#fff3e0';
          ctx.lineWidth = (v.id === activeId ? 3 : 1.5) * px;
          groundRing(ctx, cx, cy, width * 1.1);
          ctx.stroke();
        }
        stampVillage(ctx, camp ? 'camp' : 'clan', level, color, cx, cy, width);
      } else {
        // Dots grow with the level too: round for clans, square for barbarians.
        const r = camp ? Math.max(minR * 0.7, TILE * (0.2 + 0.06 * level)) : Math.max(minR, TILE * (0.36 + 0.1 * level));
        ctx.fillStyle = color;
        ctx.beginPath();
        if (camp) ctx.rect(cx - r, cy - r, r * 2, r * 2);
        else ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = mine ? '#fff3e0' : '#1a140f';
        ctx.lineWidth = Math.max(1, (mine && v.id === activeId ? 2.5 : 1.2) * px);
        ctx.stroke();
      }
    }
  }

  if (mark) drawMark(ctx, game, mark, px, big);

  // Names go on top of every picture, clan villages with their level on a little shield.
  if (named) {
    const size = 11.5 * px;
    ctx.textBaseline = 'middle';
    for (const v of seen) {
      const camp = v.owner === 'barbarian';
      if (v.oasis || (camp && !v.relic && tilePx < 40)) continue;
      const cx = v.x * TILE + TILE / 2;
      const y = v.y * TILE + TILE / 2 + groundDepth(v) + size * 0.75;
      ctx.font = `600 ${size}px "Source Sans 3 Variable", "Source Sans 3", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3 * px;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(20,14,8,0.85)';
      ctx.fillStyle = v.owner === 'player' ? '#ffe2b8' : '#f4ead2';
      const shield = !camp && !v.relic;
      const x = cx + (shield ? size * 0.6 : 0);
      ctx.strokeText(v.name, x, y);
      ctx.fillText(v.name, x, y);
      if (shield) {
        const bx = x - ctx.measureText(v.name).width / 2 - size * 0.75;
        ctx.beginPath();
        ctx.arc(bx, y, size * 0.6, 0, Math.PI * 2);
        ctx.fillStyle = '#e2b85c';
        ctx.fill();
        ctx.strokeStyle = '#2a1806';
        ctx.lineWidth = px;
        ctx.stroke();
        ctx.fillStyle = '#2a1806';
        ctx.font = `800 ${size * 0.88}px "Source Sans 3 Variable", "Source Sans 3", sans-serif`;
        ctx.fillText(String(villageLevel(v)), bx, y + size * 0.05);
      }
    }
  }

  if (sel) {
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.5, 2 * px);
    const v = big ? seen.find((x) => x.x === sel.x && x.y === sel.y && !x.oasis) : undefined;
    if (v) {
      groundRing(ctx, sel.x * TILE + TILE / 2, sel.y * TILE + TILE / 2, villageTiles(v) * TILE * 1.2);
      ctx.stroke();
    } else ctx.strokeRect(sel.x * TILE + 0.5, sel.y * TILE + 0.5, TILE - 1, TILE - 1);
  }
  return done;
}

/** The minimap: the land, every village as a dot, and the visible area as a frame. */
export function drawMinimap(ctx: CanvasRenderingContext2D, game: GameState, size: number, frame: { x: number; y: number; w: number; h: number }) {
  const w = game.world;
  const k = size / w.width;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(landCanvas(w), 0, 0, size, size);
  if (seasonOf(game.time).id === 'winter') {
    ctx.fillStyle = 'rgba(236,242,248,0.35)';
    ctx.fillRect(0, 0, size, size);
  }
  for (const id of game.villageOrder) {
    const v = game.villages[id];
    if (v.oasis) continue;
    ctx.fillStyle = v.relic ? '#ffd35c' : v.owner === 'barbarian' ? 'rgba(40,30,20,0.55)' : villageColor(game, v);
    const r = v.owner === 'player' || v.relic ? 2.4 : v.owner === 'barbarian' ? 0.9 : 1 + 0.22 * villageLevel(v);
    ctx.fillRect((v.x + 0.5) * k - r, (v.y + 0.5) * k - r, r * 2, r * 2);
  }
  ctx.strokeStyle = '#fff3d6';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(frame.x * k, frame.y * k, frame.w * k, frame.h * k);
}
