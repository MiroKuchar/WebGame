import { whenText } from './calendar';
import { RELICS, RELIC_HOLD_HOURS, RELICS_TO_WIN } from '../data/relics';
import { ownerName } from './diplomacy';
import type { ClanPhase, GameState, Owner, VillageId } from './types';

const PHASE_NEWS: Record<ClanPhase, string> = {
  opening: 'tends its fields',
  farming: 'sends out its first raiders to live off the barbarians',
  buildup: 'gathers an attack army',
  expansion: 'trains Nobles and looks for land to take',
};

export type NewsKind = 'phase' | 'capture' | 'march' | 'pact' | 'pactEnd' | 'fallen' | 'race' | 'victory';

/** One line of world news, for watching a world of clans. */
export interface NewsItem {
  /** Game hour. */
  at: number;
  kind: NewsKind;
  text: string;
  /** The clans it is about (for filtering by the followed clan). */
  owners: Owner[];
  /** Where it happened, if anywhere in particular. */
  villageId?: VillageId;
}

const pactKey = (a: Owner, b: Owner) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * What changed in the world over a while: clans that enter a new phase, captures, armies marching on clans and shrines, pacts made and
 * ended, clans that fell, the relic race and its end. Worked out by comparing the world before and after,
 * so the engine needs no news of its own.
 */
export function worldNews(before: GameState, after: GameState): NewsItem[] {
  const at = after.time;
  const name = (o: Owner) => ownerName(after, o);
  const out: NewsItem[] = [];

  // Clans that turn from fields to raiding, armies and conquest.
  for (const id of after.tribeOrder) {
    const phase = after.tribes[id].ai?.phase;
    if (phase && phase !== (before.tribes[id]?.ai?.phase ?? 'opening')) out.push({ at, kind: 'phase', text: `${name(id)} ${PHASE_NEWS[phase]}.`, owners: [id] });
  }

  // Villages that changed hands.
  for (const id of after.villageOrder) {
    const was = before.villages[id]?.owner;
    const v = after.villages[id];
    if (!was || was === v.owner) continue;
    const relic = v.relic ? `, and with it the ${RELICS[v.relic].name}` : '';
    const from = was === 'barbarian' ? (v.relic ? '' : ' (a barbarian village)') : ` from ${name(was)}`;
    out.push({ at, kind: 'capture', text: `${name(v.owner)} took ${v.name}${from}${relic}.`, owners: [v.owner, was], villageId: id });
  }

  // Assaults set out on a clan's village or a relic shrine.
  const known = new Set(before.movements.map((m) => m.id));
  for (const m of after.movements) {
    if (known.has(m.id) || m.kind !== 'assault') continue;
    const home = after.villages[m.homeId];
    const target = after.villages[m.toId];
    if (!home || !target || (target.owner === 'barbarian' && !target.relic)) continue;
    const nobles = m.troops.noble > 0 ? ' with Nobles' : '';
    const whose = target.owner === 'barbarian' ? `the shrine of the ${RELICS[target.relic!].name}` : `${target.name} (${name(target.owner)})`;
    out.push({ at, kind: 'march', text: `${name(home.owner)} marches on ${whose}${nobles}.`, owners: [home.owner, target.owner], villageId: target.id });
  }

  // Pacts.
  const had = new Map(before.pacts.map((p) => [pactKey(p.a, p.b), p]));
  const has = new Map(after.pacts.map((p) => [pactKey(p.a, p.b), p]));
  for (const [k, p] of has) {
    if (!had.has(k)) out.push({ at, kind: 'pact', text: `${name(p.a)} and ${name(p.b)} swore a pact until ${whenText(p.until)}.`, owners: [p.a, p.b] });
  }
  for (const [k, p] of had) {
    const gone = (o: Owner) => o !== 'player' && o !== 'barbarian' && after.tribes[o]?.fallen !== undefined;
    if (!has.has(k) && !gone(p.a) && !gone(p.b)) out.push({ at, kind: 'pactEnd', text: `The pact between ${name(p.a)} and ${name(p.b)} has ended.`, owners: [p.a, p.b] });
  }

  // Clans that fell.
  for (const id of after.tribeOrder) {
    if (after.tribes[id].fallen !== undefined && before.tribes[id]?.fallen === undefined) {
      out.push({ at, kind: 'fallen', text: `${after.tribes[id].name} is no more: its last village has fallen.`, owners: [id] });
    }
  }

  // The relic race, and its end.
  const racer = after.relicRace?.owner;
  if (racer !== before.relicRace?.owner) {
    if (racer) out.push({ at, kind: 'race', text: `${name(racer)} holds ${RELICS_TO_WIN} relics: ${RELIC_HOLD_HOURS} hours and it rules the land.`, owners: [racer] });
    else if (before.relicRace) out.push({ at, kind: 'race', text: `${name(before.relicRace.owner)} lost its hold on the relics. The race is open again.`, owners: [before.relicRace.owner] });
  }
  if (after.outcome && !before.outcome && after.outcome.by) {
    out.push({ at, kind: 'victory', text: `${name(after.outcome.by)} has won: it held ${RELICS_TO_WIN} relics for ${RELIC_HOLD_HOURS} hours.`, owners: [after.outcome.by] });
  }
  return out;
}
