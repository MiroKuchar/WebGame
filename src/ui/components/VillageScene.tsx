import type { KeyboardEvent, ReactNode } from 'react';
import { BUILDINGS, type BuildingId } from '../../data/buildings';
import { CULTURES } from '../../data/cultures';
import { FIELD_NAMES } from '../../data/fields';
import type { ResourceKey } from '../../data/resources';
import { checkUpgrade, currentLevel, maxLevel, pendingLevel, sameTarget } from '../../engine/construction';
import type { ConstructionTarget, GameState, Village } from '../../engine/types';

/*
 * The village as one picture (viewBox 1000×640), drawn in code.
 * The four resource fields sit in the corners and grow with their level; the buildings stand on fixed plots
 * inside the wall and change look at levels 1, 5, 10 and 15. Everything can be clicked or reached with Tab.
 */

const W = 1000;
const H = 640;
const CX = 500;
const CY = 335;
const RX = 258;
const RY = 200;

/** Ground point of each building plot, and its click box. */
const PLOTS: Record<Exclude<BuildingId, 'wall'>, { x: number; y: number; w: number; h: number }> = {
  hall: { x: 500, y: 345, w: 170, h: 130 },
  market: { x: 415, y: 205, w: 110, h: 80 },
  lodge: { x: 590, y: 205, w: 110, h: 95 },
  warehouse: { x: 350, y: 290, w: 110, h: 80 },
  granary: { x: 655, y: 290, w: 100, h: 90 },
  barracks: { x: 382, y: 440, w: 120, h: 85 },
  stable: { x: 662, y: 405, w: 120, h: 80 },
  workshop: { x: 590, y: 482, w: 110, h: 70 },
  watchtower: { x: 272, y: 340, w: 56, h: 140 },
};

/** Field areas: the drawing's anchor and the click area. */
const FIELDS: Record<ResourceKey, { x: number; y: number; area: string; badge: [number, number] }> = {
  timber: { x: 150, y: 115, area: '10,10 310,10 300,140 235,215 10,225', badge: [278, 40] },
  ore: { x: 850, y: 115, area: '690,10 990,10 990,225 765,215 700,140', badge: [722, 40] },
  clay: { x: 150, y: 535, area: '10,430 235,445 300,520 310,630 10,630', badge: [278, 610] },
  grain: { x: 850, y: 535, area: '765,445 990,430 990,630 690,630 700,520', badge: [722, 610] },
};

/** Look changes at levels 1, 5, 10 and 15. */
const tier = (level: number) => (level <= 0 ? 0 : level < 5 ? 1 : level < 10 ? 2 : level < 15 ? 3 : 4);

/** Deterministic pseudo-random numbers, so the picture does not change between frames. */
function rand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A darker (f < 1) or lighter (f > 1) version of a #rrggbb colour, as #rrggbb. */
const shade = (hex: string, f: number) => {
  const n = Number.parseInt(hex.slice(1), 16);
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v * f))).toString(16).padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
};

// ---------------------------------------------------------------- shapes

/** A house seen from the front-right: gable end facing us, roof running back. Ground at y = 0. */
function House(p: { x?: number; w: number; h: number; d?: number; roofH: number; roof: string; wall?: string; door?: boolean; windows?: number }) {
  const { x = 0, w, h, d = 22, roofH, roof } = p;
  const wall = p.wall ?? '#b99b72';
  const l = x - w / 2;
  const r = x + w / 2;
  const dy = d * 0.5;
  const wins = p.windows ?? 0;
  return (
    <g>
      {/* side wall */}
      <polygon points={`${r},0 ${r + d},${-dy} ${r + d},${-h - dy} ${r},${-h}`} fill={shade(wall, 0.72)} />
      {/* front wall */}
      <rect x={l} y={-h} width={w} height={h} fill={wall} />
      {/* roof slope running back */}
      <polygon points={`${x},${-h - roofH} ${r + 5},${-h + 2} ${r + 5 + d},${-h + 2 - dy} ${x + d},${-h - roofH - dy}`} fill={shade(roof, 0.8)} />
      {/* gable */}
      <polygon points={`${l - 5},${-h + 2} ${x},${-h - roofH} ${r + 5},${-h + 2}`} fill={roof} />
      <polyline points={`${l - 5},${-h + 2} ${x},${-h - roofH} ${r + 5},${-h + 2}`} fill="none" stroke={shade(roof, 0.55)} strokeWidth={2} />
      {p.door !== false && <rect x={x - Math.min(9, w / 8)} y={-Math.min(22, h * 0.6)} width={Math.min(18, w / 4)} height={Math.min(22, h * 0.6)} rx={3} fill="#4a3322" />}
      {Array.from({ length: wins }, (_, i) => {
        const wx = l + ((i + 1) * w) / (wins + 1) - 5;
        return Math.abs(wx + 5 - x) < 14 ? null : <rect key={i} x={wx} y={-h * 0.72} width={10} height={9} fill="#f3d48a" stroke="#4a3322" strokeWidth={1.5} />;
      })}
    </g>
  );
}

const Shadow = ({ w, x = 0 }: { w: number; x?: number }) => <ellipse cx={x + 8} cy={2} rx={w / 2 + 14} ry={9} fill="rgba(0,0,0,0.22)" />;

function Flag({ x, y, color, h = 34 }: { x: number; y: number; color: string; h?: number }) {
  return (
    <g>
      <line x1={x} y1={y} x2={x} y2={y - h} stroke="#3a2a1a" strokeWidth={2.5} />
      <path d={`M${x},${y - h} l22,5 l-22,7 z`} fill={color} className="flag" />
    </g>
  );
}

function Crate({ x, y, s = 10 }: { x: number; y: number; s?: number }) {
  return (
    <g>
      <rect x={x} y={y - s} width={s} height={s} fill="#9a7146" stroke="#5a3d22" strokeWidth={1.2} />
      <line x1={x} y1={y - s} x2={x + s} y2={y} stroke="#5a3d22" strokeWidth={1} />
    </g>
  );
}

function Scaffold({ w, h }: { w: number; h: number }) {
  const cols = Math.max(2, Math.round(w / 28));
  return (
    <g className="scaffold" stroke="#c9a46a" strokeWidth={2.2} opacity={0.95}>
      {Array.from({ length: cols + 1 }, (_, i) => {
        const x = -w / 2 + (i * w) / cols;
        return <line key={`p${i}`} x1={x} y1={4} x2={x} y2={-h} />;
      })}
      {[0.35, 0.7].map((f) => (
        <line key={f} x1={-w / 2 - 3} y1={-h * f} x2={w / 2 + 3} y2={-h * f} />
      ))}
      {Array.from({ length: cols }, (_, i) => {
        const x = -w / 2 + (i * w) / cols;
        return <line key={`b${i}`} x1={x} y1={-h * 0.35} x2={x + w / cols} y2={-h * 0.7} strokeWidth={1.4} />;
      })}
    </g>
  );
}

// ---------------------------------------------------------------- buildings

function BuildingArt({ id, level, roof }: { id: Exclude<BuildingId, 'wall'>; level: number; roof: string }): ReactNode {
  const t = tier(level);
  const s = [0, 0.78, 0.9, 1.02, 1.12][t];
  const stone = t >= 3;
  const wall = stone ? '#a9a193' : '#b99b72';
  switch (id) {
    case 'hall':
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={130} />
          {t >= 3 && <House x={-62} w={46} h={34} roofH={24} roof={roof} wall={wall} windows={1} door={false} />}
          {t >= 3 && <House x={72} w={46} h={34} roofH={24} roof={roof} wall={wall} windows={1} door={false} />}
          <House w={110} h={52} d={30} roofH={44} roof={roof} wall={wall} windows={4} />
          {t >= 4 && <House x={0} w={30} h={30} d={14} roofH={26} roof={shade(roof, 1.15)} wall={wall} door={false} />}
          <Flag x={0} y={-96} color={roof} h={30} />
          {t >= 2 && <Flag x={-50} y={-56} color="#e0893a" h={22} />}
        </g>
      );
    case 'warehouse':
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={80} />
          {t >= 3 && (
            <g transform="translate(-30,-10)">
              <House w={50} h={26} d={18} roofH={16} roof={shade(roof, 0.8)} wall={wall} door={false} />
            </g>
          )}
          <House w={80} h={34} d={26} roofH={20} roof={shade(roof, 0.9)} wall={wall} />
          {Array.from({ length: t + 1 }, (_, i) => (
            <Crate key={i} x={-58 + (i % 3) * 11} y={-(Math.floor(i / 3) * 10)} />
          ))}
        </g>
      );
    case 'granary':
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={70} />
          {Array.from({ length: Math.max(1, t) }, (_, i) => {
            const x = [0, -26, 26, 0][i];
            const y = [0, 6, 6, 10][i];
            const r = i === 0 ? 20 : 15;
            const h = i === 0 ? 44 : 32;
            return (
              <g key={i} transform={`translate(${x},${y})`}>
                <rect x={-r} y={-h} width={r * 2} height={h} fill={stone ? '#b8ad98' : '#c8a771'} stroke="#6b4e2e" strokeWidth={1.2} />
                <ellipse cx={0} cy={0} rx={r} ry={5} fill={stone ? '#9b9282' : '#a88655'} />
                <polygon points={`${-r - 4},${-h} 0,${-h - r * 1.2} ${r + 4},${-h}`} fill={roof} stroke={shade(roof, 0.55)} strokeWidth={1.5} />
              </g>
            );
          })}
          <ellipse cx={30} cy={2} rx={7} ry={5} fill="#d9c27a" stroke="#8a6d34" />
        </g>
      );
    case 'barracks':
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={86} />
          <rect x={-62} y={-4} width={50} height={22} fill="#7a6a48" opacity={0.6} rx={3} />
          <House x={18} w={74} h={36} d={24} roofH={24} roof={roof} wall={wall} windows={2} />
          {/* spear rack */}
          {Array.from({ length: 2 + t }, (_, i) => (
            <line key={i} x1={-56 + i * 6} y1={8} x2={-52 + i * 6} y2={-26} stroke="#cfc6b5" strokeWidth={1.6} />
          ))}
          <line x1={-60} y1={-6} x2={-52 + (2 + t) * 6} y2={-6} stroke="#5a3d22" strokeWidth={2.5} />
          {t >= 2 && <Flag x={-20} y={-4} color={roof} h={26} />}
        </g>
      );
    case 'stable':
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={100} />
          <House w={96} h={28} d={24} roofH={18} roof={roof} wall={wall} windows={0} />
          {[-36, -14, 14, 36].map((x) => (
            <rect key={x} x={x - 7} y={-20} width={14} height={20} fill="#4a3322" />
          ))}
          {/* fence */}
          <g stroke="#7a5a36" strokeWidth={2}>
            <line x1={-64} y1={14} x2={66} y2={14} />
            <line x1={-64} y1={8} x2={66} y2={8} />
            {Array.from({ length: 8 }, (_, i) => (
              <line key={i} x1={-64 + i * 18.5} y1={18} x2={-64 + i * 18.5} y2={4} />
            ))}
          </g>
          {t >= 2 && <ellipse cx={70} cy={-4} rx={10} ry={7} fill="#d9c27a" stroke="#8a6d34" />}
          {t >= 3 && <ellipse cx={-70} cy={-4} rx={10} ry={7} fill="#d9c27a" stroke="#8a6d34" />}
        </g>
      );
    case 'workshop':
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={90} />
          {/* open shed on posts */}
          <g stroke="#5a3d22" strokeWidth={3}>
            <line x1={-40} y1={0} x2={-40} y2={-32} />
            <line x1={40} y1={0} x2={40} y2={-32} />
          </g>
          <polygon points="-48,-30 0,-56 48,-30" fill={roof} stroke={shade(roof, 0.55)} strokeWidth={1.5} />
          {/* a ram: a log on wheels */}
          <rect x={-30} y={-14} width={46} height={8} rx={4} fill="#7a5532" />
          <circle cx={-22} cy={-3} r={5} fill="#3a2a1a" />
          <circle cx={8} cy={-3} r={5} fill="#3a2a1a" />
          {level >= 3 && (
            <g transform="translate(58,0)">
              <line x1={-14} y1={0} x2={0} y2={-26} stroke="#6b4a2a" strokeWidth={3} />
              <line x1={14} y1={0} x2={0} y2={-26} stroke="#6b4a2a" strokeWidth={3} />
              <line x1={0} y1={-24} x2={22} y2={-42} stroke="#8a6a42" strokeWidth={3} />
              <circle cx={23} cy={-43} r={4} fill="#6b6b6b" />
            </g>
          )}
        </g>
      );
    case 'market': {
      const stalls = Math.min(4, 1 + t);
      const colors = ['#c0503a', '#3d6ea8', '#c9a63c', '#4f8a4a'];
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={stalls * 26} />
          {Array.from({ length: stalls }, (_, i) => {
            const x = (i - (stalls - 1) / 2) * 28;
            const c = colors[i % 4];
            return (
              <g key={i} transform={`translate(${x},${i % 2 ? 6 : 0})`}>
                <rect x={-11} y={-14} width={22} height={14} fill="#9a7146" />
                <line x1={-11} y1={-14} x2={-11} y2={-28} stroke="#5a3d22" strokeWidth={1.5} />
                <line x1={11} y1={-14} x2={11} y2={-28} stroke="#5a3d22" strokeWidth={1.5} />
                <path d="M-14,-24 L14,-24 L12,-32 L-12,-32 Z" fill={c} />
                <path d="M-14,-24 L-7,-24 L-6,-32 L-12,-32 Z M0,-24 L7,-24 L6,-32 L0,-32 Z" fill="#f3e6c8" opacity={0.85} />
              </g>
            );
          })}
        </g>
      );
    }
    case 'lodge':
      return (
        <g transform={`scale(${s})`}>
          <Shadow w={80} />
          <House x={-8} w={68} h={40} d={24} roofH={26} roof={roof} wall={stone ? '#b7ad9c' : '#c4ab84'} windows={2} />
          {/* bell tower */}
          <rect x={30} y={-74} width={18} height={74} fill={stone ? '#a9a193' : '#b99b72'} stroke="#6b4e2e" strokeWidth={1} />
          <rect x={35} y={-62} width={8} height={10} fill="#4a3322" />
          <polygon points="27,-74 39,-100 51,-74" fill={roof} stroke={shade(roof, 0.55)} strokeWidth={1.5} />
          {t >= 3 && <circle cx={39} cy={-57} r={2.5} fill="#e9c46a" />}
        </g>
      );
    case 'watchtower': {
      const h = 52 + Math.min(level, 20) * 3.4;
      const stoneBase = level >= 10;
      return (
        <g>
          <Shadow w={24} />
          {stoneBase ? (
            <polygon points={`-16,0 16,0 12,${-h * 0.45} -12,${-h * 0.45}`} fill="#a39b8c" stroke="#6b6458" />
          ) : null}
          <g stroke="#5a3d22" strokeWidth={3}>
            <line x1={-12} y1={0} x2={-8} y2={-h} />
            <line x1={12} y1={0} x2={8} y2={-h} />
          </g>
          <g stroke="#7a5a36" strokeWidth={1.5}>
            {[0.25, 0.5, 0.75].map((f) => (
              <g key={f}>
                <line x1={-12 + 4 * f} y1={-h * f + h * 0.2} x2={12 - 4 * f} y2={-h * f} />
                <line x1={12 - 4 * f} y1={-h * f + h * 0.2} x2={-12 + 4 * f} y2={-h * f} />
              </g>
            ))}
          </g>
          <rect x={-15} y={-h - 10} width={30} height={10} fill="#8a6a42" stroke="#5a3d22" />
          <polygon points={`-18,${-h - 10} 0,${-h - 30} 18,${-h - 10}`} fill={roof} stroke={shade(roof, 0.55)} strokeWidth={1.5} />
          {level >= 5 && <Flag x={0} y={-h - 30} color="#e0893a" h={16} />}
        </g>
      );
    }
  }
}

// ---------------------------------------------------------------- fields

function Forest({ level }: { level: number }) {
  const r = rand(11);
  const n = 5 + Math.round(level * 1.9);
  const trees = Array.from({ length: n }, () => ({ x: 25 + r() * 265, y: 30 + r() * 170, k: r() }))
    .filter((p) => !(p.x > 230 && p.y > 150))
    .sort((a, b) => a.y - b.y);
  const size = 0.75 + Math.min(level, 20) * 0.02;
  return (
    <g>
      <path d="M12,14 L305,14 L296,138 L232,210 L14,220 Z" fill="#3f5a2c" opacity={0.55} />
      {trees.map((p, i) => {
        const sz = size * (0.8 + p.k * 0.45);
        return p.k > 0.4 ? (
          <g key={i} transform={`translate(${p.x},${p.y}) scale(${sz})`}>
            <rect x={-2} y={-4} width={4} height={10} fill="#5a3d22" />
            <polygon points="0,-34 -13,-8 13,-8" fill="#2f5a2a" />
            <polygon points="0,-42 -10,-20 10,-20" fill="#3b6e33" />
          </g>
        ) : (
          <g key={i} transform={`translate(${p.x},${p.y}) scale(${sz})`}>
            <rect x={-2} y={-6} width={4} height={12} fill="#5a3d22" />
            <circle cx={0} cy={-16} r={13} fill="#4c7d34" />
            <circle cx={-5} cy={-20} r={7} fill="#5f9442" />
          </g>
        );
      })}
      {level >= 1 && (
        <g transform="translate(250,192)">
          <House w={30} h={18} d={12} roofH={14} roof="#6b4a2a" wall="#a3825a" />
        </g>
      )}
      {level >= 1 && (
        <g transform="translate(196,206)">
          {Array.from({ length: Math.min(6, 1 + Math.floor(level / 3)) }, (_, i) => (
            <rect key={i} x={(i % 3) * 9 - 13} y={-6 - Math.floor(i / 3) * 6} width={9} height={6} rx={3} fill="#9a6b3e" stroke="#5a3d22" />
          ))}
        </g>
      )}
    </g>
  );
}

function Mine({ level }: { level: number }) {
  const heaps = Math.min(5, Math.floor(level / 4));
  const carts = level <= 0 ? 0 : Math.min(3, Math.ceil(level / 7));
  return (
    <g>
      <path d="M700,140 L760,70 L800,95 L850,30 L905,85 L940,55 L992,110 L990,225 L765,215 Z" fill="#6f6a66" />
      <path d="M850,30 L870,52 L860,58 L878,82 L905,85 Z M760,70 L772,86 L800,95 Z" fill="#8c8782" />
      <path d="M850,30 L862,44 L842,44 Z M940,55 L950,66 L930,66 Z" fill="#e8e6e2" opacity={0.8} />
      {/* ore veins */}
      <path d="M915,120 l18,8 l-6,10 M800,150 l14,-6 l10,8" stroke="#c9b37a" strokeWidth={2} fill="none" opacity={0.7} />
      {level >= 1 && (
        <g transform="translate(830,178)">
          <path d="M-22,0 L-22,-24 Q0,-44 22,-24 L22,0 Z" fill="#1d1916" />
          <path d="M-26,0 L-26,-26 L26,-26 L26,0" fill="none" stroke="#7a5532" strokeWidth={5} />
          {level >= 8 && <circle cx={-30} cy={-30} r={3} fill="#ffcf6e" className="lamp" />}
        </g>
      )}
      {level >= 1 && (
        <g stroke="#5a4b3a" strokeWidth={2}>
          <line x1={830} y1={180} x2={745} y2={205} />
          <line x1={836} y1={186} x2={750} y2={212} />
        </g>
      )}
      {Array.from({ length: carts }, (_, i) => (
        <g key={i} transform={`translate(${808 - i * 26},${190 + i * 7})`}>
          <path d="M-10,-12 L10,-12 L7,0 L-7,0 Z" fill="#5d5f63" stroke="#2c2d30" />
          <path d="M-8,-12 Q0,-20 8,-12" fill="#3a3a3a" />
          <circle cx={-5} cy={1} r={2.5} fill="#222" />
          <circle cx={5} cy={1} r={2.5} fill="#222" />
        </g>
      ))}
      {Array.from({ length: heaps }, (_, i) => (
        <path key={i} d={`M${880 + i * 20},${212 - (i % 2) * 8} q12,-${14 + i * 2} 24,0 z`} fill="#4c4844" />
      ))}
    </g>
  );
}

function ClayPit({ level }: { level: number }) {
  const rings = Math.min(6, 1 + Math.floor(level / 4));
  const bricks = Math.min(12, level);
  const rx = 42 + Math.min(level, 20) * 2.7;
  const ry = rx * 0.55;
  return (
    <g>
      <path d="M12,440 L232,452 L296,522 L305,626 L12,626 Z" fill="#9b6a45" opacity={0.55} />
      {Array.from({ length: rings }, (_, i) => (
        <ellipse key={i} cx={130} cy={540} rx={rx - i * 12} ry={ry - i * 6.6} fill={shade('#b5754a', 1 - i * 0.08)} stroke="#6e4229" strokeWidth={1.2} />
      ))}
      <ellipse cx={130} cy={540} rx={14} ry={7} fill="#6d4f3a" opacity={0.8} />
      {level === 0 && <path d="M70,600 l10,-12 l6,8 M180,500 l8,-10 l6,7" stroke="#8a5a3a" strokeWidth={3} fill="none" />}
      {Array.from({ length: bricks }, (_, i) => (
        <g key={i} transform={`translate(${222 + (i % 4) * 16},${604 - Math.floor(i / 4) * 9})`}>
          <rect x={-7} y={-8} width={14} height={8} fill="#b24f30" stroke="#6e2d1a" strokeWidth={1} />
        </g>
      ))}
      {level >= 1 && (
        <g transform="translate(42,470)">
          <House w={30} h={16} d={12} roofH={12} roof="#7a4a2a" wall="#b48a62" />
        </g>
      )}
      {level >= 5 && (
        <g transform="translate(262,520)">
          <path d="M-18,0 Q-18,-30 0,-30 Q18,-30 18,0 Z" fill="#8f4a2c" stroke="#5a2a18" />
          <rect x={-6} y={-12} width={12} height={12} fill="#2a140c" />
          <circle cx={4} cy={-40} r={6} fill="#cfc6bc" opacity={0.45} className="smoke" />
        </g>
      )}
    </g>
  );
}

function Farm({ level }: { level: number }) {
  const plots = Math.min(8, 1 + Math.floor(level / 2.5));
  return (
    <g>
      <path d="M768,452 L988,440 L988,626 L695,626 L702,522 Z" fill="#6d7a3a" opacity={0.5} />
      {Array.from({ length: plots }, (_, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = 760 + col * 72 - row * 22;
        const y = 500 + row * 42;
        const ripe = i % 3 !== 1;
        return (
          <g key={i} transform={`translate(${x},${y})`}>
            <polygon points="0,0 62,0 52,34 -10,34" fill={ripe ? '#cfae4c' : '#7d9a3e'} stroke="#6b5a2a" strokeWidth={1} />
            {Array.from({ length: 4 }, (_, k) => (
              <line key={k} x1={2 - k * 2.5} y1={6 + k * 8} x2={60 - k * 2.5} y2={6 + k * 8} stroke={ripe ? '#a8862e' : '#5f7a2c'} strokeWidth={1.5} />
            ))}
          </g>
        );
      })}
      {/* farmhouse */}
      <g transform="translate(935,500)">
        <House w={40} h={22} d={14} roofH={16} roof="#8a4a2a" wall="#c9b08a" windows={0} />
      </g>
      {level >= 5 && (
        <g transform="translate(722,610)">
          <polygon points="-10,0 10,0 6,-40 -6,-40" fill="#d8ccb4" stroke="#6b5a44" />
          <polygon points="-9,-40 0,-52 9,-40" fill="#8a4a2a" />
          <g className="mill-sails" style={{ transformOrigin: '0px -42px' }}>
            {[0, 90, 180, 270].map((a) => (
              <rect key={a} x={-2} y={-74} width={5} height={32} fill="#efe6d2" stroke="#6b5a44" strokeWidth={0.8} transform={`rotate(${a} 0 -42)`} />
            ))}
          </g>
        </g>
      )}
    </g>
  );
}

const FIELD_ART: Record<ResourceKey, (p: { level: number }) => ReactNode> = { timber: Forest, ore: Mine, clay: ClayPit, grain: Farm };

// ---------------------------------------------------------------- wall

/** The wall around the village: a dashed plot line, a palisade, then stone with towers. Gate at the bottom. */
function WallRing({ level, half }: { level: number; half: 'back' | 'front' }) {
  const t = tier(level);
  const gap = 0.16; // radians each side of the gate
  const arc = (a0: number, a1: number) => {
    const p = (a: number) => `${CX + RX * Math.cos(a)},${CY + RY * Math.sin(a)}`;
    return `M${p(a0)} A${RX},${RY} 0 0 ${a1 > a0 ? 1 : 0} ${p(a1)}`;
  };
  // Back half: the top of the ellipse (angles π..2π); front: the bottom, minus the gate at π/2.
  const paths = half === 'back' ? [arc(Math.PI, 2 * Math.PI)] : [arc(0, Math.PI / 2 - gap), arc(Math.PI / 2 + gap, Math.PI)];
  if (t === 0) {
    return (
      <g>
        {paths.map((d) => (
          <path key={d} d={d} fill="none" stroke="rgba(240,225,190,0.35)" strokeWidth={2} strokeDasharray="6 8" />
        ))}
      </g>
    );
  }
  const stone = t >= 3;
  const width = [0, 7, 10, 13, 15][t];
  const color = stone ? '#9d978c' : '#7a5532';
  const towers = t >= 4 ? [0.15, 0.85, 1.15, 1.85].map((f) => f * Math.PI) : t >= 2 ? [] : [];
  return (
    <g>
      {paths.map((d) => (
        <g key={d}>
          <path d={d} fill="none" stroke="rgba(0,0,0,0.3)" strokeWidth={width + 4} transform="translate(3,4)" />
          <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />
          <path
            d={d}
            fill="none"
            stroke={stone ? '#c4beb2' : '#a37a4c'}
            strokeWidth={width * 0.45}
            strokeDasharray={stone ? '7 5' : '3 3'}
            transform={`translate(0,${-width * 0.45})`}
          />
        </g>
      ))}
      {towers
        .filter((a) => (half === 'back' ? Math.sin(a) < 0 : Math.sin(a) >= 0))
        .map((a) => (
          <g key={a} transform={`translate(${CX + RX * Math.cos(a)},${CY + RY * Math.sin(a)})`}>
            <rect x={-11} y={-30} width={22} height={34} fill="#a7a195" stroke="#6b6458" />
            <path d="M-13,-30 h26 v-6 h-5 v4 h-5 v-4 h-6 v4 h-5 v-4 h-5 z" fill="#b9b3a7" stroke="#6b6458" />
          </g>
        ))}
      {half === 'front' && (
        <g transform={`translate(${CX},${CY + RY})`}>
          {stone ? (
            <>
              <rect x={-36} y={-34} width={18} height={40} fill="#a7a195" stroke="#6b6458" />
              <rect x={18} y={-34} width={18} height={40} fill="#a7a195" stroke="#6b6458" />
              <rect x={-18} y={-30} width={36} height={8} fill="#8f897e" />
            </>
          ) : (
            <>
              <rect x={-30} y={-26} width={8} height={32} fill="#6b4a2a" />
              <rect x={22} y={-26} width={8} height={32} fill="#6b4a2a" />
              {t >= 2 && <rect x={-30} y={-30} width={60} height={6} fill="#7a5532" />}
            </>
          )}
        </g>
      )}
    </g>
  );
}

// ---------------------------------------------------------------- badges and interaction

interface ElementState {
  level: number;
  pending: number;
  ok: boolean;
  maxed: boolean;
  locked: string | null;
  selected: boolean;
}

function Badge({ x, y, st, label, labelAt = [0, 30] }: { x: number; y: number; st: ElementState; label: string; labelAt?: [number, number] }) {
  const cls = ['badge-g', st.ok && 'can', st.maxed && 'maxed', st.selected && 'sel', st.locked && 'locked'].filter(Boolean).join(' ');
  return (
    <g className={cls} transform={`translate(${x},${y})`}>
      <text className="scene-label" x={labelAt[0]} y={labelAt[1]} textAnchor="middle">
        {label}
      </text>
      <circle r={14} className="badge-ring" />
      <text className="badge-num" textAnchor="middle" dy={5}>
        {st.locked ? '🔒' : st.level}
      </text>
      {st.pending > st.level && (
        <g transform="translate(16,-12)">
          <rect x={0} y={-9} width={28} height={16} rx={8} className="pending-pill" />
          <text x={14} y={3} textAnchor="middle" className="pending-text">
            →{st.pending}
          </text>
        </g>
      )}
    </g>
  );
}

function Clickable(p: { label: string; title: string; selected: boolean; onSelect: () => void; children: ReactNode; className?: string }) {
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      p.onSelect();
    }
  };
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={p.label}
      aria-pressed={p.selected}
      className={`scene-el ${p.selected ? 'selected' : ''} ${p.className ?? ''}`}
      onClick={p.onSelect}
      onKeyDown={onKey}
    >
      <title>{p.title}</title>
      {p.children}
    </g>
  );
}

function elementState(game: GameState, v: Village, target: ConstructionTarget, selected: ConstructionTarget): ElementState {
  const level = currentLevel(v, target);
  const check = checkUpgrade(game, v, target);
  let locked: string | null = null;
  if (target.type === 'building' && level === 0) {
    const req = BUILDINGS[target.id].requires ?? {};
    const missing = (Object.keys(req) as BuildingId[]).filter((b) => v.buildings[b] < (req[b] ?? 0));
    if (missing.length) locked = `Needs ${missing.map((b) => `${BUILDINGS[b].name} ${req[b]}`).join(', ')}`;
  }
  return {
    level,
    pending: pendingLevel(v, target),
    ok: check.ok,
    maxed: level >= maxLevel(target),
    locked,
    selected: sameTarget(target, selected),
  };
}

const describe = (name: string, st: ElementState) =>
  `${name} · ${st.locked ? st.locked : st.level === 0 ? 'not built' : `level ${st.level}`}${st.pending > st.level ? ` (→${st.pending} under way)` : ''}${
    st.maxed ? ' · maximum level' : st.ok ? ' · upgrade available' : ''
  }`;

export function VillageScene({
  game,
  village,
  selected,
  onSelect,
}: {
  game: GameState;
  village: Village;
  selected: ConstructionTarget;
  onSelect: (t: ConstructionTarget) => void;
}) {
  const roof = CULTURES[village.owner === 'player' ? game.culture : 'norse'].roof;
  const wallT: ConstructionTarget = { type: 'building', id: 'wall' };
  const wallSt = elementState(game, village, wallT, selected);
  const plotIds = (Object.keys(PLOTS) as Exclude<BuildingId, 'wall'>[]).sort((a, b) => PLOTS[a].y - PLOTS[b].y);
  const deco = rand(village.x * 131 + village.y * 7);
  const tufts = Array.from({ length: 70 }, () => ({ x: -200 + deco() * (W + 400), y: -100 + deco() * (H + 200), s: 0.6 + deco() * 0.8 }));

  return (
    <svg className="village-scene" overflow="hidden" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label={`${village.name}: fields and buildings`}>
      <defs>
        <radialGradient id="vs-ground" cx="50%" cy="52%" r="70%">
          <stop offset="0%" stopColor="#7b8a4a" />
          <stop offset="70%" stopColor="#5d6d38" />
          <stop offset="100%" stopColor="#3f4b27" />
        </radialGradient>
        <radialGradient id="vs-yard" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#a8916a" />
          <stop offset="100%" stopColor="#8d7a52" />
        </radialGradient>
      </defs>
      <rect x={-W} y={-H} width={W * 3} height={H * 3} fill="#3f4b27" />
      <rect x={-60} y={-40} width={W + 120} height={H + 80} fill="url(#vs-ground)" rx={40} />
      {tufts.map((t, i) => (
        <path key={i} d={`M${t.x},${t.y} l${-3 * t.s},${-6 * t.s} M${t.x},${t.y} l0,${-8 * t.s} M${t.x},${t.y} l${3 * t.s},${-6 * t.s}`} stroke="#86964f" strokeWidth={1.3} opacity={0.6} />
      ))}

      {/* roads from the gate and out to the fields */}
      <g stroke="#a48a5e" strokeWidth={16} strokeLinecap="round" fill="none" opacity={0.75}>
        <path d={`M${CX},${CY + RY} L${CX},${H}`} />
        <path d="M290,240 Q220,230 200,205" />
        <path d="M710,240 Q780,230 800,205" />
        <path d="M290,430 Q220,440 200,470" />
        <path d="M710,430 Q780,440 800,470" />
      </g>

      {/* fields */}
      {(Object.keys(FIELDS) as ResourceKey[]).map((kind) => {
        const target: ConstructionTarget = { type: 'field', kind };
        const st = elementState(game, village, target, selected);
        const Art = FIELD_ART[kind];
        const f = FIELDS[kind];
        return (
          <Clickable key={kind} label={describe(FIELD_NAMES[kind], st)} title={describe(FIELD_NAMES[kind], st)} selected={st.selected} onSelect={() => onSelect(target)}>
            <polygon points={f.area} className="hit field-hit" />
            <Art level={st.level} />
            {st.pending > st.level && (
              <g transform={`translate(${f.badge[0]},${f.badge[1] + (f.badge[1] > 300 ? -40 : 60)})`}>
                <Scaffold w={36} h={30} />
              </g>
            )}
          </Clickable>
        );
      })}

      {/* the village yard and the back of the wall */}
      <ellipse cx={CX} cy={CY} rx={RX - 6} ry={RY - 6} fill="url(#vs-yard)" opacity={0.55} />
      <path d={`M${CX},${CY + RY} L${CX},${CY + 20}`} stroke="#b59c70" strokeWidth={14} opacity={0.8} />
      <Clickable label={describe('Wall', wallSt)} title={describe('Wall', wallSt)} selected={wallSt.selected} onSelect={() => onSelect(wallT)} className="wall-el">
        <path d={`M${CX - RX},${CY} A${RX},${RY} 0 0 1 ${CX + RX},${CY}`} className="hit wall-hit" />
        <WallRing level={wallSt.level} half="back" />
      </Clickable>

      {/* buildings, back to front */}
      {plotIds.map((id) => {
        const target: ConstructionTarget = { type: 'building', id };
        const st = elementState(game, village, target, selected);
        const p = PLOTS[id];
        const name = BUILDINGS[id].name;
        return (
          <Clickable
            key={id}
            label={describe(name, st)}
            title={describe(name, st)}
            selected={st.selected}
            onSelect={() => onSelect(target)}
            className={st.level === 0 ? (st.locked ? 'plot locked' : 'plot open') : ''}
          >
            <rect x={p.x - p.w / 2} y={p.y - p.h + 14} width={p.w} height={p.h} className="hit" rx={10} />
            <g transform={`translate(${p.x},${p.y})`}>
              {st.selected && <ellipse cx={0} cy={4} rx={p.w / 2} ry={16} className="sel-ring" />}
              {st.level === 0 ? (
                <g className="empty-plot">
                  <ellipse cx={0} cy={-6} rx={Math.min(46, p.w / 2 - 6)} ry={18} />
                  {!st.locked && <text textAnchor="middle" y={0} className="plus">+</text>}
                </g>
              ) : (
                <BuildingArt id={id} level={st.level} roof={roof} />
              )}
              {st.pending > st.level && <Scaffold w={Math.min(90, p.w - 20)} h={Math.min(70, p.h - 30)} />}
            </g>
          </Clickable>
        );
      })}

      {/* the front of the wall, over the buildings' feet */}
      <Clickable label={describe('Wall', wallSt)} title={describe('Wall', wallSt)} selected={wallSt.selected} onSelect={() => onSelect(wallT)} className="wall-el">
        <path d={`M${CX + RX},${CY} A${RX},${RY} 0 0 1 ${CX - RX},${CY}`} className="hit wall-hit" />
        <WallRing level={wallSt.level} half="front" />
      </Clickable>

      {/* level badges and names on top of everything, so the wall never hides them */}
      <g aria-hidden="true">
        {(Object.keys(FIELDS) as ResourceKey[]).map((kind) => {
          const target: ConstructionTarget = { type: 'field', kind };
          const f = FIELDS[kind];
          return (
            <g key={kind} className="scene-el" onClick={() => onSelect(target)}>
              <Badge x={f.badge[0]} y={f.badge[1]} st={elementState(game, village, target, selected)} label={FIELD_NAMES[kind]} />
            </g>
          );
        })}
        {plotIds.map((id) => {
          const target: ConstructionTarget = { type: 'building', id };
          const p = PLOTS[id];
          const dx = Math.min(48, p.w * 0.36);
          return (
            <g key={id} className="scene-el" onClick={() => onSelect(target)}>
              <Badge x={p.x + dx} y={p.y + 2} st={elementState(game, village, target, selected)} label={BUILDINGS[id].name} labelAt={[-dx, 24]} />
            </g>
          );
        })}
        <g className="scene-el" onClick={() => onSelect(wallT)}>
          <Badge x={CX + 70} y={CY + RY + 2} st={wallSt} label="Wall" />
        </g>
      </g>
    </svg>
  );
}
