import { seasonOf, type SeasonId } from '../../data/seasons';
import { memo, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BUILDINGS, type BuildingId } from '../../data/buildings';
import { CULTURES } from '../../data/cultures';
import { FIELD_NAMES } from '../../data/fields';
import type { ResourceKey } from '../../data/resources';
import { checkUpgrade, currentLevel, maxLevel, pendingLevel, sameTarget } from '../../engine/construction';
import type { ConstructionTarget, GameState, Village } from '../../engine/types';
import { buildingArt, Construction, Dwelling, tierOf } from './buildings';
import { footprint, Pine, rand, roofMat, Tree, type P } from './iso';
import { ClayPit, Farm, IronMine, WallRing, Woodcutter } from './sites';

/*
 * The village as one isometric picture (viewBox 1000×640), drawn in code: the main hall in the middle,
 * the other buildings packed around it inside the wall, and the four resource sites in the corners.
 * Only what is built is drawn; new buildings are started from the Main Building's list.
 * Everything drawn can be clicked or reached with Tab and Enter.
 */

const W = 1000;
const H = 640;
/** The wall's ring. */
const RING = { cx: 500, cy: 330, rx: 272, ry: 136 };
/** Buildings are drawn a little larger than their iso units, so the yard feels full. */
const SCALE = 1.22;

type Plot = Exclude<BuildingId, 'wall'>;
/** Ground centre of each building. */
const PLOTS: Record<Plot, P> = {
  market: [392, 258],
  lodge: [616, 252],
  watchtower: [246, 300],
  warehouse: [328, 352],
  hall: [500, 326],
  granary: [690, 338],
  barracks: [388, 420],
  stable: [626, 424],
  // The smithy and its fires stand outside the wall, across the road from the workshop.
  smithy: [384, 532],
  cellar: [452, 444],
  // The siege workshop stands outside the wall, by the road.
  workshop: [612, 528],
};

/** The resource sites are drawn larger than buildings: they are the village's land. */
const SITE_SCALE = 1.35;
/** Each site's anchor, click area, and where its shield sits (relative to the anchor, before scaling). */
const SITES: Record<ResourceKey, { at: P; area: string; badge: P }> = {
  timber: {
    at: [190, 190],
    area: '-120,-60 330,-60 330,170 250,250 -120,260',
    badge: [40, 30],
  },
  ore: {
    at: [830, 180],
    area: '670,-60 1120,-60 1120,260 760,250 670,170',
    badge: [-10, 18],
  },
  clay: {
    at: [190, 540],
    area: '-120,410 250,420 340,520 340,700 -120,700',
    badge: [36, 26],
  },
  grain: {
    at: [810, 535],
    area: '750,420 1120,410 1120,700 660,700 660,520',
    badge: [-50, 30],
  },
};

/** Family homes, in the order they appear as the Main Building grows. Inside the wall first, then along the road. */
const HOMES: P[] = [
  [452, 222],
  [300, 408],
  [702, 404],
  [334, 244],
  [686, 262],
  [752, 322],
  [270, 372],
  [546, 456],
  [540, 236],
  [442, 616],
  [566, 616],
  [330, 610],
];
/** Spots kept free for the Hiding Place, so homes never sit there. */
const RESERVED: P[] = [[455, 440]];

/** How each season colours the ground. */
const GROUND_TINT: Partial<Record<SeasonId, { fill: string; opacity: number }>> = {
  spring: { fill: '#b9f07a', opacity: 0.07 },
  autumn: { fill: '#c98b3a', opacity: 0.28 },
  winter: { fill: '#f1f5f8', opacity: 0.62 },
};

/** Groves of trees around the village, kept off the yard, the roads and the sites. */
function groves(seed: number) {
  const r = rand(seed * 7 + 3);
  const out: { x: number; y: number; s: number; pine: boolean; h: number }[] = [];
  const blocked = (x: number, y: number) => {
    const ex = (x - RING.cx) / (RING.rx + 40);
    const ey = (y - RING.cy) / (RING.ry + 34);
    if (ex * ex + ey * ey < 1) return true;
    if (y > RING.cy && Math.abs(x - 500) < 44) return true;
    if (Math.hypot(x - 612, y - 528) < 70 || Math.hypot(x - 384, y - 532) < 75) return true;
    if (Math.hypot(x - 500, y - 600) < 160 && y > 520) return true;
    return (Object.values(SITES) as { at: P }[]).some(({ at }) => Math.hypot((x - at[0]) / 1.6, y - at[1]) < 110);
  };
  const centres: P[] = [
    [500, 70],
    [370, 60],
    [640, 64],
    [40, 360],
    [960, 360],
    [330, 640],
    [690, 650],
    [-80, 120],
    [1080, 470],
  ];
  for (const [cx, cy] of centres) {
    const n = 7 + Math.floor(r() * 7);
    for (let i = 0; i < n; i++) {
      const x = cx + (r() - 0.5) * 140;
      const y = cy + (r() - 0.5) * 70;
      if (!blocked(x, y))
        out.push({
          x,
          y,
          s: 0.85 + r() * 0.45,
          pine: r() < 0.35,
          h: Math.floor(r() * 3),
        });
    }
  }
  return out.sort((a, b) => a.y - b.y);
}

interface ElementState {
  level: number;
  pending: number;
  ok: boolean;
  maxed: boolean;
  selected: boolean;
}

function elementState(game: GameState, v: Village, target: ConstructionTarget, selected: ConstructionTarget): ElementState {
  const level = currentLevel(v, target);
  return {
    level,
    pending: pendingLevel(v, target),
    ok: checkUpgrade(game, v, target).ok,
    maxed: level >= maxLevel(target),
    selected: sameTarget(target, selected),
  };
}

const describe = (name: string, st: ElementState) =>
  `${name} · ${st.level === 0 ? 'not built' : `level ${st.level}`}${st.pending > st.level ? ` (→${st.pending} under way)` : ''}${st.maxed ? ' · maximum level' : st.ok ? ' · upgrade available' : ''}`;

function Clickable(p: { label: string; selected: boolean; onSelect: () => void; children: ReactNode; className?: string; onHover?: (on: boolean) => void }) {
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
      onMouseEnter={() => p.onHover?.(true)}
      onMouseLeave={() => p.onHover?.(false)}
      onFocus={() => p.onHover?.(true)}
      onBlur={() => p.onHover?.(false)}
    >
      <title>{p.label}</title>
      {p.children}
    </g>
  );
}

/** The level shield, with the name underneath (shown on hover, focus, selection or when names are on). */
function Shield({ at, st, name, hot }: { at: P; st: ElementState; name: string; hot: boolean }) {
  const cls = ['shield', st.ok && 'can', st.maxed && 'maxed', st.selected && 'sel', st.pending > st.level && 'busy', hot && 'hot'].filter(Boolean).join(' ');
  return (
    <g className={cls} transform={`translate(${at[0].toFixed(1)},${at[1].toFixed(1)})`}>
      <path className="shield-body" d="M-11,-11 L11,-11 L11,1 Q11,9 0,13 Q-11,9 -11,1 Z" />
      <text className="shield-num" textAnchor="middle" y={4}>
        {st.level}
      </text>
      {st.pending > st.level && (
        <g transform="translate(13,-13)">
          <circle r={6.5} className="shield-busy" />
          <path d="M-2.5,-3 L2.5,-3 L-2.5,3 L2.5,3 Z" className="shield-glass" />
        </g>
      )}
      <text className="scene-label" textAnchor="middle" y={28}>
        {name}
      </text>
    </g>
  );
}

const diamond = (w: number, d: number) => {
  const { f, r, b, l } = footprint(w, d);
  return [l, f, r, b].map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
};

/**
 * The land under the village: meadow, grass, flowers, roads and the trees around it. It only changes with
 * the season, so it is drawn once and kept while time passes and the pointer moves over buildings.
 */
const Land = memo(function Land({ seed, season }: { seed: number; season: SeasonId }) {
  const { tufts, flowers, edgeTrees } = useMemo(() => {
    const deco = rand(seed);
    return {
      tufts: Array.from({ length: 150 }, () => ({ x: -150 + deco() * (W + 300), y: -60 + deco() * (H + 120), s: 0.6 + deco() * 0.8 })),
      flowers: Array.from({ length: 55 }, () => ({
        x: -150 + deco() * (W + 300),
        y: -60 + deco() * (H + 120),
        c: ['#f1e4a0', '#e9a0a0', '#d8d0f0'][Math.floor(deco() * 3)],
      })),
      edgeTrees: groves(seed),
    };
  }, [seed]);
  return (
    <>
      <defs>
        <radialGradient id="vs-meadow" cx="45%" cy="40%" r="75%">
          <stop offset="0%" stopColor="#93ad5a" />
          <stop offset="60%" stopColor="#7c9a48" />
          <stop offset="100%" stopColor="#5c7a36" />
        </radialGradient>
        <radialGradient id="vs-yard" cx="50%" cy="45%" r="55%">
          <stop offset="0%" stopColor="#c7ad7c" />
          <stop offset="75%" stopColor="#b39a6a" />
          <stop offset="100%" stopColor="#a08a5c" stopOpacity="0" />
        </radialGradient>
        <filter id="vs-grain" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={seed % 97} />
          <feColorMatrix values="0 0 0 0 0.2  0 0 0 0 0.25  0 0 0 0 0.05  0 0 0 0.35 0" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <filter id="vs-patches" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed={(seed % 89) + 3} />
          <feColorMatrix values="0 0 0 0 0.35  0 0 0 0 0.45  0 0 0 0 0.12  0 0 0 0.9 -0.25" />
          <feComposite in2="SourceGraphic" operator="in" />
        </filter>
        <radialGradient id="vs-vignette" cx="50%" cy="50%" r="70%">
          <stop offset="65%" stopColor="#000" stopOpacity="0" />
          <stop offset="100%" stopColor="#1c1408" stopOpacity="0.45" />
        </radialGradient>
      </defs>

      {/* the land */}
      <rect x={-W} y={-H} width={W * 3} height={H * 3} fill="#6f8f40" />
      <rect x={-200} y={-120} width={W + 400} height={H + 240} fill="url(#vs-meadow)" />
      <rect x={-200} y={-120} width={W + 400} height={H + 240} fill="#7c9a48" filter="url(#vs-patches)" />
      <rect x={-200} y={-120} width={W + 400} height={H + 240} fill="#7c9a48" filter="url(#vs-grain)" />
      {tufts.map((t, i) => (
        <path
          key={i}
          d={`M${t.x},${t.y} l${-2.5 * t.s},${-5 * t.s} M${t.x},${t.y} l0,${-7 * t.s} M${t.x},${t.y} l${2.5 * t.s},${-5 * t.s}`}
          stroke="#5f7d34"
          strokeWidth={1.1}
          opacity={0.7}
        />
      ))}
      {season !== 'winter' &&
        flowers.map((f, i) => <circle key={i} cx={f.x} cy={f.y} r={1.6} fill={season === 'autumn' ? '#d9822b' : f.c} opacity={0.85} />)}
      {/* the season on the land */}
      {GROUND_TINT[season] && (
        <rect x={-200} y={-120} width={W + 400} height={H + 240} fill={GROUND_TINT[season]!.fill} opacity={GROUND_TINT[season]!.opacity} pointerEvents="none" />
      )}

      {/* roads: from the gate, and out to each site */}
      <g stroke="#b89c6c" strokeLinecap="round" fill="none">
        <path d={`M500,${RING.cy + RING.ry - 6} L500,${H + 10}`} strokeWidth={26} />
        <path d="M300,250 Q260,225 235,205" strokeWidth={16} />
        <path d="M700,250 Q740,225 770,205" strokeWidth={16} />
        <path d="M300,420 Q262,450 240,478" strokeWidth={16} />
        <path d="M700,420 Q735,445 750,470" strokeWidth={16} />
      </g>
      <g stroke="#a3875a" strokeLinecap="round" fill="none" strokeDasharray="2 7" opacity={0.6}>
        <path d={`M494,${RING.cy + RING.ry} L494,${H}`} strokeWidth={2} />
        <path d={`M506,${RING.cy + RING.ry} L506,${H}`} strokeWidth={2} />
      </g>

      {edgeTrees.map((t, i) => (
        <g key={i} transform={`translate(${t.x.toFixed(1)},${t.y.toFixed(1)})`}>
          {t.pine ? <Pine s={t.s} /> : <Tree s={t.s} hue={t.h} />}
        </g>
      ))}
    </>
  );
});

/** Falling snow in winter: drawn once per village. */
const Snow = memo(function Snow({ seed }: { seed: number }) {
  const flakes = useMemo(() => {
    const deco = rand(seed + 1);
    return Array.from({ length: 160 }, () => ({ x: -150 + deco() * (W + 300), y: -60 + deco() * (H + 120), r: 0.8 + deco() * 1.6, o: 0.5 + deco() * 0.45 }));
  }, [seed]);
  return (
    <g pointerEvents="none" fill="#ffffff">
      {flakes.map((f, i) => (
        <circle key={i} cx={f.x} cy={f.y} r={f.r} opacity={f.o} />
      ))}
    </g>
  );
});

export function VillageScene({
  game,
  village,
  selected,
  onSelect,
  showNames = false,
}: {
  game: GameState;
  village: Village;
  selected: ConstructionTarget;
  onSelect: (t: ConstructionTarget) => void;
  showNames?: boolean;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const hoverAs = (key: string) => (on: boolean) => setHover((h) => (on ? key : h === key ? null : h));
  const clan = village.owner !== 'player' && village.owner !== 'barbarian' ? game.tribes[village.owner] : undefined;
  const culture = CULTURES[village.owner === 'player' ? game.culture : (clan?.culture ?? 'norse')];
  const roof = roofMat(culture.roof);
  const banner = clan?.color ?? '#c0392b';
  const seed = village.x * 131 + village.y * 7;
  const season = seasonOf(game.time).id;
  const hallLevel = village.buildings.hall;
  const homes = HOMES.slice(0, Math.min(HOMES.length, 1 + Math.floor(hallLevel / 1.7))).filter((h) =>
    RESERVED.every((r) => Math.hypot(h[0] - r[0], h[1] - r[1]) > 40),
  );
  const homeTier = tierOf(Math.max(1, hallLevel));

  const wallT: ConstructionTarget = { type: 'building', id: 'wall' };
  const wallSt = elementState(game, village, wallT, selected);
  const plots = (Object.keys(PLOTS) as Plot[]).sort((a, b) => PLOTS[a][1] - PLOTS[b][1]);
  const built = plots.map((id) => {
    const target: ConstructionTarget = { type: 'building', id };
    const st = elementState(game, village, target, selected);
    const art = st.level > 0 ? buildingArt(id, st.level, roof, banner) : null;
    return { id, target, st, art, at: PLOTS[id] };
  });
  const visible = built.filter((b) => b.st.level > 0 || b.st.pending > 0);

  return (
    <svg
      className={showNames ? 'village-scene names' : 'village-scene'}
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid meet"
      overflow="visible"
      role="group"
      aria-label={`${village.name}: fields and buildings`}
    >
      <Land seed={seed} season={season} />

      {/* the resource sites */}
      {(Object.keys(SITES) as ResourceKey[]).map((kind) => {
        const target: ConstructionTarget = { type: 'field', kind };
        const st = elementState(game, village, target, selected);
        const s = SITES[kind];
        return (
          <Clickable key={kind} label={describe(FIELD_NAMES[kind], st)} selected={st.selected} onSelect={() => onSelect(target)} onHover={hoverAs(kind)}>
            <polygon points={s.area} className="hit site-hit" />
            <g transform={`translate(${s.at[0]},${s.at[1]}) scale(${SITE_SCALE})`}>
              {kind === 'timber' && <Woodcutter level={st.level} seed={seed} roof={roof} />}
              {kind === 'ore' && <IronMine level={st.level} />}
              {kind === 'clay' && <ClayPit level={st.level} />}
              {kind === 'grain' && <Farm level={st.level} roof={roof} />}
            </g>
          </Clickable>
        );
      })}

      {/* the yard, and the back of the wall */}
      <ellipse cx={RING.cx} cy={RING.cy + 4} rx={RING.rx - 4} ry={RING.ry - 2} fill="url(#vs-yard)" />
      <path d={`M500,${RING.cy + RING.ry} L500,${RING.cy + 40}`} stroke="#c7ad7c" strokeWidth={22} strokeLinecap="round" />
      <Clickable label={describe('Wall', wallSt)} selected={wallSt.selected} onSelect={() => onSelect(wallT)} className="wall-el" onHover={hoverAs('wall')}>
        <path d={`M${RING.cx - RING.rx},${RING.cy} A${RING.rx},${RING.ry} 0 0 1 ${RING.cx + RING.rx},${RING.cy}`} className="hit wall-hit" />
        <WallRing level={wallSt.level} half="back" {...RING} roof={roof} />
      </Clickable>

      {/* buildings and homes, back to front */}
      {[
        ...visible.map((b) => ({
          y: b.at[1],
          key: b.id as string,
          b,
          home: null as P | null,
        })),
        ...homes.map((h, i) => ({
          y: h[1],
          key: `home${i}`,
          b: null,
          home: h,
        })),
      ]
        .sort((p, q) => p.y - q.y)
        .map(({ key, b, home }, i) => {
          if (!b) {
            const [hx, hy] = home!;
            return (
              <g key={key} transform={`translate(${hx},${hy}) scale(${SCALE})`} pointerEvents="none">
                <Dwelling t={homeTier} roof={roof} variant={i + (seed % 5)} />
              </g>
            );
          }
          const { id, target, st, art, at } = b;
          const w = art?.w ?? 50;
          const d = art?.d ?? 40;
          const h = art?.h ?? 30;
          return (
            <Clickable key={id} label={describe(BUILDINGS[id].name, st)} selected={st.selected} onSelect={() => onSelect(target)} onHover={hoverAs(id)}>
              <g transform={`translate(${at[0]},${at[1]}) scale(${SCALE})`}>
                <polygon points={diamond(w + 6, d + 6)} className="hit" />
                {st.selected && <polygon points={diamond(w + 18, d + 18)} className="sel-ring" />}
                {art?.node}
                {st.pending > st.level && <Construction w={Math.min(w, 60)} d={Math.min(d, 40)} h={Math.min(h, 46)} />}
              </g>
            </Clickable>
          );
        })}

      {/* the front of the wall, over the buildings' feet */}
      <Clickable label={describe('Wall', wallSt)} selected={wallSt.selected} onSelect={() => onSelect(wallT)} className="wall-el" onHover={hoverAs('wall')}>
        <path d={`M${RING.cx + RING.rx},${RING.cy} A${RING.rx},${RING.ry} 0 0 1 ${RING.cx - RING.rx},${RING.cy}`} className="hit wall-hit" />
        <WallRing level={wallSt.level} half="front" {...RING} roof={roof} />
      </Clickable>

      {season === 'winter' && <Snow seed={seed} />}
      {season === 'autumn' && <rect x={-200} y={-120} width={W + 400} height={H + 240} fill="#e0892b" opacity={0.08} pointerEvents="none" />}
      <rect x={-200} y={-120} width={W + 400} height={H + 240} fill="url(#vs-vignette)" pointerEvents="none" />

      {/* level shields and names on top, so nothing hides them */}
      <g aria-hidden="true">
        {(Object.keys(SITES) as ResourceKey[]).map((kind) => {
          const target: ConstructionTarget = { type: 'field', kind };
          return (
            <g key={kind} className="scene-el" onClick={() => onSelect(target)}>
              <Shield
                at={[SITES[kind].at[0] + SITES[kind].badge[0] * SITE_SCALE, SITES[kind].at[1] + SITES[kind].badge[1] * SITE_SCALE]}
                st={elementState(game, village, target, selected)}
                name={FIELD_NAMES[kind]}
                hot={hover === kind}
              />
            </g>
          );
        })}
        {visible.map(({ id, target, st, art, at }) => {
          const w = art?.w ?? 50;
          const d = art?.d ?? 40;
          return (
            <g key={id} className="scene-el" onClick={() => onSelect(target)}>
              <Shield at={[at[0] + ((w - d) / 2 + 4) * SCALE, at[1] + ((w + d) / 4 - 6) * SCALE]} st={st} name={BUILDINGS[id].name} hot={hover === id} />
            </g>
          );
        })}
        {(wallSt.level > 0 || wallSt.pending > 0) && (
          <g className="scene-el" onClick={() => onSelect(wallT)}>
            <Shield at={[RING.cx + 60, RING.cy + RING.ry + 8]} st={wallSt} name="Wall" hot={hover === 'wall'} />
          </g>
        )}
      </g>
    </svg>
  );
}
