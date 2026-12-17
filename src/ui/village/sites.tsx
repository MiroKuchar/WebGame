import type { ReactNode } from 'react';
import { At, Box, Door, Gable, MAT, Pine, Pyramid, Shadow, Tree, rand, tone, type Material } from './iso';

/*
 * The four resource sites around the village, and the wall. Each grows with its level:
 * more trees and log piles, deeper workings and carts, more kilns, more fields and a mill.
 */

/** A small timber hut. */
const Hut = ({ roof, w = 26, d = 20 }: { roof: Material; w?: number; d?: number }) => (
  <g>
    <Shadow w={w} d={d} h={14} />
    <Box w={w} d={d} h={13} m={MAT.timber} />
    <Door w={w} d={d} t={0.45} hd={9} />
    <Gable w={w} d={d} h={13} rise={13} m={roof} wall={MAT.timber} tiles={false} />
  </g>
);

const LogPile = () => (
  <g fill="#9a6b3c" stroke="#5a3d22" strokeWidth={0.7}>
    {[
      [0, 0],
      [7, 3.5],
      [14, 7],
      [3.5, -4],
      [10.5, -0.5],
    ].map(([x, y], i) => (
      <g key={i}>
        <ellipse cx={x} cy={y} rx={3.2} ry={3.2} fill="#c9985c" />
      </g>
    ))}
  </g>
);

/** Woodcutter: the forest edge. Trees thin out near the camp as it grows; log piles and huts appear. */
export function Woodcutter({ level, seed, roof }: { level: number; seed: number; roof: Material }): ReactNode {
  const r = rand(seed);
  const trees: {
    a: number;
    b: number;
    s: number;
    pine: boolean;
    hue: number;
  }[] = [];
  for (let i = 0; i < 46; i++)
    trees.push({
      a: -140 + r() * 170,
      b: -110 + r() * 120,
      s: 0.8 + r() * 0.5,
      pine: r() < 0.45,
      hue: Math.floor(r() * 3),
    });
  trees.sort((p, q) => p.a + p.b - (q.a + q.b));
  const stumps = Math.min(10, Math.floor(level / 2));
  return (
    <g>
      {trees.map((t, i) => (
        <At key={i} a={t.a} b={t.b}>
          {t.pine ? <Pine s={t.s} /> : <Tree s={t.s} hue={t.hue} />}
        </At>
      ))}
      {Array.from({ length: stumps }, (_, i) => (
        <At key={`s${i}`} a={20 + (i % 4) * 9} b={14 + Math.floor(i / 4) * 9}>
          <ellipse cx={0} cy={0} rx={3} ry={1.6} fill="#c9985c" stroke="#5a3d22" strokeWidth={0.6} />
        </At>
      ))}
      {level >= 1 && (
        <At a={50} b={34}>
          <Hut roof={MAT.thatch} />
        </At>
      )}
      {level >= 3 && (
        <At a={72} b={48}>
          <LogPile />
        </At>
      )}
      {level >= 8 && (
        <At a={30} b={58}>
          <LogPile />
        </At>
      )}
      {level >= 12 && (
        <At a={78} b={14}>
          <Hut roof={roof} w={22} d={18} />
        </At>
      )}
    </g>
  );
}

/** A rocky outcrop: shaded faceted stone. */
const Rock = ({ s = 1 }: { s?: number }) => (
  <g transform={`scale(${s})`}>
    <path d="M-30,0 L-22,-26 L-6,-38 L10,-30 L28,-8 L24,4 Z" fill="#8f8677" />
    <path d="M-6,-38 L10,-30 L28,-8 L24,4 L4,-6 Z" fill="#6f675b" />
    <path d="M-30,0 L-22,-26 L-6,-38 L-8,-14 Z" fill="#aaa192" />
    <path d="M-6,-38 L1,-34 L-2,-30 Z" fill="#e9e6df" />
  </g>
);

const Cart = () => (
  <g>
    <path d="M-7,-3 L5,3 L5,-3 L-7,-9 Z" fill="#7a5532" stroke="#3a2614" strokeWidth={0.6} />
    <path d="M5,3 L9,1 L9,-5 L5,-3 Z" fill="#5a3d22" />
    <path d="M-6,-8 Q0,-13 7,-5" fill="#4d4a48" />
    <circle cx={-4} cy={-1} r={1.8} fill="#2a1b0e" />
    <circle cx={4} cy={3} r={1.8} fill="#2a1b0e" />
  </g>
);

/** A mine entrance: a timber portal with a lintel, dark inside, a spoil heap at its foot. */
const Shaft = () => (
  <g>
    <path d="M-16,2 Q-4,-6 14,4 Q2,10 -16,2 Z" fill="#7b7366" />
    <path d="M-11,0 L-11,-17 L9,-13 L9,4 Z" fill="#6f675b" />
    <path d="M-8,0 L-8,-14 L6,-11 L6,3 Z" fill="#17110b" />
    <path d="M-9,1 L-9,-15 M7,4 L7,-12" stroke="#8a5f35" strokeWidth={2.6} strokeLinecap="round" />
    <path d="M-12,-15.5 L10,-11.5" stroke="#6b4626" strokeWidth={3} strokeLinecap="round" />
    <path d="M-12,-16.5 L10,-12.5" stroke="#a87545" strokeWidth={1.1} strokeLinecap="round" />
    <circle cx={-12} cy={-6} r={1.6} fill="#f2b84b" />
  </g>
);

/** Iron mine: a rock massif with shafts at its foot, rails and carts. */
export function IronMine({ level }: { level: number }): ReactNode {
  return (
    <g>
      <At a={40} b={-90}>
        <Rock s={1.9} />
      </At>
      <At a={-70} b={-20}>
        <Rock s={2.1} />
      </At>
      <At a={-20} b={-60}>
        <Rock s={2.8} />
      </At>
      <At a={-40} b={30}>
        <Rock s={1.2} />
      </At>
      {level >= 1 && (
        <At a={-16} b={-14}>
          <Shaft />
        </At>
      )}
      {level >= 6 && (
        <At a={30} b={-44}>
          <Shaft />
        </At>
      )}
      {level >= 1 && (
        <g stroke="#5a4a3a" strokeWidth={1.1}>
          <At a={-14} b={-10}>
            <line x1={0} y1={0} x2={44} y2={22} />
            <line x1={6} y1={-3} x2={50} y2={19} />
          </At>
        </g>
      )}
      {level >= 3 && (
        <At a={14} b={0}>
          <Cart />
        </At>
      )}
      {level >= 10 && (
        <At a={40} b={-24}>
          <Cart />
        </At>
      )}
      {level >= 12 && (
        <At a={50} b={-40}>
          <g stroke="#6b4a2a" strokeWidth={2}>
            <line x1={-8} y1={0} x2={-4} y2={-36} />
            <line x1={8} y1={0} x2={4} y2={-36} />
            <line x1={-6} y1={-18} x2={6} y2={-18} />
          </g>
          <circle cx={0} cy={-36} r={5} fill="none" stroke="#4f3418" strokeWidth={2} />
        </At>
      )}
      {level >= 5 && (
        <At a={34} b={14}>
          <g fill="#4d4a48">
            <ellipse cx={0} cy={0} rx={8} ry={4} />
            <ellipse cx={-2} cy={-3} rx={5} ry={3} fill="#5f5b57" />
          </g>
        </At>
      )}
    </g>
  );
}

/** A brick kiln: a domed oven. */
const Kiln = () => (
  <g>
    <Shadow w={20} d={20} h={14} />
    <path d="M-11,0 L-11,-10 Q0,-26 11,-10 L11,0 Q0,6 -11,0 Z" fill="#b5663f" stroke="#5a2e18" strokeWidth={0.8} />
    <path d="M2,-2 Q0,-12 9,-10 L11,0 Q6,4 2,3 Z" fill="#8a4a2c" />
    <path d="M-4,1 L-4,-6 Q0,-10 4,-6 L4,2 Z" fill="#2a160c" />
    <circle cx={0} cy={-4} r={1.6} fill="#f0a040" className="lamp" />
  </g>
);

const BrickStack = () => (
  <g>
    <Box w={12} d={8} h={6} m={{ lit: '#c86c48', shade: '#97492e', top: '#d98463' }} />
  </g>
);

/** Clay pit: terraced diggings that deepen with level, brick stacks and kilns. */
export function ClayPit({ level }: { level: number }): ReactNode {
  const rings = Math.min(4, 1 + Math.floor(level / 4));
  return (
    <g>
      <At a={-10} b={-4}>
        {Array.from({ length: rings }, (_, i) => {
          const k = 1 - i * 0.2;
          return <ellipse key={i} cx={0} cy={i * 3} rx={70 * k} ry={35 * k} fill={tone('#b87048', 1 - i * 0.1)} stroke="#7a4228" strokeWidth={1} />;
        })}
        <ellipse cx={0} cy={rings * 3 + 2} rx={70 * (1 - rings * 0.2) * 0.8} ry={35 * (1 - rings * 0.2) * 0.8} fill="#6a8aa0" opacity={0.75} />
      </At>
      {level >= 1 && (
        <At a={60} b={10}>
          <BrickStack />
        </At>
      )}
      {level >= 4 && (
        <At a={68} b={24}>
          <BrickStack />
        </At>
      )}
      {level >= 5 && (
        <At a={50} b={44}>
          <Kiln />
        </At>
      )}
      {level >= 11 && (
        <At a={20} b={60}>
          <Kiln />
        </At>
      )}
      {level >= 8 && (
        <At a={78} b={46}>
          <Hut roof={MAT.thatch} w={20} d={16} />
        </At>
      )}
    </g>
  );
}

/** One field parcel with crop rows. */
const Parcel = ({ w, d, ripe }: { w: number; d: number; ripe: boolean }) => {
  const fill = ripe ? '#d9b54e' : '#8fb04e';
  const row = ripe ? '#b48f32' : '#6d8f38';
  const lines = Array.from({ length: Math.floor(w / 6) }, (_, i) => -w / 2 + (i + 0.5) * 6);
  return (
    <g>
      <polygon
        points={`${(-w / 2 - d / 2).toFixed(1)},${(-w / 4 + d / 4).toFixed(1)} ${(w / 2 - d / 2).toFixed(1)},${(w / 4 + d / 4).toFixed(1)} ${(w / 2 + d / 2).toFixed(1)},${(w / 4 - d / 4).toFixed(1)} ${(-w / 2 + d / 2).toFixed(1)},${(-w / 4 - d / 4).toFixed(1)}`}
        fill={fill}
        stroke="#6b5a2a"
        strokeWidth={0.8}
      />
      {lines.map((a) => (
        <line key={a} x1={a - d / 2} y1={a / 2 + d / 4} x2={a + d / 2} y2={a / 2 - d / 4} stroke={row} strokeWidth={1.2} />
      ))}
    </g>
  );
};

const Windmill = ({ roof }: { roof: Material }) => (
  <g>
    <Shadow w={18} d={18} h={30} />
    <Box w={16} d={16} h={30} m={MAT.plaster} />
    <Door w={16} d={16} t={0.5} hd={8} />
    <Pyramid w={16} d={16} h={30} rise={12} m={roof} />
    <g transform="translate(-3,-34)">
      <g className="mill-sails">
        {[0, 90, 180, 270].map((deg) => (
          <g key={deg} transform={`rotate(${deg})`}>
            <rect x={-1} y={-24} width={2} height={24} fill="#5a3d22" />
            <rect x={1} y={-22} width={5} height={16} fill="#efe4c8" stroke="#8a6a3a" strokeWidth={0.5} />
          </g>
        ))}
      </g>
      <circle r={2} fill="#4f3418" />
    </g>
  </g>
);

/** Farm: more parcels with level, a farmhouse, a windmill from level 5. */
export function Farm({ level, roof }: { level: number; roof: Material }): ReactNode {
  const n = Math.min(9, 1 + Math.ceil(level / 2));
  const grid: [number, number][] = [
    [0, 0],
    [46, 0],
    [0, 36],
    [46, 36],
    [92, 0],
    [-46, 0],
    [0, -36],
    [92, 36],
    [46, -36],
  ];
  return (
    <g>
      {grid
        .slice(0, n)
        .sort((p, q) => p[0] + p[1] - (q[0] + q[1]))
        .map(([a, b], i) => (
          <At key={i} a={a - 20} b={b - 10}>
            <Parcel w={40} d={30} ripe={(a + b) % 92 === 0} />
          </At>
        ))}
      {level >= 1 && (
        <At a={-50} b={40}>
          <Hut roof={roof} w={28} d={22} />
        </At>
      )}
      {level >= 5 && (
        <At a={-58} b={-22}>
          <Windmill roof={roof} />
        </At>
      )}
    </g>
  );
}

// ---------------------------------------------------------------- the wall

/** A point on the wall's ring (an iso circle: an ellipse twice as wide as high). */
const ringAt = (cx: number, cy: number, rx: number, ry: number, ang: number): [number, number] => [cx + rx * Math.cos(ang), cy + ry * Math.sin(ang)];

/**
 * The wall around the village, as stakes (levels 1–9) or stone with towers (10+), with a gate at the front.
 * `half` draws the back (behind the buildings) or the front (in front of them).
 */
export function WallRing({
  level,
  half,
  cx,
  cy,
  rx,
  ry,
  roof,
}: {
  level: number;
  half: 'back' | 'front';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  roof: Material;
}): ReactNode {
  if (level <= 0) return null;
  const stone = level >= 10;
  const h = stone ? 14 + Math.min(10, level - 10) : 9 + Math.min(6, level / 2);
  const steps = stone ? 96 : 150;
  const gate = Math.PI / 2;
  const gap = 0.16;
  const from = half === 'back' ? Math.PI : 0;
  const parts: ReactNode[] = [];
  for (let i = 0; i < steps / 2; i++) {
    const a0 = from + (i * Math.PI * 2) / steps;
    const a1 = a0 + (Math.PI * 2) / steps;
    if (Math.abs(a0 - gate) < gap || Math.abs(a1 - gate) < gap) continue;
    const p = ringAt(cx, cy, rx, ry, a0);
    const q = ringAt(cx, cy, rx, ry, a1);
    // Faces turned towards the lower left catch the light.
    const lit = Math.cos(a0 + Math.PI / 4) < 0 ? 0.9 : 1.08;
    if (stone) {
      const fill = tone(MAT.stone.lit, half === 'front' ? (Math.cos(a0) < 0 ? 1 : 0.82) : 0.92);
      parts.push(
        <polygon
          key={i}
          points={`${p[0]},${p[1]} ${q[0]},${q[1]} ${q[0]},${q[1] - h} ${p[0]},${p[1] - h}`}
          fill={fill}
          stroke="rgba(60,50,40,0.5)"
          strokeWidth={0.6}
        />,
      );
      if (i % 2 === 0)
        parts.push(
          <rect
            key={`c${i}`}
            x={Math.min(p[0], q[0])}
            y={Math.min(p[1], q[1]) - h - 4}
            width={Math.abs(q[0] - p[0]) * 0.6 + 1}
            height={4}
            fill={fill}
            stroke="rgba(60,50,40,0.5)"
            strokeWidth={0.5}
          />,
        );
    } else {
      parts.push(<line key={i} x1={p[0]} y1={p[1]} x2={p[0]} y2={p[1] - h} stroke={tone('#8a6038', lit)} strokeWidth={4.2} strokeLinecap="butt" />);
      parts.push(<path key={`t${i}`} d={`M${p[0] - 2.1},${p[1] - h} L${p[0]},${p[1] - h - 4} L${p[0] + 2.1},${p[1] - h} Z`} fill={tone('#a77a4a', lit)} />);
    }
  }
  const towers: ReactNode[] = [];
  if (stone) {
    const angles =
      half === 'back' ? [Math.PI * 1.15, Math.PI * 1.5, Math.PI * 1.85] : [Math.PI * 0.15, Math.PI * 0.85, Math.PI / 2 - gap - 0.05, Math.PI / 2 + gap + 0.05];
    angles.forEach((ang, k) => {
      const [x, y] = ringAt(cx, cy, rx, ry, ang);
      towers.push(
        <g key={k} transform={`translate(${x},${y})`}>
          <Box w={16} d={16} h={h + 14} m={MAT.stone} />
          <Pyramid w={16} d={16} h={h + 14} rise={12} m={roof} />
        </g>,
      );
    });
  } else if (half === 'front') {
    [Math.PI / 2 - gap - 0.03, Math.PI / 2 + gap + 0.03].forEach((ang, k) => {
      const [x, y] = ringAt(cx, cy, rx, ry, ang);
      towers.push(
        <g key={k} transform={`translate(${x},${y})`}>
          <Box w={9} d={9} h={h + 10} m={MAT.timber} />
          <Pyramid w={9} d={9} h={h + 10} rise={8} m={MAT.thatch} />
        </g>,
      );
    });
  }
  return (
    <g>
      {parts}
      {towers}
    </g>
  );
}
