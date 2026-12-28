import { memo, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { BUILDINGS } from '../../data/buildings';
import { CULTURES } from '../../data/cultures';
import { FIELD_NAMES } from '../../data/fields';
import type { ResourceKey } from '../../data/resources';
import { seasonOf, type SeasonId } from '../../data/seasons';
import { checkUpgrade, currentLevel, maxLevel, pendingLevel, sameTarget } from '../../engine/village';
import type { ConstructionTarget, GameState, Village } from '../../engine/types';
import { buildingArt, Construction, Dwelling, tierOf } from './buildings';
import { earthIn, footprint, iso, Pine, pts, rand, roofMat, Season, Tree, type Material, type P } from './iso';
import {
  GARDEN_BACK,
  GARDEN_FRONT,
  ground,
  H,
  HOMES,
  lanesFor,
  MAIN_A,
  MAIN_B,
  MAIN_ROADS,
  onMainStreet,
  planAt,
  PLOTS,
  ROAD_OUT,
  SITE_AT,
  W,
  WALL_R,
  YARD,
  type Plot,
  type Slot,
  type Stretch,
  wild,
} from './layout';
import { ClayPit, Farm, IronMine, SITE_SCALE, WallRing, Woodcutter } from './sites';

/*
 * The village as one isometric picture, drawn in code after the plan in layout.ts: two streets that cross before
 * the main hall and lead through the four gates to the resource sites, with the buildings standing along them.
 * Only what is built is drawn; new buildings are started from the Main Building's list.
 * Everything drawn can be clicked or reached with Tab and Enter.
 */

/**
 * Each site's click area in the picture; and on the plan, from the site's anchor, where its shield sits (beside its
 * yard) and the ring that marks it when it is selected: middle and radius.
 */
const SITES: Record<ResourceKey, { area: string; badge: P; ring: [number, number, number] }> = {
  timber: { area: '-160,-100 440,-100 440,130 300,195 176,300 -160,340', badge: [-2, 46], ring: [-12, 0, 62] },
  ore: { area: '1200,-100 600,-100 600,130 740,195 864,300 1200,340', badge: [-46, 6], ring: [18, 6, 66] },
  clay: { area: '-160,350 176,370 300,475 440,540 440,780 -160,780', badge: [152, 65], ring: [102, 15, 74] },
  grain: { area: '1200,350 864,370 740,475 600,540 600,780 1200,780', badge: [-46, 34], ring: [-46, -26, 54] },
};
const KINDS = Object.keys(SITES) as ResourceKey[];

/** Where a building of this depth stands on its plot: its front at the street. */
const stand = (s: Slot, d: number): P => ground(s.a, s.front - d / 2);
/** A circle on the ground around a selected site. */
function SiteRing({ kind }: { kind: ResourceKey }) {
  const [a, b, r] = SITES[kind].ring;
  const [x, y] = ground(SITE_AT[kind].a + a, SITE_AT[kind].b + b);
  return <ellipse cx={x} cy={y} rx={r * Math.SQRT2} ry={r / Math.SQRT2} className="sel-ring" />;
}
const move = (p: P) => `translate(${p[0].toFixed(1)},${p[1].toFixed(1)})`;

/** The wall's ellipse in the picture, for the yard and the wall's click area. */
const [CX, CY] = ground(0, 0);
const RX = WALL_R * Math.SQRT2;
const RY = RX / 2;

/** How each season colours the ground. */
const GROUND_TINT: Partial<Record<SeasonId, { fill: string; opacity: number }>> = {
  spring: { fill: '#b9f07a', opacity: 0.07 },
  autumn: { fill: '#c98b3a', opacity: 0.28 },
  winter: { fill: '#f1f5f8', opacity: 0.74 },
};
const YARD_IN_SEASON: Partial<Record<SeasonId, string>> = { winter: '#eef2f5' };

/** The square where they cross. */
const SQUARE = 25;

const stretchPts = (r: Stretch) => pts(ground(r.a0, r.b0), ground(r.a1, r.b0), ground(r.a1, r.b1), ground(r.a0, r.b1));

/** All roads as one: every edge first and every surface over them, so that crossings and joins have no seams. */
function Roads({ roads, season }: { roads: Stretch[]; season: SeasonId }) {
  const c = earthIn(season);
  const square = pts(ground(MAIN_A - SQUARE, MAIN_B), ground(MAIN_A, MAIN_B - SQUARE), ground(MAIN_A + SQUARE, MAIN_B), ground(MAIN_A, MAIN_B + SQUARE));
  // Wheel ruts, broken off before the crossing.
  const ruts = [-5, 5].flatMap((k) => {
    const line = (a0: number, b0: number, a1: number, b1: number) =>
      `M${ground(a0, b0)
        .map((v) => v.toFixed(1))
        .join(',')} L${ground(a1, b1)
        .map((v) => v.toFixed(1))
        .join(',')}`;
    return [
      line(-YARD, MAIN_B + k, MAIN_A - SQUARE, MAIN_B + k),
      line(MAIN_A + SQUARE, MAIN_B + k, ROAD_OUT, MAIN_B + k),
      line(MAIN_A + k, -YARD, MAIN_A + k, MAIN_B - SQUARE),
      line(MAIN_A + k, MAIN_B + SQUARE, MAIN_A + k, ROAD_OUT),
    ];
  });
  return (
    <g strokeLinejoin="round" pointerEvents="none">
      <g fill={c.edge} stroke={c.edge} strokeWidth={5}>
        {roads.map((r, i) => (
          <polygon key={i} points={stretchPts(r)} />
        ))}
        <polygon points={square} />
      </g>
      <g fill={c.fill} stroke={c.fill} strokeWidth={2}>
        {roads.map((r, i) => (
          <polygon key={i} points={stretchPts(r)} />
        ))}
        <polygon points={square} />
      </g>
      <path d={ruts.join(' ')} stroke={c.rut} strokeWidth={1.6} strokeDasharray="9 7" fill="none" opacity={0.75} />
    </g>
  );
}

interface Growth {
  x: number;
  y: number;
  s: number;
  pine: boolean;
  h: number;
}

/** Groves of trees around the village, on the free land. */
function groves(seed: number): Growth[] {
  const r = rand(seed * 7 + 3);
  const out: Growth[] = [];
  const centres: P[] = [
    [520, 60],
    [400, 40],
    [640, 40],
    [40, 350],
    [1000, 350],
    [130, 300],
    [910, 300],
    [520, 600],
    [440, 650],
    [610, 650],
    [-90, 330],
    [1130, 330],
  ];
  for (const [cx, cy] of centres) {
    const n = 8 + Math.floor(r() * 7);
    for (let i = 0; i < n; i++) {
      const x = cx + (r() - 0.5) * 150;
      const y = cy + (r() - 0.5) * 80;
      const [s, pine, h] = [0.85 + r() * 0.45, r() < 0.35, Math.floor(r() * 3)];
      const { a, b } = planAt(x, y);
      if (wild(a, b)) out.push({ x, y, s, pine, h });
    }
  }
  return out.sort((p, q) => p.y - q.y);
}

const Trees = ({ list }: { list: Growth[] }) => (
  <g pointerEvents="none">
    {list.map((t, i) => (
      <g key={i} transform={move([t.x, t.y])}>
        {t.pine ? <Pine s={t.s} /> : <Tree s={t.s} hue={t.h} />}
      </g>
    ))}
  </g>
);

/** The few trees inside the wall. */
const Garden = memo(function Garden({ at }: { at: P[] }) {
  return <Trees list={at.map(([a, b], i) => ({ x: ground(a, b)[0], y: ground(a, b)[1], s: 0.8 + (i % 3) * 0.1, pine: i % 4 === 2, h: i % 3 }))} />;
});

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
 * The land under the village: meadow, grass and flowers. It only changes with the season, so it is drawn once and
 * kept while time passes and the pointer moves over buildings.
 */
const Land = memo(function Land({ seed, season }: { seed: number; season: SeasonId }) {
  const { tufts, flowers } = useMemo(() => {
    const deco = rand(seed);
    const spots = (n: number) =>
      Array.from({ length: n }, () => ({ x: -150 + deco() * (W + 300), y: -60 + deco() * (H + 120), k: deco() })).filter(({ x, y }) => {
        const { a, b } = planAt(x, y);
        return Math.hypot(a, b) > WALL_R + 8 && !onMainStreet(a, b, 6);
      });
    return { tufts: spots(170), flowers: spots(70) };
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
          <stop offset="0%" stopColor="#b9a171" />
          <stop offset="75%" stopColor="#a69262" />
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
        <path key={i} d={`M${t.x},${t.y} l-2.5,-5 M${t.x},${t.y} v-7 M${t.x},${t.y} l2.5,-5`} stroke="#5f7d34" strokeWidth={1.1} opacity={0.7} />
      ))}
      {season !== 'winter' &&
        flowers.map((f, i) => (
          <circle key={i} cx={f.x} cy={f.y} r={1.6} fill={season === 'autumn' ? '#d9822b' : ['#f1e4a0', '#e9a0a0', '#d8d0f0'][Math.floor(f.k * 3)]} opacity={0.85} />
        ))}
      {/* the season on the land */}
      {GROUND_TINT[season] && (
        <rect x={-200} y={-120} width={W + 400} height={H + 240} fill={GROUND_TINT[season]!.fill} opacity={GROUND_TINT[season]!.opacity} pointerEvents="none" />
      )}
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

// What only changes with its level (or the season) keeps its drawing while time passes.
const WallArt = memo(WallRing);
const HomeArt = memo(Dwelling);
const BuildingArt = memo(function BuildingArt({ id, level, roof, banner }: { id: Plot; level: number; roof: Material; banner: string }) {
  return buildingArt(id, level, roof, banner).node;
});
const SiteArt = memo(function SiteArt({ kind, level, seed, roof }: { kind: ResourceKey; level: number; seed: number; roof: Material }) {
  if (kind === 'timber') return <Woodcutter level={level} seed={seed} roof={roof} />;
  if (kind === 'ore') return <IronMine level={level} />;
  return kind === 'clay' ? <ClayPit level={level} /> : <Farm level={level} roof={roof} />;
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
  const roofColor = CULTURES[village.owner === 'player' ? game.culture : (clan?.culture ?? 'norse')].roof;
  const roof = useMemo(() => roofMat(roofColor), [roofColor]);
  const banner = clan?.color ?? '#c0392b';
  const seed = village.x * 131 + village.y * 7;
  const season = seasonOf(game.time).id;
  const trees = useMemo(() => {
    const all = groves(seed);
    return { behind: all.filter((t) => t.y <= CY), before: all.filter((t) => t.y > CY) };
  }, [seed]);
  const hallLevel = village.buildings.hall;
  const homes = HOMES.slice(0, 1 + Math.floor(hallLevel / 1.7));
  const homeTier = tierOf(Math.max(1, hallLevel));

  const wallT: ConstructionTarget = { type: 'building', id: 'wall' };
  const wallSt = elementState(game, village, wallT, selected);
  const visible = (Object.keys(PLOTS) as Plot[]).flatMap((id) => {
    const target: ConstructionTarget = { type: 'building', id };
    const st = elementState(game, village, target, selected);
    if (st.level <= 0 && st.pending <= 0) return [];
    const art = st.level > 0 ? buildingArt(id, st.level, roof, banner) : null;
    const [w, d] = art ? [art.w, art.d] : [Math.min(50, PLOTS[id].w), Math.min(40, PLOTS[id].d)];
    return [{ id, target, st, art, w, d, slot: PLOTS[id], at: stand(PLOTS[id], d) }];
  });
  const roads = [...MAIN_ROADS, ...lanesFor([...visible.map((b) => b.slot), ...homes])];
  // From the back row to the front one, and along each row from the left: nothing covers what stands before it.
  const standing = [...visible.map((b) => ({ slot: b.slot, b })), ...homes.map((slot) => ({ slot, b: null }))].sort((p, q) => p.slot.front - q.slot.front || p.slot.a - q.slot.a);
  const wallHit = (front: boolean) => `M${CX - RX},${CY} A${RX},${RY} 0 0 ${front ? 0 : 1} ${CX + RX},${CY}`;
  const wall = (half: 'back' | 'front') => (
    <Clickable label={describe('Wall', wallSt)} selected={wallSt.selected} onSelect={() => onSelect(wallT)} className="wall-el" onHover={hoverAs('wall')}>
      <path d={wallHit(half === 'front')} className="hit wall-hit" />
      <WallArt level={wallSt.level} half={half} roof={roof} />
    </Clickable>
  );

  return (
    <Season.Provider value={season}>
      <svg
        className={showNames ? 'village-scene names' : 'village-scene'}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        overflow="visible"
        role="group"
        aria-label={`${village.name}: fields and buildings`}
      >
        <Land seed={seed} season={season} />
        <ellipse cx={CX} cy={CY} rx={RX} ry={RY} fill="url(#vs-yard)" />
        {YARD_IN_SEASON[season] && <ellipse cx={CX} cy={CY} rx={RX - 6} ry={RY - 3} fill={YARD_IN_SEASON[season]} opacity={0.42} />}
        <Roads roads={roads} season={season} />
        <Trees list={trees.behind} />

        {/* the resource sites */}
        {KINDS.map((kind) => {
          const target: ConstructionTarget = { type: 'field', kind };
          const st = elementState(game, village, target, selected);
          return (
            <Clickable key={kind} label={describe(FIELD_NAMES[kind], st)} selected={st.selected} onSelect={() => onSelect(target)} onHover={hoverAs(kind)}>
              <polygon points={SITES[kind].area} className="hit site-hit" />
              {st.selected && <SiteRing kind={kind} />}
              <g transform={`${move(ground(SITE_AT[kind].a, SITE_AT[kind].b))} scale(${SITE_SCALE})`}>
                <SiteArt kind={kind} level={st.level} seed={seed} roof={roof} />
              </g>
            </Clickable>
          );
        })}

        {wall('back')}
        <Garden at={GARDEN_BACK} />

        {/* shadows and selection lie on the ground, under everything that stands */}
        <g pointerEvents="none">
          {visible.map((b) => (
            <g key={b.id} transform={move(b.at)}>
              {b.art?.shadow}
              {b.st.selected && <polygon points={diamond(b.w + 8, b.d + 8)} className="sel-ring" />}
            </g>
          ))}
        </g>
        {standing.map(({ slot, b }) => {
          if (!b) {
            const i = HOMES.indexOf(slot);
            return (
              <g key={`home${i}`} transform={move(stand(slot, 20))} pointerEvents="none">
                <HomeArt t={homeTier} roof={roof} variant={i + (seed % 5)} />
              </g>
            );
          }
          const { id, target, st, art, w, d, at } = b;
          return (
            <Clickable key={id} label={describe(BUILDINGS[id].name, st)} selected={st.selected} onSelect={() => onSelect(target)} onHover={hoverAs(id)}>
              <g transform={move(at)}>
                <polygon points={diamond(w + 4, d + 4)} className="hit" />
                {art && <BuildingArt id={id} level={st.level} roof={roof} banner={banner} />}
                {st.pending > st.level && <Construction w={Math.min(w, 60)} d={Math.min(d, 40)} h={Math.min(art?.h ?? 30, 46)} />}
              </g>
            </Clickable>
          );
        })}
        <Garden at={GARDEN_FRONT} />

        {/* the front of the wall, over the buildings' feet */}
        {wall('front')}
        <Trees list={trees.before} />

        {season === 'winter' && <Snow seed={seed} />}
        {season === 'autumn' && <rect x={-200} y={-120} width={W + 400} height={H + 240} fill="#e0892b" opacity={0.08} pointerEvents="none" />}
        <rect x={-200} y={-120} width={W + 400} height={H + 240} fill="url(#vs-vignette)" pointerEvents="none" />

        {/* level shields and names on top, so nothing hides them */}
        <g aria-hidden="true">
          {KINDS.map((kind) => {
            const target: ConstructionTarget = { type: 'field', kind };
            return (
              <g key={kind} className="scene-el" onClick={() => onSelect(target)}>
                <Shield
                  at={ground(SITE_AT[kind].a + SITES[kind].badge[0], SITE_AT[kind].b + SITES[kind].badge[1])}
                  st={elementState(game, village, target, selected)}
                  name={FIELD_NAMES[kind]}
                  hot={hover === kind}
                />
              </g>
            );
          })}
          {visible.map(({ id, target, st, w, d, at }) => {
            // At the front corner, clear of the farm gate and of the small buildings' doors.
            const [x, y] = id === 'watchtower' ? iso(w / 2 + 8, 0) : id === 'cellar' ? iso(w / 2 + 5, d / 2 + 5) : iso(w / 2 - (id === 'warehouse' ? 24 : 5), d / 2 - 5);
            return (
              <g key={id} className="scene-el" onClick={() => onSelect(target)}>
                <Shield at={[at[0] + x, at[1] + y]} st={st} name={BUILDINGS[id].name} hot={hover === id} />
              </g>
            );
          })}
          {(wallSt.level > 0 || wallSt.pending > 0) && (
            <g className="scene-el" onClick={() => onSelect(wallT)}>
              <Shield at={[CX, CY + RY + 2]} st={wallSt} name="Wall" hot={hover === 'wall'} />
            </g>
          )}
        </g>
      </svg>
    </Season.Provider>
  );
}
