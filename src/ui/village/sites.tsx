import { useContext, type ReactNode } from 'react';
import { At, Box, Door, Gable, MAT, Pine, Pyramid, Season, Shadow, Tree, earthIn, iso, pts, rand, tone, up, type Material, type P } from './iso';
import { GATE, GATES, ground, WALL_R } from './layout';

/*
 * The four resource sites around the village, and the wall. Each site is drawn around the point where its road
 * comes in (see layout.ts): the forest and the mine end the road in a yard, the clay pit and the farm lie along
 * it. Each grows with its level: more trees felled, deeper workings and carts, more kilns, more fields and a mill.
 */

/** How much larger than buildings the sites are drawn: they are the village's land. */
export const SITE_SCALE = 1.25;
/** Half the width of the road, as the sites see it. */
const ROAD = 13 / SITE_SCALE;

/** Trodden ground: a rectangle along the roads, with soft corners. */
const Yard = ({ a, b, w, d }: { a: number; b: number; w: number; d: number }) => {
  const { fill } = earthIn(useContext(Season));
  return (
    <polygon
      points={pts(iso(a - w / 2, b - d / 2), iso(a + w / 2, b - d / 2), iso(a + w / 2, b + d / 2), iso(a - w / 2, b + d / 2))}
      fill={fill}
      stroke={fill}
      strokeWidth={9}
      strokeLinejoin="round"
    />
  );
};

/** Things standing at places, drawn from the back to the front. */
interface Thing {
  a: number;
  b: number;
  node: ReactNode;
}
const Things = ({ list }: { list: (Thing | false)[] }) => (
  <>
    {list
      .filter((t) => t !== false)
      .sort((p, q) => p.a + p.b - (q.a + q.b))
      .map((t, i) => (
        <At key={i} a={t.a} b={t.b}>
          {t.node}
        </At>
      ))}
  </>
);

/** A small hut. Its door looks to the lower left, or to the lower right. */
const Hut = ({ roof, w = 26, d = 20, wall = MAT.timber, door = 'left' }: { roof: Material; w?: number; d?: number; wall?: Material; door?: 'left' | 'right' }) => (
  <g>
    <Shadow w={w} d={d} h={14} />
    <Box w={w} d={d} h={13} m={wall} />
    <Door w={w} d={d} t={0.45} hd={9} wd={door === 'left' ? 0.2 : 0.26} side={door} />
    <Gable w={w} d={d} h={13} rise={13} m={roof} wall={wall} along={door === 'left' ? 'a' : 'b'} tiles={false} />
  </g>
);

const LogPile = () => (
  <g stroke="#5a3d22" strokeWidth={0.7}>
    {[
      [3.5, -4],
      [10.5, -0.5],
      [0, 0],
      [7, 3.5],
      [14, 7],
    ].map(([x, y], i) => (
      <g key={i}>
        <path d={`M${x - 1.6},${y - 2.8} l13,-6.5 a3.2,3.2 0 0 1 3.2,5.6 l-13,6.5 z`} fill="#8f6236" />
        <circle cx={x} cy={y} r={3.2} fill="#c9985c" />
      </g>
    ))}
  </g>
);

const Stump = () => (
  <g stroke="#5a3d22" strokeWidth={0.6}>
    <path d="M-3,0 v-3 h6 v3 a3,1.6 0 0 1 -6,0 z" fill="#8a5f35" />
    <ellipse cx={0} cy={-3} rx={3} ry={1.6} fill="#c9985c" />
  </g>
);

/** Woodcutter: the road ends in a yard at the forest's edge, with huts, log piles and stumps around it. */
export function Woodcutter({ level, seed, roof }: { level: number; seed: number; roof: Material }): ReactNode {
  const r = rand(seed);
  const things: (Thing | false)[] = [];
  // The clearing grows as the trees around it are felled.
  const cleared = 46 + Math.min(20, level) * 1.6;
  for (let i = 0; i < 92; i++) {
    const a = -190 + r() * 230;
    const b = -130 + r() * 215;
    const s = 0.8 + r() * 0.5;
    const pine = r() < 0.45;
    const hue = Math.floor(r() * 3);
    if (Math.hypot(a + 4, b) < cleared || (a > -10 && Math.abs(b) < 52) || (a > 18 && b > -60)) continue;
    things.push({ a, b, node: pine ? <Pine s={s} /> : <Tree s={s} hue={hue} /> });
  }
  const stumps = Math.min(10, Math.floor(level / 2));
  for (let i = 0; i < stumps; i++) {
    const at = Math.PI * (0.78 + 0.062 * i);
    things.push({ a: -4 + (cleared - 7) * Math.cos(at), b: (cleared - 7) * Math.sin(at), node: <Stump /> });
  }
  things.push(
    level >= 1 && { a: -2, b: -ROAD - 17, node: <Hut roof={MAT.thatch} /> },
    level >= 12 && { a: -33, b: -ROAD - 13, node: <Hut roof={roof} w={22} d={18} /> },
    level >= 3 && { a: -8, b: ROAD + 14, node: <LogPile /> },
    level >= 8 && { a: 16, b: ROAD + 14, node: <LogPile /> },
    level >= 16 && { a: -32, b: ROAD + 14, node: <LogPile /> },
  );
  return (
    <g>
      {level >= 1 && <Yard a={-10} b={0} w={50} d={level >= 3 ? 44 : 26} />}
      <Things list={things} />
    </g>
  );
}

/** A mountain: a pyramid of facets with a lit and a shaded side, standing on the origin. */
const Rock = ({ s = 1, snow = true }: { s?: number; snow?: boolean }) => {
  const winter = useContext(Season) === 'winter';
  return (
    <g transform={`scale(${s})`} strokeLinejoin="round">
      <path d="M-30,0 L-22,-26 L-6,-38 L10,-30 L28,-8 L26,2 L4,7 L-14,5 Z" fill="#8f8677" />
      <path d="M-6,-38 L10,-30 L28,-8 L26,2 L4,7 L2,-10 Z" fill="#6f675b" />
      <path d="M-30,0 L-22,-26 L-6,-38 L-9,-14 L-14,5 Z" fill="#aaa192" />
      {snow && <path d="M-11.5,-34 L-6,-38 L0.5,-34.8 L-1.5,-29.5 L-5,-31.5 L-8,-29 Z" fill="#e9e6df" />}
      {winter && (
        <g opacity={0.9}>
          <path d="M-22,-26 L-6,-38 L-9,-20 L-14,-15 L-17,-19 L-25,-11 L-27,-13 Z" fill="#f3f7fa" />
          <path d="M-6,-38 L10,-30 L20,-17 L13,-18 L10,-13 L5,-20 L1,-15 L-9,-20 Z" fill="#d6e0e9" />
        </g>
      )}
    </g>
  );
};

/** A mine cart, running along the rails out of the shaft. */
const Cart = () => (
  <g transform="scale(-1,1)">
    <path d="M-7,-3 L5,3 L5,-3 L-7,-9 Z" fill="#5a3d22" stroke="#3a2614" strokeWidth={0.6} />
    <path d="M5,3 L9,1 L9,-5 L5,-3 Z" fill="#7a5532" />
    <path d="M-6,-8 Q0,-13 7,-5" fill="#4d4a48" />
    <circle cx={-4} cy={-1} r={1.8} fill="#2a1b0e" />
    <circle cx={4} cy={3} r={1.8} fill="#2a1b0e" />
  </g>
);

/** A mine entrance: a timber portal in the rock, dark inside, looking down the road. */
const Shaft = () => (
  <g>
    <path d="M-17,-7 L-15,-23 L-3,-27 L12,-20 L18,8 L11,5.5 L-11,-5.5 Z" fill="#7b7366" />
    <path d="M-9,-4.5 L-9,-18 L9,-9 L9,4.5 Z" fill="#17110b" />
    <path d="M-10,-5 L-10,-19 M10,5 L10,-9" stroke="#8a5f35" strokeWidth={2.8} strokeLinecap="round" />
    <path d="M-13,-20.5 L13,-7.5" stroke="#6b4626" strokeWidth={3.4} strokeLinecap="round" />
    <path d="M-13,-21.5 L13,-8.5" stroke="#a87545" strokeWidth={1.2} strokeLinecap="round" />
    <circle cx={-13} cy={-11} r={1.7} fill="#f2b84b" />
  </g>
);

/** Rails with sleepers, from a shaft towards the village. */
const Rails = ({ a, b0, b1 }: { a: number; b0: number; b1: number }) => {
  const sleepers = Array.from({ length: Math.floor((b1 - b0) / 7) }, (_, i) => b0 + 3 + i * 7);
  const line = (p: P, q: P) => `M${p[0].toFixed(1)},${p[1].toFixed(1)} L${q[0].toFixed(1)},${q[1].toFixed(1)}`;
  return (
    <g fill="none">
      <path d={sleepers.map((b) => line(iso(a - 5.5, b), iso(a + 5.5, b))).join(' ')} stroke="#6b4a2a" strokeWidth={1.8} />
      <path d={[-3.2, 3.2].map((x) => line(iso(a + x, b0), iso(a + x, b1))).join(' ')} stroke="#55504c" strokeWidth={1.3} />
    </g>
  );
};

const Ore = () => (
  <g fill="#4d4a48">
    <ellipse cx={0} cy={0} rx={9} ry={4.5} />
    <ellipse cx={-1} cy={-3} rx={6} ry={3.6} fill="#5f5b57" />
    <circle cx={-3} cy={-5} r={1.4} fill="#a8593a" />
    <circle cx={3} cy={-2} r={1.4} fill="#a8593a" />
  </g>
);

const Headframe = () => (
  <g fill="none">
    <g stroke="#6b4a2a" strokeWidth={2.2} strokeLinecap="round">
      <path d="M-10,-3 L-3,-38 M8,6 L3,-35 M9,-4 L3,-36" />
      <path d="M-7,-18 L6,-14" strokeWidth={1.4} />
    </g>
    <circle cx={0} cy={-40} r={6} stroke="#4f3418" strokeWidth={2.2} />
    <path d="M0,-34 V1" stroke="#2f2418" strokeWidth={0.8} />
  </g>
);

/** Iron mine: the road runs straight into the shaft at the foot of the mountains; carts bring the ore out on rails. */
export function IronMine({ level }: { level: number }): ReactNode {
  return (
    <g>
      <Things
        list={[
          { a: 30, b: -118, node: <Rock s={2.6} /> },
          { a: -52, b: -72, node: <Rock s={2.5} /> },
          { a: 6, b: -42, node: <Rock s={3} /> },
          { a: 74, b: -46, node: <Rock s={2.1} /> },
          { a: -62, b: -16, node: <Rock s={1.5} snow={false} /> },
        ]}
      />
      {level >= 1 && <Yard a={level >= 6 ? 14 : 0} b={8} w={level >= 6 ? 66 : 34} d={24} />}
      {level >= 1 && <Rails a={0} b0={-10} b1={level >= 10 ? 62 : 40} />}
      {level >= 6 && <Rails a={36} b0={-10} b1={16} />}
      <Things
        list={[
          level >= 1 && { a: 0, b: -14, node: <Shaft /> },
          level >= 6 && { a: 36, b: -14, node: <Shaft /> },
          level >= 3 && { a: 0, b: 20, node: <Cart /> },
          level >= 10 && { a: 0, b: 46, node: <Cart /> },
          level >= 15 && { a: 36, b: 8, node: <Cart /> },
          level >= 5 && { a: -28, b: 12, node: <Ore /> },
          level >= 9 && { a: 22, b: 28, node: <Ore /> },
          level >= 12 && { a: 62, b: 4, node: <Headframe /> },
        ]}
      />
    </g>
  );
}

/** A brick kiln: a domed oven, its mouth towards the road. */
const Kiln = () => (
  <g>
    <Shadow w={20} d={20} h={14} />
    <path d="M-11,0 L-11,-10 Q0,-26 11,-10 L11,0 Q0,6 -11,0 Z" fill="#b5663f" stroke="#5a2e18" strokeWidth={0.8} />
    <path d="M-11,0 L-11,-10 Q-6,-17 -1,-18 Q-6,-8 -4,3 Q-8,2 -11,0 Z" fill="#cc7d52" />
    <path d="M1,3 L1,-5 Q5,-10 8,-6 L8,1 Z" fill="#2a160c" />
    <circle cx={4.6} cy={-2} r={1.6} fill="#f0a040" className="lamp" />
  </g>
);

const BrickStack = () => <Box w={12} d={8} h={6} m={{ lit: '#c86c48', shade: '#97492e', top: '#d98463' }} />;

/** Where the pit lies beside the road, and how large it is on the ground. */
const PIT = { a: 82, b: 12, r: 50 };

/** Clay pit: diggings beside the road that go down in steps, with a ramp for the carts. Kilns and bricks across the road. */
export function ClayPit({ level }: { level: number }): ReactNode {
  const rings = Math.min(4, 1 + Math.floor(level / 4));
  const [cx, cy] = iso(PIT.a, PIT.b);
  const rx = PIT.r * Math.SQRT2;
  const step = (i: number) => 1 - i * 0.2;
  const deep = step(rings) + 0.06;
  const depth = rings * 4;
  // The ramp: from the road, over the rim, down to the bottom.
  const foot = PIT.a - PIT.r * deep * 0.8;
  const ramp = [
    iso(0, PIT.b - 9),
    iso(PIT.a - PIT.r + 4, PIT.b - 8),
    up(iso(foot, PIT.b - 5), -depth),
    up(iso(foot, PIT.b + 5), -depth),
    iso(PIT.a - PIT.r + 4, PIT.b + 8),
    iso(0, PIT.b + 9),
  ] as P[];
  return (
    <g>
      {level >= 5 && <Yard a={-20} b={level >= 11 ? 14 : 0} w={30} d={level >= 11 ? 66 : 38} />}
      <g strokeWidth={1}>
        {Array.from({ length: rings }, (_, i) => (
          <g key={i}>
            <ellipse cx={cx} cy={cy + i * 4} rx={rx * step(i)} ry={(rx / 2) * step(i)} fill={tone('#8f5030', 1 - i * 0.1)} stroke="#6b3820" />
            <ellipse cx={cx} cy={cy + i * 4 + 4} rx={rx * step(i) * 0.95} ry={(rx / 2) * step(i) * 0.93} fill={tone('#c27a50', 1 - i * 0.08)} />
          </g>
        ))}
      </g>
      <ellipse cx={cx + 8} cy={cy + depth + 2} rx={rx * deep * 0.5} ry={rx * deep * 0.22} fill="#6a8aa0" opacity={0.8} />
      {level >= 1 && <polygon points={pts(...ramp)} fill="#c9a06f" stroke="#8f6a42" strokeWidth={0.8} strokeLinejoin="round" />}
      <Things
        list={[
          level >= 1 && { a: 20, b: 40, node: <BrickStack /> },
          level >= 4 && { a: 20, b: 53, node: <BrickStack /> },
          level >= 14 && { a: 20, b: 66, node: <BrickStack /> },
          level >= 5 && { a: -26, b: -6, node: <Kiln /> },
          level >= 11 && { a: -26, b: 26, node: <Kiln /> },
          level >= 8 && { a: -26, b: -36, node: <Hut roof={MAT.thatch} w={18} d={22} door="right" /> },
        ]}
      />
    </g>
  );
}

/** One field with rows of crops. */
const Parcel = ({ w, d, ripe }: { w: number; d: number; ripe: boolean }) => {
  const season = useContext(Season);
  // Ripe or green in the growing seasons, stubble and ploughed earth in autumn, furrows under snow in winter.
  const [soil, row] = {
    spring: ripe ? ['#a9b65a', '#7f9440'] : ['#8fb04e', '#6d8f38'],
    summer: ripe ? ['#d9b54e', '#b48f32'] : ['#8fb04e', '#6d8f38'],
    autumn: ripe ? ['#cdb06c', '#a58747'] : ['#94704a', '#74543a'],
    winter: ripe ? ['#e2e0d6', '#b9ad93'] : ['#dfe5e6', '#a3a08e'],
  }[season];
  const rows = Array.from({ length: Math.floor(w / 6) }, (_, i) => -w / 2 + (i + 0.5) * 6);
  const line = (a: number) => {
    const [p, q] = [iso(a, -d / 2), iso(a, d / 2)];
    return `M${p[0].toFixed(1)},${p[1].toFixed(1)} L${q[0].toFixed(1)},${q[1].toFixed(1)}`;
  };
  return (
    <g>
      <polygon points={pts(iso(-w / 2, -d / 2), iso(w / 2, -d / 2), iso(w / 2, d / 2), iso(-w / 2, d / 2))} fill={soil} stroke="#6b5a2a" strokeWidth={0.8} />
      <path d={rows.map(line).join(' ')} stroke={row} strokeWidth={1.2} fill="none" />
    </g>
  );
};

const Windmill = ({ roof }: { roof: Material }) => (
  <g>
    <Shadow w={18} d={18} h={30} />
    <Box w={16} d={16} h={30} m={MAT.plaster} />
    <Door w={16} d={16} t={0.5} hd={8} side="right" wd={0.3} />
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

/** The fields' middle lines: a first row along each side of the road, then a second one behind it. */
const NEAR = ROAD + 19;
const FAR = NEAR + 35;
/** Fields in the order they are ploughed. */
const PARCELS: P[] = [
  [4, -NEAR],
  [4, NEAR],
  [50, -NEAR],
  [50, NEAR],
  [96, -NEAR],
  [96, NEAR],
  [50, -FAR],
  [50, FAR],
  [4, FAR],
  [96, -FAR],
  [96, FAR],
];

/** Farm: fields on both sides of the road, the farmhouse by the road, a windmill behind it from level 5. */
export function Farm({ level, roof }: { level: number; roof: Material }): ReactNode {
  const n = Math.min(PARCELS.length, 1 + Math.ceil(level / 2));
  return (
    <g>
      {PARCELS.slice(0, n)
        .sort((p, q) => p[0] + p[1] - (q[0] + q[1]))
        .map(([a, b]) => (
          <At key={`${a} ${b}`} a={a} b={b}>
            <Parcel w={42} d={31} ripe={(a + (b > 0 ? 46 : 0)) % 92 === 4} />
          </At>
        ))}
      {level >= 1 && <Yard a={-36} b={0} w={26} d={24} />}
      {level >= 5 && <Yard a={-20.5} b={-40} w={2} d={48} />}
      {level >= 5 && <Yard a={-34} b={-64} w={18} d={14} />}
      <Things
        list={[
          level >= 1 && { a: -38, b: -ROAD - 14, node: <Hut roof={roof} w={28} d={22} wall={MAT.plaster} /> },
          level >= 5 && { a: -36, b: -68, node: <Windmill roof={roof} /> },
        ]}
      />
    </g>
  );
}

// ---------------------------------------------------------------- the wall

const TAU = Math.PI * 2;
/** Thickness of the stone wall. */
const THICK = 7;
/** Half the side of a gate tower. */
const POST = 8;

/** A place on the wall's circle, by its angle on the plan. */
const ring = (angle: number, r = WALL_R): P => ground(r * Math.cos(angle), r * Math.sin(angle));
/** How bright the side of the wall is that we see: light comes from the left. */
const shine = (angle: number, front: boolean) => 0.9 + (0.15 * (Math.sin(angle) - Math.cos(angle)) * (front ? 1 : -1)) / Math.SQRT2;
const inGate = (angle: number, room: number) => {
  const a = WALL_R * Math.cos(angle);
  const b = WALL_R * Math.sin(angle);
  return GATES.some((g) => (g.along === 'a' ? Math.sign(a) === Math.sign(g.a) && Math.abs(b - g.b) < room : Math.sign(b) === Math.sign(g.b) && Math.abs(a - g.a) < room));
};

/**
 * The wall around the village, as stakes (levels 1–9) or stone with towers (10+), with a gate on each of the four
 * roads. `half` draws the back (behind the buildings) or the front (in front of them).
 */
export function WallRing({ level, half, roof }: { level: number; half: 'back' | 'front'; roof: Material }): ReactNode {
  if (level <= 0) return null;
  const front = half === 'front';
  const stone = level >= 10;
  const h = stone ? 15 + Math.min(8, level - 10) : 10 + Math.min(5, level / 2);
  // The half towards us runs from the right (-45°) over the bottom to the left (135°).
  const from = front ? -Math.PI / 4 : (Math.PI * 3) / 4;
  const room = GATE + (stone ? POST : 5);
  const f1 = (p: P) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;
  const parts: ReactNode[] = [];
  if (stone) {
    const steps = 60;
    const tops: string[] = [];
    for (let i = 0; i < steps; i++) {
      const [t0, t1] = [from + (i * TAU) / 2 / steps, from + ((i + 1) * TAU) / 2 / steps];
      if (inGate((t0 + t1) / 2, room)) continue;
      // From outside we see the outer face, from inside (the back half) the inner one.
      const face = front ? WALL_R : WALL_R - THICK;
      const [p, q] = [ring(t0, face), ring(t1, face)];
      const fill = tone(MAT.stone.lit, shine((t0 + t1) / 2, front));
      parts.push(<polygon key={i} points={pts(p, q, up(q, h), up(p, h))} fill={fill} stroke="rgba(60,50,40,0.35)" strokeWidth={0.6} />);
      tops.push(`M${f1(up(ring(t0), h))} L${f1(up(ring(t1), h))} L${f1(up(ring(t1, WALL_R - THICK), h))} L${f1(up(ring(t0, WALL_R - THICK), h))} Z`);
      if (i % 2 === 0) {
        const m = t0 + (t1 - t0) * 0.62;
        const [c, e] = [up(ring(t0), h), up(ring(m), h)];
        parts.push(
          <polygon
            key={`c${i}`}
            points={pts(c, e, up(e, 5), up(c, 5))}
            fill={tone(MAT.stone.lit, shine(t0, front) * (front ? 1 : 0.9))}
            stroke="rgba(60,50,40,0.5)"
            strokeWidth={0.6}
          />,
        );
      }
    }
    const walk = <path key="walk" d={tops.join(' ')} fill="#c9bfa8" stroke="rgba(60,50,40,0.35)" strokeWidth={0.5} />;
    if (front) parts.push(walk);
    else parts.unshift(walk);
  } else {
    // Stakes, gathered by how much light they catch.
    const steps = 118;
    const shades = new Map<number, { body: string[]; tip: string[] }>();
    for (let i = 0; i < steps; i++) {
      const t = from + ((i + 0.5) * TAU) / 2 / steps;
      if (inGate(t, room)) continue;
      const [x, y] = ring(t);
      const key = Math.round(shine(t, front) * 10) / 10;
      const s = shades.get(key) ?? { body: [], tip: [] };
      s.body.push(`M${x.toFixed(1)},${y.toFixed(1)} v${-h}`);
      s.tip.push(`M${(x - 2.6).toFixed(1)},${(y - h).toFixed(1)} l2.6,-5 l2.6,5 z`);
      shades.set(key, s);
    }
    for (const [key, s] of shades) {
      parts.push(<path key={key} d={s.body.join(' ')} stroke={tone('#8a6038', key)} strokeWidth={5.2} fill="none" />);
      parts.push(<path key={`t${key}`} d={s.tip.join(' ')} fill={tone('#b08350', key)} />);
    }
    // The beam that holds them together, left open at the gates.
    const beam: string[] = [];
    for (let i = 0; i < steps; i++) {
      const [t0, t1] = [from + (i * TAU) / 2 / steps, from + ((i + 1) * TAU) / 2 / steps];
      if (!inGate(t0, room) && !inGate(t1, room)) beam.push(`M${f1(up(ring(t0), h * 0.62))} L${f1(up(ring(t1), h * 0.62))}`);
    }
    parts.push(<path key="beam" d={beam.join(' ')} stroke="#5f3f20" strokeWidth={1.6} opacity={0.75} fill="none" />);
  }
  const standing: { a: number; b: number; node: ReactNode }[] = [];
  const side = stone ? POST * 2 : 10;
  const post = stone ? (
    <>
      <Box w={side} d={side} h={h + 14} m={MAT.stone} />
      <Pyramid w={side} d={side} h={h + 14} rise={12} m={roof} />
    </>
  ) : (
    <>
      <Box w={side} d={side} h={h + 10} m={MAT.timber} />
      <Pyramid w={side} d={side} h={h + 10} rise={8} m={MAT.thatch} />
    </>
  );
  for (const g of GATES) {
    if (g.a + g.b > 0 !== front) continue;
    const off = GATE + side / 2;
    const across = g.along === 'a';
    // The passage between the towers: a beam, or a stone arch, over the road.
    const span = GATE * 2 + 1;
    const arch = (
      <At z={stone ? h + 1 : h + 3}>
        <Box w={across ? THICK : span} d={across ? span : THICK} h={stone ? 7 : 4} m={stone ? MAT.stone : MAT.timber} />
      </At>
    );
    const at = (k: number) => (across ? { a: g.a, b: g.b + k } : { a: g.a + k, b: g.b });
    standing.push({ ...at(-off), node: post }, { ...at(0), node: arch }, { ...at(off), node: post });
  }
  if (stone) {
    // Watch over the stretches between the gates. The two at the sides belong to the front half.
    const corners = front ? [-0.25, 0.25, 0.75] : [1.25];
    for (const k of corners) standing.push({ a: WALL_R * Math.cos(k * Math.PI), b: WALL_R * Math.sin(k * Math.PI), node: post });
  }
  return (
    <g>
      {parts}
      {standing
        .sort((p, q) => p.a + p.b - (q.a + q.b))
        .map((s, i) => (
          <g
            key={i}
            transform={`translate(${ground(s.a, s.b)
              .map((x) => x.toFixed(1))
              .join(',')})`}
          >
            {s.node}
          </g>
        ))}
    </g>
  );
}
