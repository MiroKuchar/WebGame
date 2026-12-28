import type { GameEvent, GameState, TribeId } from './types';

/**
 * The way to the engine. The rules are written in Rust (engine/src) and run as WebAssembly; the world lives
 * there. The screens keep a copy of it, a plain GameState, which the engine keeps up to date: after every
 * change it says what is different, and only that is replaced. What the screens ask about that copy, the
 * engine answers from its own world.
 */

interface Machine extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  /** Makes room for a text of this many bytes and says where. */
  room(bytes: number): number;
  /** Handles the request in that room: its name (this many bytes), then what it is about. */
  request(name: number): number;
  /** Where the answer is. */
  result(): number;
  /** After a crash: how long its last words are. */
  fault(): number;
}

let program: WebAssembly.Module | undefined;
let machine: Machine | undefined;
/** The copy that agrees with the engine's world. */
let current: GameState | undefined;
/**
 * Answers by question, kept with the state they are about. For a moment after every change the screens still
 * ask about the state before it: what they asked then is answered from here, without bringing it back.
 */
const answered = new WeakMap<GameState, Map<string, unknown>>();
/**
 * In tests, states are changed by hand between questions, so the engine reads the state anew every time.
 * The game never does that: there, a state that is the current copy is known to be unchanged.
 */
let careful = false;
export const readAnew = (always: boolean): void => {
  careful = always;
};

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Makes the engine ready. Call once, before anything else. */
export async function startEngine(code: Response | Promise<Response> | BufferSource): Promise<void> {
  if (code instanceof Promise || (typeof Response !== 'undefined' && code instanceof Response)) {
    const response = await code;
    if (!response.ok) throw new Error(`The engine could not be loaded (${response.status})`);
    program = await WebAssembly.compile(await response.arrayBuffer());
  } else program = await WebAssembly.compile(code as BufferSource);
  machine = (await WebAssembly.instantiate(program)).exports as Machine;
}

function restart(): Machine {
  if (!program) throw new Error('The engine is not loaded yet');
  current = undefined;
  return (machine = new WebAssembly.Instance(program).exports as Machine);
}

const read = (m: Machine, bytes: number): string => decoder.decode(new Uint8Array(m.memory.buffer, m.result(), bytes));

/** A refusal in the engine's words. */
class Refusal extends Error {}

function send(name: string, args: string): string {
  const m = machine ?? restart();
  const text = encoder.encode(name + args);
  try {
    // Making room may move the engine's memory, so look at it only afterwards.
    const at = m.room(text.length);
    new Uint8Array(m.memory.buffer, at, text.length).set(text);
    const size = m.request(name.length);
    if (size < 0) throw new Refusal(read(m, -size - 1));
    return read(m, size);
  } catch (e) {
    if (e instanceof Refusal) throw e;
    // The engine stopped in the middle of something: start it afresh. The next question brings the world back.
    const words = e instanceof WebAssembly.RuntimeError ? read(m, m.fault()) : '';
    restart();
    throw new Error(`The engine stopped at “${name}”: ${words || String(e)}`, { cause: e });
  }
}

/** What a question is about, as the engine reads it. */
const about = (args: unknown[]): string => (args.length ? JSON.stringify(args) : 'null');
const parse = (text: string): unknown => (text ? JSON.parse(text) : undefined);

/** Sees to it that the engine's world is this one. */
function open(state: GameState): void {
  if (state === current && !careful) return;
  if (send('open', JSON.stringify(state)) !== 'true') throw new Error('The engine cannot play this world');
  current = state;
}

/** Tells the engine that somebody changed this state by hand (scripts do), so that it looks at it anew. */
export function edited(state: GameState): void {
  if (state === current) current = undefined;
  answered.delete(state);
}

// ---------- questions ----------

/** Answers to rules that need no world. They never change. */
const rules = new Map<string, unknown>();
const MAX_RULES = 5000;

/** A rule that needs no world: what a level costs, how a battle would go. */
export function rule<T>(name: string, ...args: unknown[]): T {
  const text = about(args);
  const key = name + text;
  if (!rules.has(key)) {
    if (rules.size >= MAX_RULES) rules.clear();
    rules.set(key, parse(send(name, text)));
  }
  return rules.get(key) as T;
}

/** A rule that turns on chance: asked anew every time. */
export const toss = <T>(name: string, ...args: unknown[]): T => parse(send(name, about(args))) as T;

/** A question about a world. The answer is remembered until the world changes; do not change it. */
export function ask<T>(state: GameState, name: string, ...args: unknown[]): T {
  let answers = answered.get(state);
  if (!answers || careful) answered.set(state, (answers = new Map()));
  const text = about(args);
  const key = name + text;
  if (!answers.has(key)) {
    open(state);
    answers.set(key, parse(send(name, text)));
  }
  return answers.get(key) as T;
}

// ---------- changes ----------

type Pieces = (object | [from: number, count: number])[];

/** What the engine says has changed. */
interface Changes {
  parts: Partial<GameState>;
  world?: Partial<GameState['world']>;
  /** By name: what is different about each (null: there is none any more), or all of a new one. */
  villages?: Record<string, object>;
  tribes?: Record<string, { ai?: object | null }>;
  /** null: no longer known. */
  intel?: Record<string, GameState['intel'][string] | null>;
  movements?: Pieces;
  reports?: Pieces;
  log?: Pieces;
  worldHistory?: Pieces;
  clanHistory?: Record<string, Pieces>;
}

/** A list put together from pieces of the old one and new records. */
function assemble<T>(old: readonly T[] | undefined, pieces: Pieces): T[] {
  const out: T[] = [];
  for (const p of pieces) {
    if (!Array.isArray(p)) out.push(p as T);
    else for (let i = p[0]; i < p[0] + p[1]; i++) out.push(old![i]);
  }
  return out;
}

/** A record with some fields changed. */
function amended<T extends object>(old: T | undefined, fields: object): T {
  const next = { ...old, ...fields } as T;
  for (const k in fields) if (next[k as unknown as keyof T] === null) delete next[k as unknown as keyof T];
  return next;
}

/** The state after the changes. Everything that did not change is shared with the old one. */
function changed(old: GameState, c: Changes): GameState {
  const next = amended(old, c.parts);
  if (c.world) next.world = { ...old.world, ...c.world };
  if (c.villages) {
    next.villages = { ...old.villages };
    for (const id in c.villages) next.villages[id] = amended(old.villages[id], c.villages[id]);
  }
  if (c.tribes) {
    next.tribes = { ...old.tribes };
    for (const key in c.tribes) {
      const id = key as TribeId;
      const { ai, ...rest } = c.tribes[id];
      next.tribes[id] = amended(old.tribes[id], ai ? { ...rest, ai: amended(old.tribes[id]?.ai, ai) } : c.tribes[id]);
    }
  }
  if (c.intel) {
    next.intel = { ...old.intel } as GameState['intel'];
    for (const [id, seen] of Object.entries(c.intel)) {
      if (seen) next.intel[id] = seen;
      else delete next.intel[id];
    }
  }
  if (c.movements) next.movements = assemble(old.movements, c.movements);
  if (c.reports) next.reports = assemble(old.reports, c.reports);
  if (c.log) next.log = assemble(old.log, c.log);
  if (c.worldHistory) next.worldHistory = assemble(old.worldHistory, c.worldHistory);
  if (c.clanHistory) {
    next.clanHistory = { ...old.clanHistory };
    for (const [id, pieces] of Object.entries(c.clanHistory)) next.clanHistory[id as TribeId] = assemble(old.clanHistory?.[id as TribeId], pieces);
  }
  return next;
}

/** A new world. */
export function create(options: object): GameState {
  const state = JSON.parse(send('new', JSON.stringify(options))) as GameState;
  current = state;
  return state;
}

/** A saved world in today's form, or null when it is not one this engine can play. */
export function reopen(save: unknown): GameState | null {
  try {
    if (send('open', JSON.stringify(save)) !== 'true') return null;
  } catch (e) {
    if (e instanceof Refusal) return null;
    throw e;
  }
  return (current = JSON.parse(send('save', '')) as GameState);
}

/** Does something in the world: the new state, or why not. The old state stays as it was. */
export function act(state: GameState, action: object): { ok: true; state: GameState } | { ok: false; error: string } {
  open(state);
  try {
    const changes = JSON.parse(send('act', JSON.stringify(action))) as Changes;
    return { ok: true, state: (current = changed(state, changes)) };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, error: e.message };
    throw e;
  }
}

/** Fills a list anew. The records in it stay the objects they were. */
const refill = <T>(list: T[], now: readonly T[]): void => {
  list.length = 0;
  for (const x of now) list.push(x);
};

/** Makes `target` equal to `now` without replacing any object or list in it. */
function become(target: Record<string, unknown>, now: Record<string, unknown>): void {
  for (const k of Object.keys(target)) if (!(k in now)) delete target[k];
  for (const k of Object.keys(now)) {
    const a = target[k];
    const b = now[k];
    if (a === b) continue;
    if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
      if (Array.isArray(a)) a.length = (b as unknown[]).length;
      become(a as Record<string, unknown>, b as Record<string, unknown>);
    } else target[k] = b;
  }
}

/**
 * A single step of the engine, for tests and scripts: it changes the given state itself. What happened is
 * added to `events`, and `rng` moves on as the step drew from it.
 */
export function drill<T>(state: GameState, name: string, args: unknown[], events?: GameEvent[], rng?: { state: number }): T {
  open(state);
  const [said, happened, chance] = JSON.parse(send(name, about(args))) as [T, GameEvent[], number];
  const now = changed(state, JSON.parse(send('changes', '')) as Changes);
  for (const k of ['movements', 'reports', 'log', 'worldHistory'] as const) {
    if (now[k] && state[k] && now[k] !== state[k]) refill(state[k] as object[], now[k]);
    now[k] = (state[k] ?? now[k]) as never;
  }
  for (const [id, points] of Object.entries(now.clanHistory ?? {})) {
    const mine = state.clanHistory?.[id as TribeId];
    if (mine && points && mine !== points) refill(mine, points);
    if (mine) now.clanHistory![id as TribeId] = mine;
  }
  become(state as unknown as Record<string, unknown>, now as unknown as Record<string, unknown>);
  current = state;
  answered.delete(state);
  events?.push(...happened);
  if (rng) rng.state = chance;
  return said;
}
