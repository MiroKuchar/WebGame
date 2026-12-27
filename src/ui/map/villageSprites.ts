/*
 * The villages on the world map. A clan's village has six looks, from three huts to a walled city with a
 * castle; a barbarian camp has four, from a few tents to a fortress. Each look is painted once per colour
 * into a small canvas and stamped on the map from then on.
 *
 * Inside a sprite one unit is half its width; (0, 0) is the middle of its ground.
 */

const PX = 120;
const LEFT = 1.12;
const TOP = 1.25;
const RIGHT = 1.12;
const BOTTOM = 0.75;
const INK = '#1f150c';

export type SpriteKind = 'clan' | 'camp';

/** Width on the map, in tiles, by level (index 0 = level 1). Villages stand at least three tiles apart. */
const WIDTH: Record<SpriteKind, number[]> = { clan: [1.4, 1.75, 2.05, 2.35, 2.65, 2.95], camp: [1.2, 1.4, 1.7, 2] };
export const spriteTiles = (kind: SpriteKind, level: number): number => WIDTH[kind][Math.min(WIDTH[kind].length, Math.max(1, level)) - 1];

type Ctx = CanvasRenderingContext2D;

/** Any CSS colour, darker (f < 1) or lighter (f > 1). */
function shade(ctx: Ctx, color: string, f: number): string {
  ctx.fillStyle = color;
  const hex = String(ctx.fillStyle);
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f <= 1 ? v * f : v + (255 - v) * (f - 1)));
  return `rgb(${c.join(',')})`;
}

function poly(ctx: Ctx, pts: [number, number][], fill: string, line = 0.018) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (line) {
    ctx.lineWidth = line;
    ctx.strokeStyle = INK;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

/** A house seen from a corner: gable end on the left, long side with the roof on the right. `y` is the ground. */
function house(ctx: Ctx, x: number, y: number, s: number, roof: string, wall = '#e9dcbc', tall = 0.34) {
  const [l, m, r] = [x - 0.5 * s, x - 0.08 * s, x + 0.5 * s];
  const h = tall * s;
  ctx.fillStyle = 'rgba(20,14,6,0.28)';
  ctx.beginPath();
  ctx.ellipse(x + 0.08 * s, y, 0.62 * s, 0.16 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  poly(ctx, [[m, y], [r, y], [r, y - h], [m, y - h]], shade(ctx, wall, 0.76));
  poly(ctx, [[l, y], [m, y], [m, y - h], [(l + m) / 2, y - h - 0.34 * s], [l, y - h]], wall);
  poly(ctx, [[(l + m) / 2, y - h - 0.38 * s], [r - 0.2 * s, y - h - 0.38 * s], [r + 0.05 * s, y - h + 0.03 * s], [m + 0.03 * s, y - h + 0.03 * s]], roof);
  poly(ctx, [[(l + m) / 2, y - h - 0.38 * s], [(l + m) / 2 + 0.05 * s, y - h - 0.38 * s], [l - 0.02 * s, y - h + 0.05 * s], [l - 0.07 * s, y - h + 0.03 * s]], shade(ctx, roof, 0.7), 0.01);
  ctx.fillStyle = '#4a321c';
  ctx.fillRect((l + m) / 2 - 0.06 * s, y - 0.2 * s, 0.12 * s, 0.2 * s);
}

/** A square tower with a pointed roof, or battlements when `roof` is null. */
function tower(ctx: Ctx, x: number, y: number, w: number, h: number, roof: string | null, stone: string) {
  poly(ctx, [[x - w / 2, y], [x, y], [x, y - h], [x - w / 2, y - h]], stone);
  poly(ctx, [[x, y], [x + w / 2, y], [x + w / 2, y - h], [x, y - h]], shade(ctx, stone, 0.74));
  if (roof) {
    poly(ctx, [[x - w * 0.64, y - h], [x, y - h - w * 1.05], [x, y - h]], shade(ctx, roof, 1.12));
    poly(ctx, [[x, y - h], [x, y - h - w * 1.05], [x + w * 0.64, y - h]], shade(ctx, roof, 0.75));
  } else {
    for (const d of [-0.5, -0.12, 0.26]) poly(ctx, [[x + d * w, y - h], [x + (d + 0.24) * w, y - h], [x + (d + 0.24) * w, y - h - 0.16 * w], [x + d * w, y - h - 0.16 * w]], stone, 0.012);
  }
  ctx.fillStyle = INK;
  ctx.fillRect(x - w * 0.3, y - h * 0.72, w * 0.12, w * 0.24);
}

function flag(ctx: Ctx, x: number, y: number, h: number, color: string) {
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.025;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - h);
  ctx.stroke();
  poly(ctx, [[x, y - h], [x + 0.3, y - h + 0.075], [x, y - h + 0.16]], color);
}

function tent(ctx: Ctx, x: number, y: number, s: number, color: string) {
  ctx.fillStyle = 'rgba(20,14,6,0.28)';
  ctx.beginPath();
  ctx.ellipse(x, y, 0.55 * s, 0.14 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  poly(ctx, [[x - 0.5 * s, y], [x - 0.02 * s, y - 0.72 * s], [x + 0.12 * s, y + 0.04 * s]], color);
  poly(ctx, [[x + 0.12 * s, y + 0.04 * s], [x - 0.02 * s, y - 0.72 * s], [x + 0.5 * s, y - 0.03 * s]], shade(ctx, color, 0.7));
  poly(ctx, [[x - 0.26 * s, y + 0.01 * s], [x - 0.08 * s, y - 0.38 * s], [x - 0.02 * s, y + 0.03 * s]], '#2b1b0e', 0);
}

const RX = 1;
const RY = 0.6;
const onRing = (a: number, k = 1): [number, number] => [Math.cos(a) * RX * k, Math.sin(a) * RY * k];

/** Half of the wall's ring: the far half goes behind the houses, the near half in front, with a gate. */
function palisade(ctx: Ctx, near: boolean, h: number, wood: string, spiky = false) {
  const n = 26;
  for (let i = 0; i < n; i++) {
    const a = (near ? 0 : Math.PI) + ((i + 0.5) / n) * Math.PI;
    if (near && Math.abs(a - Math.PI / 2) < 0.16) continue;
    const [x, y] = onRing(a);
    const w = 0.055;
    const tall = h * (spiky && i % 3 === 0 ? 1.35 : 1);
    poly(ctx, [[x - w, y], [x + w, y], [x + w, y - tall], [x, y - tall - 0.07], [x - w, y - tall]], i % 2 ? wood : shade(ctx, wood, 0.84), 0.012);
  }
}

function stoneWall(ctx: Ctx, near: boolean, h: number, color: string, towers: number) {
  const stone = near ? '#c3b8a3' : '#a79c88';
  const from = near ? 0 : Math.PI;
  const steps = 30;
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const [x, y] = onRing(from + (i / steps) * Math.PI);
    bottom.push([x, y]);
    top.push([x, y - h]);
  }
  poly(ctx, [...bottom, ...top.reverse()], stone);
  // Battlements.
  for (let i = 0; i < steps; i += 1) {
    if (i % 2) continue;
    const [x, y] = onRing(from + ((i + 0.5) / steps) * Math.PI);
    poly(ctx, [[x - 0.035, y - h], [x + 0.035, y - h], [x + 0.035, y - h - 0.05], [x - 0.035, y - h - 0.05]], stone, 0.01);
  }
  if (near) {
    // The gate, between two towers.
    tower(ctx, -0.16, RY + 0.01, 0.16, h * 1.55, color, stone);
    tower(ctx, 0.16, RY + 0.01, 0.16, h * 1.55, color, stone);
    poly(ctx, [[-0.075, RY], [0.075, RY], [0.075, RY - h * 0.62], [0, RY - h * 0.82], [-0.075, RY - h * 0.62]], '#3a2513');
  }
  for (let i = 0; i < towers; i++) {
    const a = from + (near ? [0.06, 0.24, 0.76, 0.94][i] : (i + 0.5) / towers) * Math.PI;
    const [x, y] = onRing(a);
    tower(ctx, x, y + 0.02, 0.17, h * 1.5, color, stone);
  }
}

/** House places spread over the ground, the middle left free; the far ones first. */
function places(n: number, free: number, reach: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; out.length < n && i < 400; i++) {
    const r = free + (reach - free) * Math.sqrt((out.length + 0.5) / n);
    const a = i * 2.39996 + 0.6;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r * 0.62 + 0.06;
    if (y > 0.3 && Math.abs(x) < 0.13) continue; // the street to the gate
    out.push([x, y]);
  }
  return out.sort((p, q) => p[1] - q[1]);
}

function ground(ctx: Ctx, color: string, ring: number, soil: string) {
  ctx.fillStyle = 'rgba(20,14,6,0.25)';
  ctx.beginPath();
  ctx.ellipse(0.02, 0.07, RX * 1.06, RY * 1.08, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = soil;
  ctx.strokeStyle = color;
  ctx.lineWidth = ring;
  ctx.beginPath();
  ctx.ellipse(0, 0.02, RX, RY, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
}

function clanVillage(ctx: Ctx, level: number, color: string) {
  ground(ctx, color, 0.1, '#b89a68');
  const plain = ['#a5673c', '#8f5a35', '#b57a45'];
  const roofs = [color, plain[0], shade(ctx, color, 0.8), plain[1], plain[2]];
  const spec = [
    { n: 3, size: 0.66, free: 0.36, reach: 0.44 },
    { n: 5, size: 0.52, free: 0.5, reach: 0.68 },
    { n: 8, size: 0.42, free: 0.46, reach: 0.74 },
    { n: 11, size: 0.36, free: 0.46, reach: 0.78 },
    { n: 15, size: 0.31, free: 0.48, reach: 0.82 },
    { n: 21, size: 0.27, free: 0.5, reach: 0.84 },
  ][level - 1];
  if (level === 3) palisade(ctx, false, 0.07, '#a07a48');
  if (level === 4) {
    palisade(ctx, false, 0.19, '#7d5630');
    for (const a of [1.22, 1.78]) tower(ctx, ...onRing(a * Math.PI), 0.17, 0.36, color, '#9a7146');
  }
  if (level >= 5) stoneWall(ctx, false, level === 6 ? 0.25 : 0.2, color, level === 6 ? 4 : 3);
  const all = places(spec.n, spec.free, spec.reach);
  const build = ([x, y]: [number, number], i: number) => house(ctx, x, y + spec.size * 0.2, spec.size * (i % 3 === 1 ? 0.88 : 1), roofs[i % roofs.length]);
  all.forEach((p, i) => p[1] < 0.08 && build(p, i));
  // The heart of the place: a hall, then a church, a keep, a castle.
  if (level === 2 || level === 3) house(ctx, 0, 0.14, level === 2 ? 0.66 : 0.62, color, '#f2e6c8', 0.42);
  if (level === 4) {
    tower(ctx, -0.2, 0.12, 0.2, 0.62, color, '#d9cfb9');
    house(ctx, 0.06, 0.14, 0.56, color, '#f2e6c8', 0.44);
  }
  if (level === 5) {
    tower(ctx, -0.26, 0.1, 0.22, 0.74, color, '#cfc4ae');
    house(ctx, 0.05, 0.13, 0.56, color, '#ddd2bc', 0.5);
    tower(ctx, 0.3, 0.12, 0.18, 0.5, color, '#cfc4ae');
  }
  if (level === 6) {
    tower(ctx, 0.02, -0.04, 0.3, 0.92, color, '#d8cdb8');
    tower(ctx, -0.34, 0.04, 0.21, 0.66, color, '#cfc4ae');
    tower(ctx, 0.38, 0.04, 0.21, 0.66, color, '#cfc4ae');
    poly(ctx, [[-0.34, 0.12], [0.38, 0.12], [0.38, -0.22], [-0.34, -0.22]], '#c3b8a3');
    poly(ctx, [[-0.08, 0.12], [0.12, 0.12], [0.12, -0.04], [0.02, -0.12], [-0.08, -0.04]], '#3a2513');
  }
  all.forEach((p, i) => p[1] >= 0.08 && build(p, i));
  if (level === 3) palisade(ctx, true, 0.07, '#a07a48');
  if (level === 4) {
    palisade(ctx, true, 0.19, '#7d5630');
    for (const a of [0.08, 0.41, 0.59, 0.92]) tower(ctx, ...onRing(a * Math.PI), 0.17, 0.36, color, '#9a7146');
  }
  if (level >= 5) stoneWall(ctx, true, level === 6 ? 0.25 : 0.2, color, 4);
  const mast = [[0.72, 0.1, 0.62], [0.02, -0.3, 0.42], [0.02, -0.28, 0.4], [-0.2, -0.68, 0.32], [-0.26, -0.84, 0.3], [0.02, -1.22 + 0.2, 0.22]][level - 1];
  flag(ctx, mast[0], mast[1], mast[2], color);
}

function camp(ctx: Ctx, tier: number, color: string) {
  ground(ctx, 'rgba(40,28,14,0.55)', 0.04, '#97825a');
  const hide = shade(ctx, color, 1.05);
  if (tier >= 3) palisade(ctx, false, tier === 4 ? 0.26 : 0.17, tier === 4 ? '#5a3a22' : '#7a5832', true);
  const n = [3, 5, 6, 9][tier - 1];
  const size = [0.66, 0.54, 0.46, 0.38][tier - 1];
  const all = places(n, tier === 1 ? 0.34 : 0.48, tier === 1 ? 0.46 : 0.72);
  const put = ([x, y]: [number, number], i: number) => (tier >= 3 && i % 2 ? house(ctx, x, y + size * 0.15, size, shade(ctx, color, 0.8), '#8d734c') : tent(ctx, x, y + size * 0.2, size, hide));
  all.forEach((p, i) => p[1] < 0.08 && put(p, i));
  if (tier <= 2) {
    // A fire in the middle.
    poly(ctx, [[-0.09, 0.14], [0, -0.07], [0.09, 0.14]], '#f0a030', 0.012);
    poly(ctx, [[-0.045, 0.14], [0, 0.03], [0.045, 0.14]], '#ffe08a', 0);
  } else {
    if (tier === 4) tower(ctx, -0.3, 0.06, 0.24, 0.62, null, '#6d5a48');
    house(ctx, 0.03, 0.15, tier === 4 ? 0.74 : 0.62, color, '#7d6443', 0.46);
    if (tier === 4) tower(ctx, 0.42, 0.1, 0.2, 0.5, null, '#6d5a48');
  }
  all.forEach((p, i) => p[1] >= 0.08 && put(p, i));
  if (tier >= 3) palisade(ctx, true, tier === 4 ? 0.26 : 0.17, tier === 4 ? '#5a3a22' : '#7a5832', true);
}

const cache = new Map<string, HTMLCanvasElement>();

/** The painted sprite. */
export function villageSprite(kind: SpriteKind, level: number, color: string): HTMLCanvasElement {
  const lv = Math.min(WIDTH[kind].length, Math.max(1, level));
  const key = `${kind}${lv}${color}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = Math.round((LEFT + RIGHT) * PX);
  c.height = Math.round((TOP + BOTTOM) * PX);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(PX, 0, 0, PX, LEFT * PX, TOP * PX);
  if (kind === 'clan') clanVillage(ctx, lv, color);
  else camp(ctx, lv, color);
  cache.set(key, c);
  return c;
}

/** Stamps a village on a canvas: (cx, cy) is the middle of its ground, `width` its width there. */
export function stampVillage(ctx: Ctx, kind: SpriteKind, level: number, color: string, cx: number, cy: number, width: number) {
  const u = width / 2;
  ctx.drawImage(villageSprite(kind, level, color), cx - LEFT * u, cy - TOP * u, (LEFT + RIGHT) * u, (TOP + BOTTOM) * u);
}

const urls = new Map<string, string>();

/** The sprite as an image address, for pictures in the interface. */
export function spriteUrl(kind: SpriteKind, level: number, color: string): string {
  const key = `${kind}${level}${color}`;
  let url = urls.get(key);
  if (!url) urls.set(key, (url = villageSprite(kind, level, color).toDataURL()));
  return url;
}
