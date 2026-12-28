import { whenText } from './calendar';
import { membersOf, sideStandings, villagesToRule } from './alliance';
import { totalUnits } from './army';
import { ownerName } from './diplomacy';
import { type AllianceId, type BattleReport, type ClanPhase, type GameState, type Owner, reportClass, type Side, type VillageId } from './types';
import { sideRelics } from './realm';
import { population } from './village';
import { RELICS, RELIC_HOLD_HOURS, RELICS_TO_WIN } from '../data/relics';
import { levelForPeople, levelName } from '../data/villageLevels';
import { DOMINION_HOLD_HOURS, DOMINION_SHARE } from '../data/alliances';

/** What clans do when they enter a phase. */
const PHASE_NEWS: Record<ClanPhase, string> = {
  opening: 'tend their fields',
  farming: 'send out their first raiders to live off the barbarians',
  buildup: 'gather an attack army',
  expansion: 'train Nobles and look for land to take',
};

export type NewsKind = 'phase' | 'grow' | 'capture' | 'battle' | 'march' | 'pact' | 'pactEnd' | 'alliance' | 'war' | 'fallen' | 'race' | 'victory';

/** A piece of a news line: plain words, or a clan or village to link to. */
export type NewsPart = string | { clan: Side } | { village: VillageId };

/** One line of world news, for watching a world of clans. */
export interface NewsItem {
  id: string;
  /** Game hour. */
  at: number;
  kind: NewsKind;
  parts: NewsPart[];
  /** The clans it is about (for filtering by the followed clan). */
  owners: Owner[];
  /** Where it happened, if anywhere in particular. */
  villageId?: VillageId;
  /** Where the army came from. */
  fromId?: VillageId;
  /** An army still on its way, and when it lands. */
  arriveAt?: number;
  /** The battle behind it. */
  reportId?: string;
  /** Items with the same key within GROUP_HOURS are told as one story. */
  group?: string;
  /** The story's line when `n` items share it. */
  many?: (n: number) => NewsPart[];
}

/** One or more news items told together, newest item first. */
export interface NewsStory {
  id: string;
  at: number;
  kind: NewsKind;
  parts: NewsPart[];
  items: NewsItem[];
}

/** The filters of the news list. */
export const NEWS_TOPICS = ['all', 'war', 'land', 'pacts', 'relics', 'clans'] as const;
export type NewsTopic = (typeof NEWS_TOPICS)[number];
const TOPIC: Record<NewsKind, NewsTopic> = {
  battle: 'war',
  march: 'war',
  capture: 'land',
  fallen: 'land',
  pact: 'pacts',
  pactEnd: 'pacts',
  alliance: 'pacts',
  war: 'war',
  race: 'relics',
  victory: 'relics',
  phase: 'clans',
  grow: 'clans',
};
export const topicOf = (kind: NewsKind): NewsTopic => TOPIC[kind];

/** How far apart (game hours) two items of one story may be. */
const GROUP_HOURS: Partial<Record<NewsKind, number>> = { phase: 24, grow: 24, march: 6, battle: 6 };
/** Villages make the news from this size level on. */
const GROW_NEWS_LEVEL = 4;

/** Joins items that tell the same thing (ten clans that start raiding, the waves of one strike) into stories, newest first. */
export function newsStories(items: NewsItem[]): NewsStory[] {
  const out: NewsItem[][] = [];
  const open = new Map<string, NewsItem[]>();
  for (const n of items) {
    const g = n.group ? open.get(n.group) : undefined;
    if (g && n.at - g[0].at <= (GROUP_HOURS[n.kind] ?? 0)) g.push(n);
    else {
      const list = [n];
      out.push(list);
      if (n.group) open.set(n.group, list);
    }
  }
  return out
    .map((g) => {
      const last = g[g.length - 1];
      return { id: g[0].id, at: last.at, kind: last.kind, parts: g.length > 1 && last.many ? last.many(g.length) : last.parts, items: g.toReversed() };
    })
    .toReversed()
    .sort((a, b) => b.at - a.at);
}

/** The line as plain words. */
export const newsText = (game: GameState, parts: NewsPart[]): string =>
  parts.map((p) => (typeof p === 'string' ? p : 'clan' in p ? ownerName(game, p.clan) : (game.villages[p.village]?.name ?? 'a ruined village'))).join('');

const pactKey = (a: Owner, b: Owner) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const count = (n: number) => (n ? String(n) : 'none');

/**
 * What changed in the world over a while: clans that enter a new phase, villages that grow into towns, captures, armies marching on
 * clans and shrines and how their battles end, pacts made and ended, clans that fell, and the relic race. Compares two states, so the
 * engine keeps no extra records.
 */
export function worldNews(before: GameState, after: GameState): NewsItem[] {
  const out: NewsItem[] = [];
  const at = after.time;
  const add = (n: Omit<NewsItem, 'id' | 'at'>, when = at) => out.push({ id: `${when.toFixed(3)}-${n.kind}-${n.owners.join('-')}-${n.villageId ?? ''}-${out.length}`, at: when, ...n });
  /** A clan, or the guardians of a shrine when the wild itself attacks. */
  const who = (o: Owner): NewsPart => (o === 'barbarian' ? 'The guardians' : { clan: o });
  /** "Norse of Askdal at Tornfjord", or "the shrine Stone Chapel". */
  const place = (id: VillageId, owner: Owner = after.villages[id].owner): NewsPart[] => (owner === 'barbarian' ? ['the shrine ', { village: id }] : [{ clan: owner }, ' at ', { village: id }]);

  for (const id of after.tribeOrder) {
    const phase = after.tribes[id].ai?.phase;
    if (phase && phase !== (before.tribes[id]?.ai?.phase ?? 'opening')) {
      const capital = after.villageOrder.find((v) => after.villages[v].owner === id);
      add({
        kind: 'phase',
        parts: [{ clan: id }, ` ${PHASE_NEWS[phase]}.`],
        owners: [id],
        villageId: capital,
        group: `phase:${phase}`,
        many: (n) => [`${n} clans ${PHASE_NEWS[phase]}.`],
      });
    }
  }

  // Villages that grew into something bigger.
  for (const id of after.villageOrder) {
    const v = after.villages[id];
    const was = before.villages[id];
    if (!was || v.owner === 'barbarian' || was.owner !== v.owner || v.oasis || v.relic) continue;
    const level = levelForPeople(population(v));
    if (level < GROW_NEWS_LEVEL || level <= levelForPeople(population(was))) continue;
    const name = levelName(level).toLowerCase();
    add({
      kind: 'grow',
      parts: [{ village: id }, ' of ', { clan: v.owner }, ` has grown into a ${name}.`],
      owners: [v.owner],
      villageId: id,
      group: `grow:${level}`,
      many: (n) => [`${n} villages have grown into ${name === 'city' ? 'cities' : `${name}s`}.`],
    });
  }

  // How the strikes on clans and shrines ended. Reports are kept in order, the newest last.
  const lastSeen = before.reports.at(-1)?.id;
  const fought: BattleReport[] = [];
  for (let i = after.reports.length - 1; i >= 0 && after.reports[i].id !== lastSeen; i--) {
    const r = after.reports[i];
    if (r.kind === 'battle' && reportClass(r) === 'war' && r.at > before.time) fought.unshift(r);
  }
  const capturedBy = new Map(fought.filter((r) => r.captured).map((r) => [r.defenderVillageId, r]));
  for (const r of fought) {
    const target = after.villages[r.defenderVillageId];
    if (r.captured || !target || !after.villages[r.attackerVillageId] || (r.defenderOwner === 'barbarian' && !target.relic)) continue;
    const where = place(target.id, r.defenderOwner);
    const cost = `, losing ${count(totalUnits(r.attackerLosses))} of ${totalUnits(r.attackerTroops)} and killing ${count(totalUnits(r.defenderLosses))}.`;
    add(
      {
        kind: 'battle',
        parts: [who(r.attackerOwner), r.attackerWon ? ' beat ' : ' were thrown back by ', ...where, cost],
        owners: [r.attackerOwner, r.defenderOwner],
        villageId: target.id,
        fromId: r.attackerVillageId,
        reportId: r.id,
        group: `battle:${r.attackerOwner}:${target.id}`,
        many: (n) => [who(r.attackerOwner), ' struck ', ...where, ` ${n} times.`],
      },
      r.at,
    );
  }

  // Villages that changed hands.
  for (const id of after.villageOrder) {
    const was = before.villages[id]?.owner;
    const v = after.villages[id];
    if (!was || was === v.owner) continue;
    const r = capturedBy.get(id);
    add({
      kind: 'capture',
      parts: v.owner === 'barbarian' ? ['The guardians drove ', { clan: was }, ' out of ', { village: id }, '.'] : [
        { clan: v.owner },
        ' took ',
        { village: id },
        ...(was === 'barbarian' ? (v.relic ? [] : [' (a barbarian village)']) : [' from ', { clan: was }]),
        ...(v.relic ? [`, and with it the ${RELICS[v.relic].name}`] : []),
        '.',
      ],
      owners: [v.owner, was],
      villageId: id,
      fromId: r?.attackerVillageId,
      reportId: r?.id,
    });
  }

  // Assaults set out on a clan's village or a relic shrine.
  const known = new Set(before.movements.map((m) => m.id));
  for (const m of after.movements) {
    if (known.has(m.id) || m.kind !== 'assault') continue;
    const home = after.villages[m.homeId];
    const target = after.villages[m.toId];
    if (!home || !target || (target.owner === 'barbarian' && !target.relic)) continue;
    add({
      kind: 'march',
      parts: [who(home.owner), ' march on ', ...place(target.id), m.troops.noble > 0 ? ' with Nobles.' : '.'],
      owners: [home.owner, target.owner],
      villageId: target.id,
      fromId: home.id,
      arriveAt: m.arriveAt,
      group: `march:${home.owner}:${target.id}`,
      many: (n) => [who(home.owner), ' march on ', ...place(target.id), ` with ${n} armies.`],
    });
  }

  // Pacts.
  const had = new Map(before.pacts.map((p) => [pactKey(p.a, p.b), p]));
  const has = new Map(after.pacts.map((p) => [pactKey(p.a, p.b), p]));
  for (const [k, p] of has) {
    if (!had.has(k)) add({ kind: 'pact', parts: [{ clan: p.a }, ' and ', { clan: p.b }, ` swore a pact until ${whenText(p.until)}.`], owners: [p.a, p.b] });
  }
  for (const [k, p] of had) {
    const gone = (o: Owner) => o !== 'player' && o !== 'barbarian' && after.tribes[o]?.fallen !== undefined;
    if (!has.has(k) && !gone(p.a) && !gone(p.b)) add({ kind: 'pactEnd', parts: ['The pact between ', { clan: p.a }, ' and ', { clan: p.b }, ' has ended.'], owners: [p.a, p.b] });
  }

  // Clans that fell.
  for (const id of after.tribeOrder) {
    const t = after.tribes[id];
    if ((t.restarts ?? 0) > (before.tribes[id]?.restarts ?? 0)) {
      const v = after.villageOrder.findLast((x) => after.villages[x].owner === id);
      add({ kind: 'fallen', parts: [{ clan: id }, ' lost their last village', ...(v ? [' and start again at ', { village: v }] : []), '.'], owners: [id], villageId: v });
    }
    if (after.tribes[id].fallen !== undefined && before.tribes[id]?.fallen === undefined) add({ kind: 'fallen', parts: [{ clan: id }, ' are no more: their last village has fallen.'], owners: [id] });
  }

  // Alliances founded, joined and dissolved, and the wars they choose.
  for (const a of Object.values(after.alliances)) {
    const was = before.alliances[a.id];
    const joined = a.members.filter((o) => !was?.members.includes(o));
    if (!was) add({ kind: 'alliance', parts: [{ clan: a.id }, ' was founded by ', { clan: joined[0] }, ...(joined.length === 2 ? [' and ', { clan: joined[1] }] : joined.length > 2 ? [` and ${joined.length - 1} more clans`] : []), '.'], owners: joined });
    else {
      for (const o of joined) {
        add({
          kind: 'alliance',
          parts: [{ clan: o }, a.submitted.includes(o) ? ' submitted to ' : ' joined ', { clan: a.id }, '.'],
          owners: [o],
          group: `alliance:${a.id}:${a.submitted.includes(o)}`,
          many: (n) => [`${n} clans ${a.submitted.includes(o) ? 'submitted to' : 'joined'} `, { clan: a.id }, '.'],
        });
      }
    }
    if (a.target && a.target !== was?.target) add({ kind: 'war', parts: [{ clan: a.id }, ' went to war with ', { clan: a.target }, '.'], owners: [...a.members, ...membersOf(after, a.target)] });
  }
  for (const id of Object.keys(before.alliances) as AllianceId[]) {
    if (!after.alliances[id]) add({ kind: 'alliance', parts: [`${before.alliances[id].name} is no more.`], owners: before.alliances[id].members });
  }

  // Both races, and how the world was won.
  for (const [key, what, hours] of [
    ['relicRace', `${RELICS_TO_WIN} relics`, RELIC_HOLD_HOURS],
    ['dominion', `${Math.round(100 * DOMINION_SHARE)}% of all villages`, DOMINION_HOLD_HOURS],
  ] as const) {
    const now = after[key]?.side;
    const was = before[key]?.side;
    if (now !== was) {
      if (now) add({ kind: 'race', parts: [{ clan: now }, ` hold ${what}: ${hours} hours and they rule the land.`], owners: [...membersOf(after, now)] });
      else add({ kind: 'race', parts: [ownerName(before, was!), ` no longer hold ${what}. The race is open again.`], owners: [...membersOf(before, was!)] });
    }
  }
  if (after.outcome?.by && !before.outcome) {
    const land = after.outcome.kind === 'dominion' || after.outcome.kind === 'dominionLoss';
    add({
      kind: 'victory',
      parts: [{ clan: after.outcome.by }, ` have won: they held ${land ? `${Math.round(100 * DOMINION_SHARE)}% of all villages for ${DOMINION_HOLD_HOURS}` : `${RELICS_TO_WIN} relics for ${RELIC_HOLD_HOURS}`} hours.`],
      owners: [...membersOf(after, after.outcome.by)],
    });
  }
  return out;
}

/** How near the strongest sides are to winning, for whoever walks into a world that has been going on. The leader comes last: the newest line. */
export function raceNews(state: GameState): NewsItem[] {
  const { total, sides } = sideStandings(state);
  const line = (side: Side, place: number, villages: number): NewsPart[] => {
    const relics = sideRelics(state, side).length;
    const relicText = relics ? ` and ${relics} of the ${RELICS_TO_WIN} relics` : '';
    return place ? [{ clan: side }, ` hold ${villages} villages${relicText}.`] : [{ clan: side }, ` lead: ${villages} of the ${villagesToRule(total)} villages it takes to rule the land${relicText ? `,${relicText}` : ''}.`];
  };
  return sides
    .slice(0, 3)
    .map((s, i): NewsItem => ({ id: `race${i}`, at: state.time, kind: 'race', parts: line(s.side, i, s.villages), owners: [...membersOf(state, s.side)] }))
    .reverse();
}

/** The places a story is about: villages to ring and roads to draw. Clans stand for all their villages when nothing closer is known. */
export function storyPlaces(game: GameState, items: NewsItem[]): { villages: VillageId[]; roads: [VillageId, VillageId][] } {
  const villages = new Set<VillageId>();
  const roads = new Map<string, [VillageId, VillageId]>();
  const clans = new Set<Owner>();
  for (const n of items) {
    if (n.villageId) villages.add(n.villageId);
    else for (const o of n.owners) clans.add(o);
    if (n.fromId && n.villageId) {
      villages.add(n.fromId);
      roads.set(`${n.fromId}>${n.villageId}`, [n.fromId, n.villageId]);
    }
  }
  for (const id of game.villageOrder) if (clans.has(game.villages[id].owner) && game.villages[id].owner !== 'barbarian') villages.add(id);
  return { villages: [...villages], roads: [...roads.values()] };
}
