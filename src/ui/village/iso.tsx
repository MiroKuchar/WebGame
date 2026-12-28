import { createContext, useContext, type ReactNode } from 'react';
import type { SeasonId } from '../../data/seasons';

/*
 * A small isometric (2:1) drawing kit. Positions are in "iso units": `a` runs down-right, `b` runs
 * down-left, and one unit along either is one screen pixel across. Heights are screen pixels up.
 * Light comes from the upper left: faces towards the viewer's left are lit, faces to the right are in shade.
 */

export type P = [number, number];

/** The season the picture is drawn in: it changes trees, fields and roofs. */
export const Season = createContext<SeasonId>('summer');
const SNOW = '#f3f7fa';
const SNOW_SHADE = '#cfdbe6';
/** Trodden earth: roads, yards and paths share it, so that they join without a seam. */
const EARTH = { fill: '#c4a876', edge: '#96794c', rut: '#a3875a' };
export const earthIn = (season: SeasonId) => (season === 'winter' ? { fill: '#cdbfa6', edge: '#a4957c', rut: '#ab9c82' } : EARTH);
/** A point between two others. */
const between = (p: P, q: P, k: number): P => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];

/** Screen offset of an iso position. */
export const iso = (a: number, b: number): P => [a - b, (a + b) / 2];
const up = (p: P, h: number): P => [p[0], p[1] - h];
const add = (p: P, q: P): P => [p[0] + q[0], p[1] + q[1]];
const pts = (...ps: P[]) => ps.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

/** Footprint corners of a w×d rectangle centred on the origin: front (bottom), right, back (top), left. */
export function footprint(w: number, d: number) {
  return {
    f: iso(w / 2, d / 2),
    r: iso(w / 2, -d / 2),
    b: iso(-w / 2, -d / 2),
    l: iso(-w / 2, d / 2),
  };
}

export interface Material {
  lit: string;
  shade: string;
  top?: string;
  line?: string;
}

export const MAT = {
  timber: { lit: '#b98a55', shade: '#835a33', top: '#a07444', line: '#4f3418' },
  plaster: {
    lit: '#efe4c8',
    shade: '#c3ae88',
    top: '#ddd0b0',
    line: '#5e3f22',
  },
  stone: { lit: '#d2c9b6', shade: '#9b917e', top: '#bab09c', line: '#6f6656' },
  darkStone: {
    lit: '#aba291',
    shade: '#7b7262',
    top: '#958c7b',
    line: '#585042',
  },
  thatch: { lit: '#d8b468', shade: '#a6823f', line: '#8a6a30' },
  canvasRed: { lit: '#d4664a', shade: '#a4442e' },
  canvasCream: { lit: '#f1e6c8', shade: '#c9b994' },
} satisfies Record<string, Material>;

/** A lighter (f > 1) or darker (f < 1) version of a #rrggbb colour. */
export function tone(hex: string, f: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f))));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export const roofMat = (hex: string): Material => ({
  lit: tone(hex, 1.18),
  shade: tone(hex, 0.78),
  line: tone(hex, 0.6),
});

/** Something placed at an iso position. */
export const At = ({ a = 0, b = 0, z = 0, children }: { a?: number; b?: number; z?: number; children: ReactNode }) => {
  const [x, y] = iso(a, b);
  return <g transform={`translate(${x.toFixed(1)},${(y - z).toFixed(1)})`}>{children}</g>;
};

/** A point on the lit (left) face of a w×d box: t runs 0→1 from its left to its front corner, z is height. */
export const onLeft = (w: number, d: number, t: number, z: number): P => {
  const { l, f } = footprint(w, d);
  return up([l[0] + (f[0] - l[0]) * t, l[1] + (f[1] - l[1]) * t], z);
};
/** A point on the shaded (right) face: t runs 0→1 from its front to its right corner. */
export const onRight = (w: number, d: number, t: number, z: number): P => {
  const { f, r } = footprint(w, d);
  return up([f[0] + (r[0] - f[0]) * t, f[1] + (r[1] - f[1]) * t], z);
};

/** A quad on a face, from t0 to t1 and z0 to z1. */
export function FaceQuad({
  side,
  w,
  d,
  t0,
  t1,
  z0,
  z1,
  fill,
  stroke,
}: {
  side: 'left' | 'right';
  w: number;
  d: number;
  t0: number;
  t1: number;
  z0: number;
  z1: number;
  fill: string;
  stroke?: string;
}) {
  const on = side === 'left' ? onLeft : onRight;
  return <polygon points={pts(on(w, d, t0, z0), on(w, d, t1, z0), on(w, d, t1, z1), on(w, d, t0, z1))} fill={fill} stroke={stroke} strokeWidth={stroke ? 0.8 : undefined} />;
}

/** A soft shadow cast to the lower right. */
export function Shadow({ w, d, h }: { w: number; d: number; h: number }) {
  const { f, r, b, l } = footprint(w, d);
  const s: P = [h * 0.75, h * 0.22];
  return <polygon points={pts(l, f, add(f, s), add(r, s), add(b, s), b)} fill="rgba(36,26,10,0.24)" />;
}

/** A solid box standing on the origin. */
export function Box({ w, d, h, m, outline = true }: { w: number; d: number; h: number; m: Material; outline?: boolean }) {
  const { f, r, b, l } = footprint(w, d);
  const stroke = outline ? 'rgba(40,26,12,0.55)' : undefined;
  return (
    <g strokeWidth={0.8} stroke={stroke} strokeLinejoin="round">
      <polygon points={pts(l, f, up(f, h), up(l, h))} fill={m.lit} />
      <polygon points={pts(f, r, up(r, h), up(f, h))} fill={m.shade} />
      <polygon points={pts(up(l, h), up(f, h), up(r, h), up(b, h))} fill={m.top ?? m.lit} />
    </g>
  );
}

/**
 * A gabled roof on top of a box of height h. The ridge runs along `along` ('a' = down-right, 'b' = down-left).
 * `over` is the overhang of the eaves.
 */
export function Gable({
  w,
  d,
  h,
  rise,
  m,
  wall,
  along = 'a',
  over = 4,
  tiles = true,
}: {
  w: number;
  d: number;
  h: number;
  rise: number;
  m: Material;
  wall: Material;
  along?: 'a' | 'b';
  over?: number;
  tiles?: boolean;
}) {
  const snowy = useContext(Season) === 'winter';
  const W = w + over * 2;
  const D = d + over * 2;
  const { f, r, b, l } = footprint(W, D);
  const fw = footprint(w, d);
  const hh = h - 1;
  const top = h + rise;
  const stroke = 'rgba(40,26,12,0.6)';
  if (along === 'a') {
    const ra = up(iso(-W / 2, 0), top);
    const rb = up(iso(W / 2, 0), top);
    const gable = [up(fw.f, hh), up(fw.r, hh), up(iso(w / 2, 0), top - 2)] as P[];
    const lines = tiles ? Array.from({ length: 5 }, (_, i) => (i + 1) / 6) : [];
    return (
      <g strokeLinejoin="round">
        <polygon points={pts(up(b, hh), up(r, hh), rb, ra)} fill={m.shade} stroke={stroke} strokeWidth={0.8} />
        <polygon points={pts(...gable)} fill={wall.shade} stroke={stroke} strokeWidth={0.8} />
        <polygon points={pts(up(l, hh), up(f, hh), rb, ra)} fill={m.lit} stroke={stroke} strokeWidth={0.8} />
        {lines.map((k) => {
          const p0 = up(l, hh);
          const p1 = up(f, hh);
          const a0: P = [p0[0] + (ra[0] - p0[0]) * k, p0[1] + (ra[1] - p0[1]) * k];
          const a1: P = [p1[0] + (rb[0] - p1[0]) * k, p1[1] + (rb[1] - p1[1]) * k];
          return <line key={k} x1={a0[0]} y1={a0[1]} x2={a1[0]} y2={a1[1]} stroke={m.line ?? stroke} strokeWidth={0.7} opacity={0.55} />;
        })}
        {snowy && <polygon points={pts(ra, rb, between(rb, up(f, hh), 0.5), between(ra, up(l, hh), 0.62))} fill={SNOW} opacity={0.92} />}
        <line x1={ra[0]} y1={ra[1]} x2={rb[0]} y2={rb[1]} stroke={snowy ? SNOW : tone(m.lit, 1.25)} strokeWidth={snowy ? 2.6 : 1.4} />
      </g>
    );
  }
  const ra = up(iso(0, -D / 2), top);
  const rb = up(iso(0, D / 2), top);
  const gable = [up(fw.l, hh), up(fw.f, hh), up(iso(0, d / 2), top - 2)] as P[];
  const lines = tiles ? Array.from({ length: 5 }, (_, i) => (i + 1) / 6) : [];
  return (
    <g strokeLinejoin="round">
      <polygon points={pts(up(l, hh), up(b, hh), ra, rb)} fill={m.lit} stroke={stroke} strokeWidth={0.8} />
      <polygon points={pts(up(f, hh), up(r, hh), ra, rb)} fill={m.shade} stroke={stroke} strokeWidth={0.8} />
      {lines.map((k) => {
        const p0 = up(f, hh);
        const p1 = up(r, hh);
        const a0: P = [p0[0] + (rb[0] - p0[0]) * k, p0[1] + (rb[1] - p0[1]) * k];
        const a1: P = [p1[0] + (ra[0] - p1[0]) * k, p1[1] + (ra[1] - p1[1]) * k];
        return <line key={k} x1={a0[0]} y1={a0[1]} x2={a1[0]} y2={a1[1]} stroke={m.line ?? stroke} strokeWidth={0.7} opacity={0.5} />;
      })}
      {snowy && <polygon points={pts(ra, rb, between(rb, up(f, hh), 0.5), between(ra, up(r, hh), 0.62))} fill={SNOW_SHADE} opacity={0.92} />}
      <polygon points={pts(...gable)} fill={wall.lit} stroke={stroke} strokeWidth={0.8} />
      <line x1={ra[0]} y1={ra[1]} x2={rb[0]} y2={rb[1]} stroke={snowy ? SNOW : tone(m.lit, 1.25)} strokeWidth={snowy ? 2.6 : 1.4} />
    </g>
  );
}

/** A four-sided pointed roof. */
export function Pyramid({ w, d, h, rise, m, over = 3 }: { w: number; d: number; h: number; rise: number; m: Material; over?: number }) {
  const snowy = useContext(Season) === 'winter';
  const { f, r, l } = footprint(w + over * 2, d + over * 2);
  const apex: P = [0, -(h + rise)];
  const stroke = 'rgba(40,26,12,0.6)';
  return (
    <g strokeLinejoin="round" strokeWidth={0.8} stroke={stroke}>
      <polygon points={pts(up(l, h - 1), up(f, h - 1), apex)} fill={m.lit} />
      <polygon points={pts(up(f, h - 1), up(r, h - 1), apex)} fill={m.shade} />
      {snowy && (
        <g stroke="none" opacity={0.92}>
          <polygon points={pts(apex, between(apex, up(l, h - 1), 0.6), between(apex, up(f, h - 1), 0.5))} fill={SNOW} />
          <polygon points={pts(apex, between(apex, up(f, h - 1), 0.5), between(apex, up(r, h - 1), 0.6))} fill={SNOW_SHADE} />
        </g>
      )}
    </g>
  );
}

/** Timber framing on a plastered face: posts and a beam. */
export function Framing({ w, d, h, side, posts = 3, color }: { w: number; d: number; h: number; side: 'left' | 'right'; posts?: number; color: string }) {
  const on = side === 'left' ? onLeft : onRight;
  const lines: [P, P][] = [];
  for (let i = 0; i <= posts; i++) lines.push([on(w, d, i / posts, 0), on(w, d, i / posts, h)]);
  lines.push([on(w, d, 0, h * 0.5), on(w, d, 1, h * 0.5)]);
  for (let i = 0; i < posts; i++) lines.push([on(w, d, i / posts, h * 0.5), on(w, d, (i + 1) / posts, h)]);
  return (
    <g stroke={color} strokeWidth={1.6} strokeLinecap="round">
      {lines.map(([p, q], i) => (
        <line key={i} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} />
      ))}
    </g>
  );
}

/** A door at t (0–1 along the face), on the lit face unless said otherwise. */
export const Door = ({
  w,
  d,
  t,
  wd = 0.16,
  hd = 13,
  fill = '#3b2614',
  side = 'left',
}: {
  w: number;
  d: number;
  t: number;
  wd?: number;
  hd?: number;
  fill?: string;
  side?: 'left' | 'right';
}) => <FaceQuad side={side} w={w} d={d} t0={t - wd / 2} t1={t + wd / 2} z0={0} z1={hd} fill={fill} stroke="rgba(30,18,8,0.7)" />;

/** A row of small windows on a face. */
export function Windows({ w, d, side, z, n, size = 5, fill = '#3a2a1a' }: { w: number; d: number; side: 'left' | 'right'; z: number; n: number; size?: number; fill?: string }) {
  const len = side === 'left' ? w : d;
  const tw = size / Math.max(1, len);
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const t = (i + 1) / (n + 1);
        return <FaceQuad key={i} side={side} w={w} d={d} t0={t - tw / 2} t1={t + tw / 2} z0={z} z1={z + size * 1.1} fill={fill} />;
      })}
    </>
  );
}

/** Crenellations along the top front edges of a box. */
export function Battlements({ w, d, h, m, n = 4 }: { w: number; d: number; h: number; m: Material; n?: number }) {
  const blocks: ReactNode[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = (i + 0.15) / n;
    const t1 = (i + 0.6) / n;
    blocks.push(<FaceQuad key={`l${i}`} side="left" w={w} d={d} t0={t0} t1={t1} z0={h} z1={h + 5} fill={m.lit} stroke="rgba(40,26,12,0.5)" />);
    blocks.push(<FaceQuad key={`r${i}`} side="right" w={w} d={d} t0={t0} t1={t1} z0={h} z1={h + 5} fill={m.shade} stroke="rgba(40,26,12,0.5)" />);
  }
  return <>{blocks}</>;
}

/** A flag on a pole, in a clan's colour. */
export const Banner = ({ h = 22, color }: { h?: number; color: string }) => (
  <g>
    <line x1={0} y1={0} x2={0} y2={-h} stroke="#4a3018" strokeWidth={1.4} />
    <path d={`M0,${-h} l12,3 -3,3.5 3,3.5 -12,0 z`} fill={color} stroke="rgba(30,18,8,0.6)" strokeWidth={0.6} className="flag" />
  </g>
);

/** Smoke from a chimney. */
export const Smoke = () => (
  <g className="smoke" opacity={0.5}>
    <circle cx={0} cy={-6} r={3} fill="#e8e2d6" />
    <circle cx={3} cy={-12} r={4} fill="#e8e2d6" />
    <circle cx={1} cy={-19} r={5} fill="#ece7dc" />
  </g>
);

const LEAVES = [
  { dark: '#3f5f2a', mid: '#5d8436', light: '#88ad52' },
  { dark: '#4a6a2c', mid: '#6b8f3a', light: '#97b558' },
  { dark: '#3b5a34', mid: '#557d44', light: '#7ea463' },
];
const AUTUMN_LEAVES = [
  { dark: '#8a4a1c', mid: '#bf6d25', light: '#e09a3e' },
  { dark: '#8c6a1e', mid: '#c4962f', light: '#e6c257' },
  { dark: '#7d3520', mid: '#a94a2a', light: '#d0713f' },
];
const BRANCHES = 'M0,0 V-15 M0,-9 L-8,-20 M0,-11 L8,-22 M0,-15 L-3,-30 M0,-15 L5,-31 M-5,-16 L-11,-19 M5,-18 L11,-19 M-6,-18 L-7,-26 M-2,-24 L-7,-29';

/** A broadleaf tree: green, turning in autumn, bare in winter. */
export function Tree({ s = 1, hue = 0 }: { s?: number; hue?: number }) {
  const season = useContext(Season);
  if (season === 'winter')
    return (
      <g transform={`scale(${s})`} fill="none" strokeLinecap="round">
        <ellipse cx={5} cy={1} rx={9} ry={3.4} fill="rgba(36,26,10,0.16)" />
        <path d={BRANCHES} stroke="#6a5442" strokeWidth={1.7} />
        <path d={BRANCHES} stroke={SNOW} strokeWidth={0.7} transform="translate(-0.7,-0.7)" opacity={0.9} />
      </g>
    );
  const { dark, mid, light } = (season === 'autumn' ? AUTUMN_LEAVES : LEAVES)[hue % 3];
  return (
    <g transform={`scale(${s})`}>
      <ellipse cx={8} cy={2} rx={13} ry={5} fill="rgba(36,26,10,0.25)" />
      <rect x={-1.6} y={-12} width={3.2} height={13} fill="#5a3d22" />
      <circle cx={0} cy={-20} r={11} fill={dark} />
      <circle cx={-2.5} cy={-22.5} r={8.5} fill={mid} />
      <circle cx={-4.5} cy={-25} r={4.5} fill={light} />
    </g>
  );
}

/** A conifer, with snow on its branches in winter. */
export function Pine({ s = 1 }: { s?: number }) {
  const snowy = useContext(Season) === 'winter';
  return (
    <g transform={`scale(${s})`}>
      <ellipse cx={7} cy={2} rx={10} ry={4} fill="rgba(36,26,10,0.25)" />
      <rect x={-1.3} y={-6} width={2.6} height={7} fill="#5a3d22" />
      <path d="M0,-34 L-9,-14 L-5,-14 L-11,-4 L11,-4 L5,-14 L9,-14 Z" fill="#33532e" />
      <path d="M0,-34 L-9,-14 L-5,-14 L-11,-4 L0,-4 Z" fill="#4c7340" />
      {snowy && <path d="M0,-34 L-6.3,-20 L-2.5,-22 L0,-19 L3,-22 L6,-21 Z M-5,-14 L-9,-7.4 L-4,-9 L0,-6.5 L4,-9 L8.4,-8 L5,-14 L0,-12 Z" fill={SNOW} opacity={0.93} />}
    </g>
  );
}

/** Deterministic random numbers, so the picture never jumps between renders. */
export function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export { pts, up };
