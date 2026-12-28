import { ABOUT_MAX, MOTTO_MAX, MOTTOS, OPENINGS, POST_IDS, TAG_MAX, TERMS, type PostId } from '../data/allianceTexts';
import { CULTURES } from '../data/cultures';
import { villagesOf } from './lookup';
import type { Alliance, AllianceEvent, GameState, Owner } from './types';

/*
 * What an alliance says and remembers: its tag, the page its leader writes, who holds which post, and a
 * chronicle of what happened to it. Clans of the computer write theirs from the leader's nature.
 */

/** Oldest entries of an alliance's chronicle drop out beyond this. */
const MAX_EVENTS = 80;

export function record(state: GameState, a: Alliance, e: Omit<AllianceEvent, 'at'>): void {
  a.history = [...a.history, { at: state.time, ...e }].slice(-MAX_EVENTS);
}

const hash = (s: string): number => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export const cleanTag = (tag: string): string => tag.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, TAG_MAX);

/** A short tag no other alliance uses: the name's initials, longer or numbered when taken. */
export function tagFor(state: GameState, name: string, except?: string): string {
  const taken = new Set(Object.values(state.alliances).filter((a) => a.id !== except).map((a) => a.tag));
  const words = name.split(/\s+/).filter((w) => w && !/^(of|the|and)$/i.test(w));
  const initials = cleanTag(words.map((w) => w[0]).join(''));
  const whole = cleanTag(words.join(''));
  const last = cleanTag((words.at(-1) ?? '').slice(1));
  const tries = [initials.length > 1 ? initials : '', cleanTag(initials + last.slice(0, 1)), cleanTag(initials + last), whole];
  for (const t of tries) if (t.length > 1 && !taken.has(t)) return t;
  const stem = (whole || 'A').slice(0, 2);
  for (let n = 2; ; n++) if (!taken.has(`${stem}${n}`)) return `${stem}${n}`;
}

/** A clan that leads writes the alliance's page in its own voice. The player's page is left to the player. */
export function writeCharter(state: GameState, a: Alliance): void {
  const lead = a.members[0];
  if (lead === 'player' || lead === 'barbarian') return;
  const t = state.tribes[lead];
  const h = hash(`${a.id}${t.name}`);
  const pick = <T>(list: readonly T[], n: number): T => list[Math.floor(h / n) % list.length];
  const facts = { chief: t.chieftain, folk: CULTURES[t.culture].name, seat: villagesOf(state, lead)[0]?.name ?? 'the old seat' };
  a.motto = pick(MOTTOS[t.personality], 1).slice(0, MOTTO_MAX);
  a.about = `${pick(OPENINGS[t.personality], 5)(facts)} ${pick(TERMS[t.personality], 17)}`.slice(0, ABOUT_MAX);
}

/** May this member hold a post? Leaders lead; the sworn hold none. */
export const mayHoldPost = (a: Alliance, o: Owner): boolean => a.members.indexOf(o) > 0 && !a.submitted.includes(o);

export const postOf = (a: Alliance, o: Owner): PostId | undefined => POST_IDS.find((p) => a.posts[p] === o);

/** Gives a post to a member (who then holds only that one), or leaves it empty. */
export function givePost(state: GameState, a: Alliance, post: PostId, to: Owner | undefined): void {
  if (a.posts[post] === to) return;
  for (const p of POST_IDS) if (p === post || (to && a.posts[p] === to)) delete a.posts[p];
  if (!to) return;
  a.posts[post] = to;
  record(state, a, { kind: 'post', who: to, post });
}
