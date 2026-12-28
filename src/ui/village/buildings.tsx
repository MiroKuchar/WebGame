import { useContext, type ReactNode } from 'react';
import type { BuildingId } from '../../data/buildings';
import { FaceQuad, At, Banner, Battlements, Box, Door, Framing, Gable, MAT, Pyramid, Season, Shadow, Smoke, Windows, footprint, iso, pts, tone, type Material } from './iso';

/*
 * Every building in four looks: levels 1–4, 5–9, 10–14 and 15+. Each grows and gains material:
 * timber and thatch, then timber framing and tiles, then stone, then a fortified stone version.
 * Drawn around the building's ground centre, back parts first.
 */

export type Tier = 1 | 2 | 3 | 4;
export const tierOf = (level: number): Tier => (level < 5 ? 1 : level < 10 ? 2 : level < 15 ? 3 : 4);

export interface Art {
  node: ReactNode;
  /** Footprint (iso units) and height, for the selection ring, the click area and the level shield. */
  w: number;
  d: number;
  h: number;
}

interface Ctx {
  t: Tier;
  roof: Material;
  banner: string;
}

const wallOf = (t: Tier): Material => (t === 1 ? MAT.timber : t === 2 ? MAT.plaster : MAT.stone);
const roofOf = (c: Ctx): Material => (c.t === 1 ? MAT.thatch : c.roof);

/** A house: box, framing or windows, door and a gabled roof. */
function House({
  w,
  d,
  h,
  rise,
  c,
  along = 'a',
  door = 0.35,
  windows = 2,
  chimney = false,
}: {
  w: number;
  d: number;
  h: number;
  rise: number;
  c: Ctx;
  along?: 'a' | 'b';
  door?: number | null;
  windows?: number;
  chimney?: boolean;
}) {
  const wall = wallOf(c.t);
  return (
    <g>
      <Box w={w} d={d} h={h} m={wall} />
      {c.t === 2 && <Framing w={w} d={d} h={h} side="left" posts={Math.max(2, Math.round(w / 18))} color={MAT.plaster.line} />}
      {c.t === 2 && <Framing w={w} d={d} h={h} side="right" posts={Math.max(2, Math.round(d / 18))} color={tone(MAT.plaster.line, 0.85)} />}
      {c.t >= 3 && <Windows w={w} d={d} side="left" z={h * 0.45} n={windows} />}
      {c.t >= 3 && <Windows w={w} d={d} side="right" z={h * 0.45} n={Math.max(1, windows - 1)} fill="#2b1f14" />}
      {door !== null && <Door w={w} d={d} t={door} hd={Math.min(14, h * 0.6)} />}
      {chimney && (
        <At a={w * 0.18} b={-d * 0.1} z={h + rise * 0.45}>
          <Box w={6} d={6} h={rise * 0.55} m={MAT.darkStone} />
          <At z={rise * 0.55}>
            <Smoke />
          </At>
        </At>
      )}
      <Gable w={w} d={d} h={h} rise={rise} m={roofOf(c)} wall={wall} along={along} tiles={c.t > 1} />
    </g>
  );
}

/** A square tower with a pointed roof. */
function Tower({ s, h, c, banner = true, door = false }: { s: number; h: number; c: Ctx; banner?: boolean; door?: boolean }) {
  const wall = c.t >= 3 ? MAT.stone : MAT.timber;
  return (
    <g>
      <Box w={s} d={s} h={h} m={wall} />
      <Windows w={s} d={s} side="left" z={h * 0.65} n={1} size={4} />
      {door && <Door w={s} d={s} t={0.5} wd={0.4} hd={12} />}
      {c.t >= 3 && <Battlements w={s} d={s} h={h} m={wall} n={2} />}
      <Pyramid w={s} d={s} h={h} rise={s * 0.9} m={roofOf(c)} />
      {banner && (
        <g transform={`translate(0,${-(h + s * 0.9)})`}>
          <Banner h={14} color={c.banner} />
        </g>
      )}
    </g>
  );
}

const hall = (c: Ctx): Art => {
  const { t } = c;
  if (t === 1)
    return {
      w: 64,
      d: 42,
      h: 46,
      node: <House w={64} d={42} h={20} rise={26} c={c} door={0.5} chimney />,
    };
  if (t === 2)
    return {
      w: 84,
      d: 56,
      h: 62,
      node: (
        <>
          <At a={30} b={-18}>
            <House w={34} d={30} h={20} rise={18} c={c} along="b" door={null} />
          </At>
          <House w={70} d={46} h={26} rise={30} c={c} door={0.45} chimney />
          <At a={-30} b={20}>
            <Banner h={30} color={c.banner} />
          </At>
        </>
      ),
    };
  const big = t === 4;
  return {
    w: big ? 112 : 96,
    d: big ? 76 : 64,
    h: big ? 112 : 92,
    node: (
      <>
        <At a={-34} b={-26}>
          <Tower s={big ? 26 : 22} h={big ? 78 : 62} c={c} />
        </At>
        {big && (
          <At a={36} b={-28}>
            <Tower s={24} h={70} c={c} />
          </At>
        )}
        <House w={big ? 88 : 76} d={big ? 56 : 50} h={big ? 36 : 30} rise={34} c={c} door={0.5} windows={4} chimney />
        <At a={-40} b={28}>
          <Banner h={34} color={c.banner} />
        </At>
        {big && (
          <At a={44} b={30}>
            <Banner h={34} color={c.banner} />
          </At>
        )}
      </>
    ),
  };
};

const Crates = () => (
  <>
    <At a={-6} b={-4}>
      <Box w={7} d={7} h={7} m={MAT.timber} />
    </At>
    <At a={2} b={2}>
      <Box w={7} d={7} h={7} m={MAT.timber} />
    </At>
    <At a={-2} b={-1} z={7}>
      <Box w={7} d={7} h={6} m={MAT.timber} />
    </At>
  </>
);

const warehouse = (c: Ctx): Art => {
  const { t } = c;
  const w = [0, 52, 62, 0, 0][t];
  const d = [0, 34, 38, 42, 46][t];
  const h = [0, 18, 22, 26, 30][t];
  return {
    w: t >= 3 ? 92 : w + 18,
    d: d + 8,
    h: h + 26,
    node:
      t >= 3 ? (
        <>
          <At a={-26} b={-4}>
            <House w={36} d={d - 8} h={h * 0.8} rise={16} c={c} door={0.5} windows={1} />
          </At>
          <At a={18} b={0}>
            <House w={54} d={d} h={h} rise={24} c={c} along="b" door={0.5} windows={2} />
          </At>
          <At a={-8} b={d / 2 + 1}>
            <Crates />
          </At>
        </>
      ) : (
        <>
          <At a={-8} b={-2}>
            <House w={w} d={d} h={h} rise={22} c={c} along="b" door={0.6} windows={1} />
          </At>
          <At a={w / 2} b={d / 2 - 6}>
            <Crates />
          </At>
        </>
      ),
  };
};

const Sacks = () => (
  <g>
    {[
      [-5, 0],
      [3, 1],
      [-1, -4],
    ].map(([x, y], i) => (
      <ellipse key={i} cx={x} cy={y} rx={4.5} ry={3.5} fill="#d9c39a" stroke="rgba(60,40,20,0.5)" strokeWidth={0.6} />
    ))}
  </g>
);

const granary = (c: Ctx): Art => {
  const { t } = c;
  const one = (s: number, h: number) => (
    <g>
      {t <= 2 && (
        <g stroke="#5a3d22" strokeWidth={2}>
          <line x1={-s * 0.7} y1={0} x2={-s * 0.7} y2={-6} />
          <line x1={s * 0.7} y1={0} x2={s * 0.7} y2={-6} />
          <line x1={0} y1={s * 0.45} x2={0} y2={s * 0.45 - 6} />
        </g>
      )}
      <At z={t <= 2 ? 6 : 0}>
        <Box w={s} d={s} h={h} m={wallOf(t)} />
        {t === 2 && <Framing w={s} d={s} h={h} side="left" posts={2} color={MAT.plaster.line} />}
        <Pyramid w={s} d={s} h={h} rise={s * 0.75} m={roofOf(c)} />
      </At>
    </g>
  );
  const s = [0, 26, 30, 32, 36][t];
  const h = [0, 20, 24, 34, 42][t];
  return {
    w: t >= 2 ? s * 2 + 8 : s + 12,
    d: s + 14,
    h: h + s * 0.75 + 10,
    node: (
      <>
        {t >= 2 && (
          <At a={-s * 0.55} b={-s * 0.15}>
            {one(s * 0.85, h * 0.85)}
          </At>
        )}
        <At a={t >= 2 ? s * 0.45 : 0}>{one(s, h)}</At>
        <At a={-s * 0.1} b={s * 0.62}>
          <Sacks />
        </At>
      </>
    ),
  };
};

/** A market stall with a striped awning. */
const Stall = ({ color }: { color: Material }) => (
  <g>
    <Box w={16} d={11} h={7} m={MAT.timber} />
    <g stroke="#4f3418" strokeWidth={1.2}>
      <line x1={-13} y1={1} x2={-13} y2={-16} />
      <line x1={3} y1={9} x2={3} y2={-10} />
      <line x1={13} y1={4} x2={13} y2={-14} />
    </g>
    <At z={14}>
      <Gable w={16} d={12} h={0} rise={7} m={color} wall={MAT.canvasCream} over={3} tiles={false} />
    </At>
  </g>
);

const Well = () => (
  <g>
    <ellipse cx={0} cy={0} rx={8} ry={4} fill="#8f8574" stroke="rgba(40,26,12,0.6)" strokeWidth={0.8} />
    <ellipse cx={0} cy={-1} rx={5.5} ry={2.6} fill="#2a3b46" />
    <line x1={-7} y1={0} x2={-7} y2={-14} stroke="#5a3d22" strokeWidth={1.5} />
    <line x1={7} y1={0} x2={7} y2={-14} stroke="#5a3d22" strokeWidth={1.5} />
    <path d="M-10,-13 L0,-19 L10,-13" fill="none" stroke="#7a4a2c" strokeWidth={3} />
  </g>
);

/** A paved square. */
const Paving = ({ w, d }: { w: number; d: number }) => {
  const { f, r, b, l } = footprint(w, d);
  return (
    <g stroke="#8f7f60" strokeWidth={0.7}>
      <polygon points={pts(l, f, r, b)} fill="#cdbb95" />
      {Array.from({ length: 6 }, (_, i) => {
        const a = -w / 2 + ((i + 1) * w) / 7;
        const [p, q] = [iso(a, -d / 2), iso(a, d / 2)];
        return <line key={`a${i}`} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} opacity={0.45} />;
      })}
      {Array.from({ length: 4 }, (_, i) => {
        const v = -d / 2 + ((i + 1) * d) / 5;
        const [p, q] = [iso(-w / 2, v), iso(w / 2, v)];
        return <line key={`b${i}`} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} opacity={0.45} />;
      })}
    </g>
  );
};

const market = (c: Ctx): Art => {
  const { t } = c;
  const spots: [number, number][] = [
    [-18, -8],
    [14, -14],
    [-12, 18],
    [20, 14],
    [-34, 6],
  ];
  const n = [0, 2, 3, 4, 5][t];
  const colors = [MAT.canvasRed, roofOf({ ...c, t: 3 }), MAT.canvasRed, { lit: '#4f7fb0', shade: '#355c84' }, MAT.canvasRed];
  return {
    w: 76,
    d: 58,
    h: 40,
    node: (
      <>
        <Paving w={76} d={58} />
        {spots
          .slice(0, n)
          .sort((p, q) => p[0] + p[1] - (q[0] + q[1]))
          .map(([a, b], i) => (
            <At key={i} a={a} b={b}>
              <Stall color={colors[i]} />
            </At>
          ))}
        {t >= 2 && (
          <At a={2} b={2}>
            <Well />
          </At>
        )}
      </>
    ),
  };
};

const Dummy = () => (
  <g stroke="#5a3d22" strokeWidth={1.6}>
    <line x1={0} y1={0} x2={0} y2={-14} />
    <line x1={-5} y1={-10} x2={5} y2={-10} />
    <circle cx={0} cy={-16} r={2.6} fill="#c9a46a" />
  </g>
);

const barracks = (c: Ctx): Art => {
  const { t } = c;
  const w = [0, 60, 70, 78, 86][t];
  return {
    w: w + 10,
    d: 64,
    h: 54,
    node: (
      <>
        <At a={0} b={-12}>
          <House w={w} d={30} h={[0, 18, 22, 24, 28][t]} rise={20} c={c} door={0.3} windows={3} />
        </At>
        {t >= 3 && (
          <At a={w / 2 - 2} b={-24}>
            <Tower s={18} h={[0, 0, 0, 46, 58][t]} c={c} />
          </At>
        )}
        {[-16, -2, 12].slice(0, t >= 2 ? 3 : 2).map((a) => (
          <At key={a} a={a} b={24}>
            <Dummy />
          </At>
        ))}
      </>
    ),
  };
};

const Fence = ({ len }: { len: number }) => (
  <g stroke="#6b4a2a" strokeWidth={1.4}>
    {Array.from({ length: Math.round(len / 8) + 1 }, (_, i) => (
      <line key={i} x1={i * 8} y1={i * 4} x2={i * 8} y2={i * 4 - 7} />
    ))}
    <line x1={0} y1={-5} x2={len} y2={len / 2 - 5} />
    <line x1={0} y1={-2} x2={len} y2={len / 2 - 2} />
  </g>
);

const Horse = () => (
  <g fill="#6b4226">
    <ellipse cx={0} cy={-6} rx={6} ry={3.2} />
    <path d="M4,-8 l4,-5 l2,1 l-3,6 z" />
    <g stroke="#6b4226" strokeWidth={1.3}>
      <line x1={-4} y1={-4} x2={-4} y2={0} />
      <line x1={4} y1={-4} x2={4} y2={0} />
    </g>
  </g>
);

const stable = (c: Ctx): Art => {
  const { t } = c;
  const w = [0, 62, 72, 80, 88][t];
  const h = [0, 15, 17, 19, 22][t];
  return {
    w: w + 10,
    d: 60,
    h: 44,
    node: (
      <>
        <At a={0} b={-12}>
          <Box w={w} d={26} h={h} m={wallOf(t)} />
          {[0.2, 0.42, 0.64, 0.86].map((x) => (
            <g key={x}>
              <Door w={w} d={26} t={x} wd={0.1} hd={h * 0.7} fill="#2a1b0e" />
            </g>
          ))}
          <Gable w={w} d={26} h={h} rise={16} m={roofOf(c)} wall={wallOf(t)} tiles={t > 1} />
        </At>
        <At a={-26} b={22}>
          <Fence len={52} />
        </At>
        <At a={-8} b={20}>
          <Horse />
        </At>
        {t >= 2 && (
          <At a={14} b={22}>
            <Horse />
          </At>
        )}
        <At a={w / 2 - 4} b={14}>
          <ellipse cx={0} cy={-3} rx={6} ry={5} fill="#d9b86a" stroke="#a6823f" strokeWidth={0.8} />
        </At>
      </>
    ),
  };
};

const Ram = () => (
  <g>
    <circle cx={-8} cy={-3} r={3.2} fill="#4f3418" />
    <circle cx={8} cy={5} r={3.2} fill="#4f3418" />
    <path d="M-14,-10 L16,5" stroke="#8a6038" strokeWidth={4.5} strokeLinecap="round" />
    <path d="M14,4 L19,6.5" stroke="#6f6656" strokeWidth={5} strokeLinecap="round" />
  </g>
);

const Catapult = () => (
  <g stroke="#5a3d22" strokeLinecap="round">
    <path d="M-12,0 L10,0 M-12,0 L-4,-10 L4,0" strokeWidth={2.4} fill="none" />
    <path d="M-4,-10 L12,-24" strokeWidth={2} />
    <circle cx={13} cy={-25} r={2.6} fill="#6f6656" stroke="none" />
  </g>
);

const workshop = (c: Ctx): Art => {
  const { t } = c;
  return {
    w: 70,
    d: 52,
    h: 46,
    node: (
      <>
        <At a={-6} b={-10}>
          <g stroke="#4f3418" strokeWidth={2}>
            <line x1={-24} y1={2} x2={-24} y2={-20} />
            <line x1={2} y1={15} x2={2} y2={-8} />
            <line x1={24} y1={2} x2={24} y2={-20} />
          </g>
          <At z={20}>
            <Gable w={50} d={30} h={0} rise={16} m={roofOf(c)} wall={MAT.timber} over={4} tiles={t > 1} />
          </At>
          <At a={-6} b={-2}>
            <Ram />
          </At>
        </At>
        {t >= 3 && (
          <At a={26} b={18}>
            <Catapult />
          </At>
        )}
        <At a={-26} b={20}>
          <g fill="#8a6038" stroke="#4f3418" strokeWidth={0.6}>
            <ellipse cx={0} cy={0} rx={9} ry={3} />
            <ellipse cx={0} cy={-3} rx={9} ry={3} />
            <ellipse cx={0} cy={-6} rx={8} ry={3} />
          </g>
        </At>
      </>
    ),
  };
};

const Anvil = () => (
  <g>
    <path d="M-4,0 L4,0 L3,-3 L-3,-3 Z" fill="#2f2c2a" />
    <path d="M-7,-3 L7,-3 L9,-6 L-5,-6 Z" fill="#55504c" />
    <path d="M-5,-6 L9,-6 L8,-7 L-4,-7 Z" fill="#8a8580" />
  </g>
);

/** Smithy: a workshop with a big chimney, an open forge glowing at its side and an anvil in the yard. */
const smithy = (c: Ctx): Art => {
  const { t } = c;
  const w = [0, 38, 44, 50, 56][t];
  return {
    w: w + 18,
    d: 46,
    h: 52,
    node: (
      <>
        <At a={-6} b={-6}>
          <House w={w} d={28} h={[0, 15, 18, 20, 23][t]} rise={14} c={c} door={0.25} windows={2} chimney />
        </At>
        <At a={w / 2 + 4} b={8}>
          <Box w={14} d={12} h={9 + t} m={MAT.darkStone} />
          <At z={9 + t}>
            <ellipse cx={0} cy={0} rx={4} ry={2} fill="#ff9a3c" />
            <ellipse cx={0} cy={-1} rx={2} ry={1} fill="#ffe08a" />
          </At>
          <At z={9 + t + 2}>
            <Smoke />
          </At>
        </At>
        <At a={6} b={22}>
          <Anvil />
        </At>
        {t >= 2 && (
          <At a={-18} b={20}>
            <Crates />
          </At>
        )}
      </>
    ),
  };
};

/** Grass over the cellar, or snow. */
const Mound = ({ s }: { s: number }) => {
  const [low, mid, top] = useContext(Season) === 'winter' ? ['#b9c4c6', '#dbe4e8', '#f3f7fa'] : ['#5f7d34', '#7f9f48', '#93b35a'];
  return (
    <>
      <ellipse cx={0} cy={0} rx={s * 0.95} ry={s * 0.48} fill={low} />
      <ellipse cx={-2} cy={-3} rx={s * 0.8} ry={s * 0.38} fill={mid} />
      <ellipse cx={-4} cy={-5} rx={s * 0.45} ry={s * 0.2} fill={top} />
    </>
  );
};

/** Hiding Place: a grassy mound with a stone-framed door into the ground. */
const cellar = (c: Ctx): Art => {
  const { t } = c;
  const s = [0, 18, 22, 26, 30][t];
  return {
    w: s + 6,
    d: s + 6,
    h: 14,
    node: (
      <>
        <Mound s={s} />
        <At a={2} b={s * 0.25}>
          <Box w={s * 0.55} d={8} h={5 + t} m={t >= 3 ? MAT.stone : MAT.timber} />
          <FaceQuad side="left" w={s * 0.55} d={8} t0={0.28} t1={0.72} z0={0} z1={4 + t} fill="#3b2614" />
        </At>
        {c.t >= 2 && (
          <At a={-s * 0.4} b={s * 0.35}>
            <Sacks />
          </At>
        )}
      </>
    ),
  };
};

const lodge = (c: Ctx): Art => {
  const { t } = c;
  return {
    w: 70,
    d: 56,
    h: t >= 3 ? 86 : 66,
    node: (
      <>
        <At a={-4} b={-10}>
          <House w={56} d={40} h={[0, 20, 24, 28, 30][t]} rise={24} c={c} door={null} windows={3} />
        </At>
        <At a={0} b={18}>
          <Tower s={20} h={[0, 34, 42, 54, 62][t]} c={c} door />
        </At>
      </>
    ),
  };
};

const watchtower = (c: Ctx): Art => {
  const { t } = c;
  const h = [0, 50, 62, 72, 86][t];
  if (t <= 2)
    return {
      w: 24,
      d: 24,
      h: h + 28,
      node: (
        <g>
          <g stroke="#5a3d22" strokeWidth={2.2}>
            <line x1={-11} y1={0} x2={-8} y2={-h} />
            <line x1={11} y1={0} x2={8} y2={-h} />
            <line x1={0} y1={6} x2={0} y2={-h + 4} />
            <line x1={-10} y1={-h * 0.33} x2={10} y2={-h * 0.62} strokeWidth={1.2} />
            <line x1={10} y1={-h * 0.33} x2={-10} y2={-h * 0.62} strokeWidth={1.2} />
          </g>
          <At z={h}>
            <Box w={18} d={18} h={9} m={MAT.timber} />
            <Pyramid w={18} d={18} h={9} rise={18} m={roofOf(c)} />
          </At>
        </g>
      ),
    };
  return { w: 26, d: 26, h: h + 30, node: <Tower s={22} h={h} c={c} door /> };
};

/** A family home: decoration that fills the yard as the village grows. Not clickable. */
export function Dwelling({ t, roof, variant }: { t: Tier; roof: Material; variant: number }): ReactNode {
  const c: Ctx = { t, roof, banner: '' };
  const w = [24, 28, 22][variant % 3];
  const d = [18, 20, 22][variant % 3];
  return (
    <g>
      <House w={w} d={d} h={t >= 3 ? 16 : 13} rise={11} c={c} along={variant % 2 ? 'b' : 'a'} windows={1} chimney={variant % 3 === 0 && t >= 2} />
      {variant % 4 === 1 && (
        <At a={-w / 2} b={d / 2 + 1}>
          <Fence len={8} />
        </At>
      )}
      {variant % 4 === 3 && (
        <At a={w / 2 - 6} b={d / 2 + 1}>
          <Crates />
        </At>
      )}
    </g>
  );
}

export const BUILDING_ART: Record<Exclude<BuildingId, 'wall'>, (c: Ctx) => Art> = {
  hall,
  warehouse,
  granary,
  market,
  barracks,
  stable,
  workshop,
  lodge,
  watchtower,
  smithy,
  cellar,
};

/** A building of a given level. Its shadow belongs to the ground, under everything that stands. */
export function buildingArt(id: Exclude<BuildingId, 'wall'>, level: number, roof: Material, banner: string): Art & { shadow: ReactNode } {
  const art = BUILDING_ART[id]({ t: tierOf(level), roof, banner });
  return { ...art, shadow: id === 'market' ? null : <Shadow w={art.w * 0.8} d={art.d * 0.8} h={Math.min(40, art.h * 0.4)} /> };
}

/** Scaffolding and stacked timber: a building going up or being raised a level. */
export function Construction({ w, d, h }: { w: number; d: number; h: number }) {
  const posts: [number, number][] = [
    [-w / 2, d / 2],
    [w / 2, d / 2],
    [w / 2, -d / 2],
    [0, d / 2],
  ];
  return (
    <g className="scaffold" stroke="#c9a46a" strokeWidth={1.8} strokeLinecap="round">
      {posts.map(([a, b], i) => (
        <At key={i} a={a} b={b}>
          <line x1={0} y1={0} x2={0} y2={-h} />
        </At>
      ))}
      {[0.4, 0.8].map((k) => (
        <g key={k}>
          <At a={-w / 2} b={d / 2} z={h * k}>
            <line x1={0} y1={0} x2={w} y2={w / 2} />
          </At>
          <At a={w / 2} b={d / 2} z={h * k}>
            <line x1={0} y1={0} x2={d} y2={-d / 2} />
          </At>
        </g>
      ))}
    </g>
  );
}
