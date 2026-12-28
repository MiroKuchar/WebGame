import { nextBuildAt } from './construction';
import type { GameState, Movement, Owner, Village, VillageId } from './types';

/*
 * Quick answers to the questions the engine asks thousands of times an hour: which villages does this owner
 * hold, which armies come from this village, which oases does it hold, who has which relic.
 *
 * While time passes (`withLookup`) the answers are kept, and thrown away when a village changes hands. At any
 * other moment (a screen, a test, an action) they are worked out afresh, so nobody has to keep them right.
 */

/** Things in the order of their moment: the earliest is always at hand (a binary heap). */
class Queue<T> {
  private at: number[] = [];
  private items: T[] = [];

  get nextAt(): number {
    return this.at.length ? this.at[0] : Infinity;
  }
  get next(): T {
    return this.items[0];
  }
  push(at: number, item: T): void {
    let i = this.at.length;
    for (; i > 0; ) {
      const up = (i - 1) >> 1;
      if (this.at[up] <= at) break;
      this.at[i] = this.at[up];
      this.items[i] = this.items[up];
      i = up;
    }
    this.at[i] = at;
    this.items[i] = item;
  }
  pop(): T {
    const first = this.items[0];
    const at = this.at.pop()!;
    const item = this.items.pop()!;
    const n = this.at.length;
    if (n) {
      let i = 0;
      for (;;) {
        let down = 2 * i + 1;
        if (down >= n) break;
        if (down + 1 < n && this.at[down + 1] < this.at[down]) down++;
        if (this.at[down] >= at) break;
        this.at[i] = this.at[down];
        this.items[i] = this.items[down];
        i = down;
      }
      this.at[i] = at;
      this.items[i] = item;
    }
    return first;
  }
}

interface Lookup {
  state: GameState;
  byOwner: Map<Owner, Village[]> | null;
  settled: Village[] | null;
  oases: Map<VillageId, Village[]> | null;
  /** Shrines never move, so this list lasts. */
  shrines: Village[];
  /** Armies by home, right for the first `counted` entries of `movements`. */
  byHome: Map<VillageId, Movement[]>;
  byTarget: Map<VillageId, Movement[]>;
  /** Everything on the road by the moment it arrives. Entries taken off the road stay until they come up. */
  arrivals: Queue<Movement>;
  taken: Set<Movement>;
  movements: Movement[];
  counted: number;
  /** When each village's next build is done. An entry is out of date when the village says otherwise. */
  builds: Queue<Village> | null;
  grid: Grid | null;
}

/** Where every village stands, by square of the land, and who is near whom. Villages never move, so it is kept from step to step. */
interface Grid {
  ids: readonly VillageId[];
  xs: number[];
  ys: number[];
  cols: number;
  cells: (number[] | undefined)[];
  /** Places in the order of the land near each village, by range. */
  near: Map<number, (number[] | undefined)[]>;
  /** The place of each village in the order of the land. */
  place: Map<VillageId, number>;
}
const CELL = 10;

let active: Lookup | null = null;
const none: readonly never[] = [];

const shrinesIn = (state: GameState): Village[] => {
  const out: Village[] = [];
  for (const id of state.villageOrder) if (state.villages[id].relic) out.push(state.villages[id]);
  return out;
};

/** Runs `fn`, during which only the engine changes `state`, with the answers kept. */
export function withLookup<T>(state: GameState, fn: () => T): T {
  const before = active;
  active = { state, byOwner: null, settled: null, oases: null, shrines: shrinesIn(state), byHome: new Map(), byTarget: new Map(), arrivals: new Queue(), taken: new Set(), builds: null, movements: state.movements, counted: 0, grid: null };
  try {
    return fn();
  } finally {
    active = before;
  }
}

/** A village changed hands, or an oasis its holder. */
export function villagesChanged(state: GameState): void {
  if (active?.state !== state) return;
  active.byOwner = null;
  active.settled = null;
  active.oases = null;
}

/** A new village stands in the land. */
export function landChanged(state: GameState): void {
  villagesChanged(state);
  if (active?.state === state) active.grid = null;
}

/** An owner's villages, in the order of the land. */
export function villagesOf(state: GameState, owner: Owner): readonly Village[] {
  if (active?.state !== state) {
    const out: Village[] = [];
    for (const id of state.villageOrder) if (state.villages[id].owner === owner) out.push(state.villages[id]);
    return out;
  }
  if (!active.byOwner) {
    active.byOwner = new Map();
    for (const id of state.villageOrder) {
      const v = state.villages[id];
      const list = active.byOwner.get(v.owner);
      if (list) list.push(v);
      else active.byOwner.set(v.owner, [v]);
    }
  }
  return active.byOwner.get(owner) ?? none;
}

/** Every village of the player and the clans: the only ones that build and train. */
export function settledVillages(state: GameState): readonly Village[] {
  if (active?.state === state && active.settled) return active.settled;
  const out: Village[] = [];
  for (const id of state.villageOrder) if (state.villages[id].owner !== 'barbarian') out.push(state.villages[id]);
  if (active?.state === state) active.settled = out;
  return out;
}

/** The oases a village holds. */
export function oasesHeldBy(state: GameState, villageId: VillageId): readonly Village[] {
  if (active?.state !== state) {
    const out: Village[] = [];
    for (const id of state.villageOrder) if (state.villages[id].oasis?.holder === villageId) out.push(state.villages[id]);
    return out;
  }
  if (!active.oases) {
    active.oases = new Map();
    for (const id of state.villageOrder) {
      const holder = state.villages[id].oasis?.holder;
      if (!holder) continue;
      const list = active.oases.get(holder);
      if (list) list.push(state.villages[id]);
      else active.oases.set(holder, [state.villages[id]]);
    }
  }
  return active.oases.get(villageId) ?? none;
}

let lastGrid: Grid | null = null;

/** Is this still the same land? (Another game, or a test that moved a village, is not.) */
function sameLand(g: Grid, state: GameState): boolean {
  const ids = state.villageOrder;
  if (g.ids.length !== ids.length) return false;
  for (let i = 0; i < ids.length; i++) {
    const v = state.villages[ids[i]];
    if (g.ids[i] !== ids[i] || g.xs[i] !== v.x || g.ys[i] !== v.y) return false;
  }
  return true;
}

function gridOf(state: GameState): Grid {
  if (lastGrid && sameLand(lastGrid, state)) return lastGrid;
  const cols = Math.ceil(state.world.width / CELL);
  const g: Grid = { ids: [...state.villageOrder], xs: [], ys: [], cols, cells: [], near: new Map(), place: new Map() };
  g.ids.forEach((id, i) => {
    const v = state.villages[id];
    g.xs.push(v.x);
    g.ys.push(v.y);
    g.place.set(id, i);
    (g.cells[Math.floor(v.y / CELL) * cols + Math.floor(v.x / CELL)] ??= []).push(i);
  });
  return (lastGrid = g);
}

/** Places in the order of the land within `range` of a village (itself included). */
function nearPlace(g: Grid, i: number, range: number): readonly number[] {
  let lists = g.near.get(range);
  if (!lists) g.near.set(range, (lists = []));
  const known = lists[i];
  if (known) return known;
  const [x, y] = [g.xs[i], g.ys[i]];
  const out: number[] = [];
  const x1 = Math.min(g.cols - 1, Math.floor((x + range) / CELL));
  for (let cy = Math.max(0, Math.floor((y - range) / CELL)); cy <= Math.floor((y + range) / CELL); cy++) {
    for (let cx = Math.max(0, Math.floor((x - range) / CELL)); cx <= x1; cx++) {
      for (const k of g.cells[cy * g.cols + cx] ?? none) {
        if ((g.xs[k] - x) * (g.xs[k] - x) + (g.ys[k] - y) * (g.ys[k] - y) <= range * range) out.push(k);
      }
    }
  }
  return (lists[i] = out.sort((a, b) => a - b));
}

/** Every village, camp, shrine and oasis within `range` tiles of any of these villages (themselves included), in the order of the land. */
export function villagesNear(state: GameState, from: readonly Village[], range: number): Village[] {
  const g = active?.state === state ? (active.grid ??= gridOf(state)) : gridOf(state);
  const at = (i: number) => state.villages[g.ids[i]];
  if (from.length === 1) return nearPlace(g, g.place.get(from[0].id)!, range).map(at);
  const found = new Set<number>();
  for (const v of from) for (const i of nearPlace(g, g.place.get(v.id)!, range)) found.add(i);
  return [...found].sort((a, b) => a - b).map(at);
}

/** The relic shrines, whoever holds them. */
export const shrinesOf = (state: GameState): readonly Village[] => (active?.state === state ? active.shrines : shrinesIn(state));

const addTo = (map: Map<VillageId, Movement[]>, id: VillageId, m: Movement): void => {
  const list = map.get(id);
  if (list) list.push(m);
  else map.set(id, [m]);
};

/** Takes note of what has set out since the last look. */
function countMovements(look: Lookup, state: GameState): void {
  if (look.movements !== state.movements || look.counted > state.movements.length) {
    look.movements = state.movements;
    look.byHome.clear();
    look.byTarget.clear();
    look.arrivals = new Queue();
    look.taken.clear();
    look.counted = 0;
  }
  for (; look.counted < state.movements.length; look.counted++) {
    const m = state.movements[look.counted];
    addTo(look.byHome, m.homeId, m);
    addTo(look.byTarget, m.toId, m);
    look.arrivals.push(m.arriveAt, m);
  }
}

/** Everything on the road that belongs to a village: armies, scouts, merchants, on the way out or back. */
export function marchesFrom(state: GameState, homeId: VillageId): readonly Movement[] {
  if (active?.state !== state) return state.movements.filter((m) => m.homeId === homeId);
  countMovements(active, state);
  return active.byHome.get(homeId) ?? none;
}

/** Everything on the road to a village, its own returning troops and carts included. */
export function marchesTo(state: GameState, toId: VillageId): readonly Movement[] {
  if (active?.state !== state) return state.movements.filter((m) => m.toId === toId);
  countMovements(active, state);
  return active.byTarget.get(toId) ?? none;
}

/** Takes one movement off the road. */
export function takeMovement(state: GameState, m: Movement): void {
  if (active?.state === state) countMovements(active, state);
  const i = state.movements.indexOf(m);
  if (i < 0) return;
  if (active?.state === state) {
    for (const list of [active.byHome.get(m.homeId)!, active.byTarget.get(m.toId)!]) list.splice(list.indexOf(m), 1);
    active.taken.add(m);
    active.counted--;
  }
  state.movements.splice(i, 1);
}

/** The moment the next army, scout or merchant arrives anywhere. */
export function nextArrivalAt(state: GameState): number {
  if (active?.state !== state) return state.movements.reduce((t, m) => Math.min(t, m.arriveAt), Infinity);
  countMovements(active, state);
  const q = active.arrivals;
  while (q.nextAt < Infinity && active.taken.has(q.next)) active.taken.delete(q.pop());
  return q.nextAt;
}

/** Everything that has arrived by `time`, in no particular order. It is still on the road until taken off it. */
export function arrivalsBy(state: GameState, time: number): Movement[] {
  if (active?.state !== state) return state.movements.filter((m) => m.arriveAt <= time);
  const out: Movement[] = [];
  while (nextArrivalAt(state) <= time) out.push(active.arrivals.pop());
  return out;
}

/** The same movement as it is now on the road (a capture gives armies a new home), or undefined if it is gone. */
export function onTheRoad(state: GameState, m: Movement): Movement | undefined {
  return state.movements.includes(m) ? m : state.movements.find((x) => x.id === m.id);
}

/** Notes when a village's next build is done, after its queue changed. */
export function buildsChanged(state: GameState, v: Village): void {
  if (active?.state !== state || !active.builds) return;
  const at = nextBuildAt(v);
  if (at < Infinity) active.builds.push(at, v);
}

/** Many queues changed at once: look at them all again. */
export function allBuildsChanged(state: GameState): void {
  if (active?.state === state) active.builds = null;
}

function builds(look: Lookup, state: GameState): Queue<Village> {
  if (!look.builds) {
    look.builds = new Queue();
    for (const v of settledVillages(state)) if (v.queue.length) buildsChanged(state, v);
  }
  while (look.builds.nextAt < Infinity && nextBuildAt(look.builds.next) !== look.builds.nextAt) look.builds.pop();
  return look.builds;
}

/** The moment the next build is done anywhere. */
export function nextBuildDoneAt(state: GameState): number {
  if (active?.state === state) return builds(active, state).nextAt;
  return settledVillages(state).reduce((t, v) => Math.min(t, nextBuildAt(v)), Infinity);
}

/** Villages with a build done by `time`, in the order of the land. */
export function villagesBuiltBy(state: GameState, time: number): Village[] {
  if (active?.state !== state) return settledVillages(state).filter((v) => nextBuildAt(v) <= time);
  const out = new Set<Village>();
  while (builds(active, state).nextAt <= time) out.add(active.builds!.pop());
  if (out.size < 2) return [...out];
  return settledVillages(state).filter((v) => out.has(v));
}
