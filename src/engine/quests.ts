import { RESOURCE_KEYS, type Resources } from '../data/resources';
import { UNITS, UNIT_IDS } from '../data/units';
import { oasesHeldBy } from './oasis';
import type { BattleReport, GameState, Village } from './types';
import { storageCaps } from './village';

/** One step of the guide: what to do, how, and what it pays. */
export interface Quest {
  id: string;
  title: string;
  /** What to do and why, in a sentence or two. */
  hint: string;
  /** Where in the game to look. */
  where: 'village' | 'map' | 'reports' | 'warlord' | 'tribes';
  done: (s: GameState) => boolean;
  reward: number;
}

const mine = (s: GameState): Village[] => s.villageOrder.map((id) => s.villages[id]).filter((v) => v.owner === 'player');
const battles = (s: GameState) => s.reports.filter((r): r is BattleReport => r.kind === 'battle' && r.attackerOwner === 'player');
const anyBuilding = (s: GameState, id: keyof Village['buildings'], level: number) => mine(s).some((v) => v.buildings[id] >= level);
const isFighter = (u: (typeof UNIT_IDS)[number]) => UNITS[u].class !== 'scout' && UNITS[u].class !== 'beast' && u !== 'noble';
/** Fighting troops the player owns, at home and on the march. */
const fighters = (s: GameState) =>
  [...mine(s).map((v) => v.troops), ...s.movements.filter((m) => s.villages[m.homeId]?.owner === 'player').map((m) => m.troops)].reduce(
    (n, t) => n + UNIT_IDS.reduce((m, u) => m + (isFighter(u) ? t[u] : 0), 0),
    0,
  );

export const QUESTS: Quest[] = [
  {
    id: 'firstField',
    title: 'Break ground',
    hint: 'Click the woodcutter, clay pit, iron mine or farm around the village and upgrade it. Fields bring in resources all the time.',
    where: 'village',
    done: (s) => mine(s).some((v) => RESOURCE_KEYS.some((k) => v.fields[k] >= 1)),
    reward: 150,
  },
  {
    id: 'allFields',
    title: 'Something of everything',
    hint: 'Bring all four fields (wood, clay, iron, grain) to level 2. Two builders work at once.',
    where: 'village',
    done: (s) => mine(s).some((v) => RESOURCE_KEYS.every((k) => v.fields[k] >= 2)),
    reward: 200,
  },
  {
    id: 'hall3',
    title: 'Raise the Main Building',
    hint: 'Upgrade the Main Building to level 3. It speeds up every build and unlocks the Barracks.',
    where: 'village',
    done: (s) => anyBuilding(s, 'hall', 3),
    reward: 250,
  },
  {
    id: 'barracks',
    title: 'A place to muster',
    hint: 'Build the Barracks. It trains your infantry.',
    where: 'village',
    done: (s) => anyBuilding(s, 'barracks', 1),
    reward: 300,
  },
  {
    id: 'warband',
    title: 'First warband',
    hint: 'Train 8 fighting troops at the Barracks. Axemen carry loot home; Spearmen and Swordsmen guard the village.',
    where: 'village',
    done: (s) => fighters(s) >= 8,
    reward: 300,
  },
  {
    id: 'firstRaid',
    title: 'First blood',
    hint: 'Open the map, pick a weak (Tier I) barbarian village near home and win a raid against it. The forecast shows your odds.',
    where: 'map',
    done: (s) => battles(s).some((r) => r.attackerWon && r.defenderOwner === 'barbarian'),
    reward: 400,
  },
  {
    id: 'scout',
    title: 'Eyes and ears',
    hint: 'Barracks level 2 trains Scouts. Send 6 or more to a barbarian village: survivors reveal its hidden traits.',
    where: 'map',
    done: (s) => s.reports.some((r) => r.kind === 'scout' && !!r.seen),
    reward: 350,
  },
  {
    id: 'exploit',
    title: 'Strike where it is weak',
    hint: 'Pick a battle plan that exploits a trait your scouts found (the planner marks it ✓), and win.',
    where: 'map',
    done: (s) => battles(s).some((r) => r.attackerWon && r.triggered.some((t) => t.result === 'exploited')),
    reward: 500,
  },
  {
    id: 'warlord',
    title: 'The Hero rides',
    hint: 'Spend your Hero’s points, then tick “Hero leads” when you send an army. Oases full of beasts are good practice.',
    where: 'warlord',
    done: (s) => battles(s).some((r) => r.warlord?.side === 'attacker'),
    reward: 500,
  },
  {
    id: 'oasis',
    title: 'Hold the wilds',
    hint: 'With Main Building 5, clear an oasis within 7 tiles and claim it on the map: one resource grows by a quarter.',
    where: 'map',
    done: (s) => mine(s).some((v) => oasesHeldBy(s, v.id).length > 0),
    reward: 600,
  },
  {
    id: 'lodge',
    title: 'Seat of learning',
    hint: 'Build the Academy (Main Building 5, Barracks 3). It trains Nobles and gives you room for a second village.',
    where: 'village',
    done: (s) => anyBuilding(s, 'lodge', 1),
    reward: 800,
  },
  {
    id: 'secondVillage',
    title: 'A second hearth',
    hint: 'Bring a Noble along in a won assault: each lowers loyalty by 20–35. At 0 the village is yours.',
    where: 'map',
    done: (s) => mine(s).length >= 2,
    reward: 1000,
  },
  {
    id: 'relics',
    title: 'The relic hunt',
    hint: 'Five shrines keep the relics. Scout one: hold any three for 20 hours and the land is yours.',
    where: 'map',
    done: (s) => s.villageOrder.some((id) => !!s.villages[id].relic && (!!s.intel[id]?.troops || s.villages[id].owner === 'player')),
    reward: 1000,
  },
];

export const currentQuest = (s: GameState): Quest | undefined => QUESTS[s.quests.current];

export const questReward = (q: Quest): Resources => ({ timber: q.reward, clay: q.reward, ore: q.reward, grain: q.reward });

/** Collects the reward of the current quest (into the first village, up to its storage) and moves on. Mutates state. */
export function claimQuest(s: GameState): { ok: true } | { ok: false; reason: string } {
  const q = currentQuest(s);
  if (!q) return { ok: false, reason: 'The guide is complete' };
  if (!q.done(s)) return { ok: false, reason: 'Not done yet' };
  const home = mine(s)[0];
  if (!home) return { ok: false, reason: 'No village' };
  const caps = storageCaps(home);
  for (const k of RESOURCE_KEYS) home.resources[k] = Math.min(caps[k], home.resources[k] + q.reward);
  s.log.push({ at: s.time, kind: 'info', villageId: home.id, text: `Goal reached: ${q.title}. ${q.reward} of each resource delivered to ${home.name}.` });
  s.quests.current += 1;
  return { ok: true };
}
