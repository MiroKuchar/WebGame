/**
 * Headless simulation for balancing and AI testing.
 *
 *   npm run sim -- --hours 300 --seed 42 --difficulty normal [--size small] [--bot] [--every 25]
 *
 * Plays the world hour by hour (game hours: one game hour at 1× is one real hour).
 *
 * --bot lets a simple builder AI play the player's side (it raids barbarians, and its Hero
 * clears oases, claims them and spends points);
 * without it the player does nothing at all.
 * Fails loudly on broken invariants (negative or NaN stock, bad troop counts).
 */
import { RESOURCE_KEYS } from '../src/data/resources';
import { DIFFICULTY_IDS, PERSONALITIES, type Difficulty } from '../src/data/tribes';
import { UNIT_IDS } from '../src/data/units';
import { WORLD_SIZE_IDS, type WorldSizeId } from '../src/data/worldSize';
import { applyAction } from '../src/engine/actions';
import { aiBuild, aiTrain, DRAFT_EVERY } from '../src/engine/ai';
import { newClanPlan } from '../src/engine/aiIntel';
import { farmCamps } from '../src/engine/aiWar';
import { ownerName, rankings } from '../src/engine/diplomacy';
import { villagesOf } from '../src/engine/lookup';
import { newGame } from '../src/engine/newGame';
import type { GameState, Owner, Village } from '../src/engine/types';
import { RELIC_IDS, RELICS } from '../src/data/relics';
import { relicHolder } from '../src/engine/realm';
import { advise } from '../src/engine/combat/advisor';
import { estimateDefenders } from '../src/engine/intel';
import { checkClaim } from '../src/engine/oasis';
import { canLead, leaderBonus, talentsPending } from '../src/engine/warlord';
import { STAT_IDS, TALENT_IDS } from '../src/data/warlord';
import { totalUnits } from '../src/engine/army';
import { distance } from '../src/engine/world';
import { emptyUnits } from '../src/data/units';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const hours = Number(arg('hours', arg('turns', '200')));
const seed = Number(arg('seed', '1'));
const every = Number(arg('every', '25'));
const difficulty = arg('difficulty', 'normal') as Difficulty;
const bot = args.includes('--bot');
if (!DIFFICULTY_IDS.includes(difficulty)) throw new Error(`Unknown difficulty ${difficulty}`);
const size = arg('size', 'small') as WorldSizeId;
if (!WORLD_SIZE_IDS.includes(size)) throw new Error(`Unknown size ${size}`);

function checkInvariants(s: GameState): void {
  for (const id of s.villageOrder) {
    const v = s.villages[id];
    for (const k of RESOURCE_KEYS) {
      if (!Number.isFinite(v.resources[k]) || v.resources[k] < 0) throw new Error(`Hour ${s.time}: ${v.name} has ${k} = ${v.resources[k]}`);
    }
    for (const u of UNIT_IDS) {
      if (!Number.isInteger(v.troops[u]) || v.troops[u] < 0) throw new Error(`Hour ${s.time}: ${v.name} has ${u} = ${v.troops[u]}`);
    }
  }
  for (const m of s.movements) {
    for (const u of UNIT_IDS) if (!Number.isInteger(m.troops[u]) || m.troops[u] < 0) throw new Error(`Hour ${s.time}: movement ${m.id} has ${u} = ${m.troops[u]}`);
    if (!s.villages[m.homeId]) throw new Error(`Hour ${s.time}: movement ${m.id} has no home`);
  }
  for (const id of s.villageOrder) {
    const o = s.villages[id].oasis;
    if (!o) continue;
    const v = s.villages[id];
    if (v.owner !== 'barbarian') throw new Error(`Hour ${s.time}: oasis ${v.name} is owned by ${v.owner}`);
    for (const u of UNIT_IDS) if (v.troops[u] > o.beasts[u]) throw new Error(`Hour ${s.time}: oasis ${v.name} has ${v.troops[u]} ${u}, above ${o.beasts[u]}`);
    if (o.holder && s.villages[o.holder]?.owner !== 'player') throw new Error(`Hour ${s.time}: oasis ${v.name} held by ${o.holder}, not a player village`);
  }
  const w = s.warlord;
  if (!s.villages[w.homeId] || s.villages[w.homeId].owner !== 'player') {
    if (s.villageOrder.some((id) => s.villages[id].owner === 'player')) throw new Error(`Hour ${s.time}: the Hero lives in ${w.homeId}, not a player village`);
  }
  if (w.health < 0 || w.health > 100 || !Number.isInteger(w.health)) throw new Error(`Hour ${s.time}: Hero health ${w.health}`);
  if (w.away !== s.movements.some((m) => m.warlord)) throw new Error(`Hour ${s.time}: Hero away=${w.away} but no march carries the Hero`);
}

const attacks = new Map<string, number>();
const count = (key: string) => attacks.set(key, (attacks.get(key) ?? 0) + 1);
const kindOf = (o: Owner) => (o === 'player' ? 'player' : o === 'barbarian' ? 'camps' : 'tribes');

let s = newGame(seed, difficulty, undefined, { size });
const seen = new Set<string>();
const started = performance.now();
let firstAttackOnPlayer: number | null = null;
const owners = new Map<string, Owner>();
const captures: string[] = [];

function summary() {
  console.log(`\n=== Hour ${s.time} (day ${Math.floor(s.time / 24) + 1}) ===`);
  for (const r of rankings(s)) {
    const t = r.owner === 'player' || r.owner === 'barbarian' ? null : s.tribes[r.owner];
    const label = t ? `${t.name} (${PERSONALITIES[t.personality].name})` : 'Player';
    console.log(`${label.padEnd(28)} villages ${String(r.villages).padStart(2)}  pop ${String(r.population).padStart(5)}  might ${String(r.might).padStart(6)}  score ${String(r.score).padStart(5)}`);
  }
  const relics = RELIC_IDS.map((r) => {
    const h = relicHolder(s, r);
    return `${RELICS[r].icon} ${h && h.owner !== 'barbarian' ? ownerName(s, h.owner) : '—'}`;
  });
  console.log('Relics:', relics.join('  '), s.relicRace ? `· race: ${ownerName(s, s.relicRace.owner)} since hour ${s.relicRace.since}` : '');
  if (s.pacts.length) console.log('Pacts:', s.pacts.map((p) => `${ownerName(s, p.a)} + ${ownerName(s, p.b)} (to hour ${p.until})`).join('; '));
}

const warlordLog = { lairs: 0, claimed: 0 };

/** The bot's Hero: spend points, learn talents, clear and claim nearby oases. */
function botWarlord(): void {
  const act = (a: Parameters<typeof applyAction>[1]) => {
    const r = applyAction(s, a);
    if (r.ok) s = r.state;
    return r.ok;
  };
  while (s.warlord.points > 0) act({ type: 'spendPoint', stat: STAT_IDS[s.warlord.level % 2] });
  while (talentsPending(s.warlord) > 0) {
    const t = TALENT_IDS.find((id) => !s.warlord.talents.includes(id));
    if (!t || !act({ type: 'learnTalent', talent: t })) break;
  }
  const home = s.villages[s.warlord.homeId];
  if (!home) return;
  for (const id of s.villageOrder) {
    if (s.villages[id].oasis && checkClaim(s, home.id, id).ok) {
      if (act({ type: 'claimOasis', villageId: home.id, oasisId: id })) warlordLog.claimed++;
    }
  }
  if (!canLead(s, home.id).ok) return;
  const lairs: Village[] = s.villageOrder
    .map((id) => s.villages[id])
    .filter((v) => v.oasis && totalUnits(v.troops) > 0 && distance(home, v) <= 9)
    .sort((a, b) => distance(home, a) - distance(home, b));
  const troops = { ...emptyUnits(), spear: home.troops.spear, axe: home.troops.axe, lightCav: home.troops.lightCav };
  if (totalUnits(troops) < 8) return;
  for (const lair of lairs) {
    const est = estimateDefenders(s, lair.id);
    const a = advise({ mission: 'assault', attacker: troops, defenders: est, traits: [], leader: leaderBonus(s.warlord, lair) }, 0.5, 40);
    if (a.prediction.winChance < 0.85 || a.prediction.attackerLoss.p50 > 0.2) continue;
    if (act({ type: 'sendArmy', fromId: home.id, toId: lair.id, troops, mission: 'assault', plan: a.plan, warlord: true })) warlordLog.lairs++;
    return;
  }
}

const dayMs: number[] = [];
const botPlan = newClanPlan();
for (let i = 0; i < hours && !s.outcome; i++) {
  if (bot) {
    for (const v of villagesOf(s, 'player')) {
      // A careful player: grows, keeps a mixed army at home and lives off the nearest camps.
      if (v.buildings.barracks >= 2) botPlan.phase = 'farming';
      const saving = aiBuild(s, v, PERSONALITIES.builder, botPlan);
      if (i % DRAFT_EVERY === 0) aiTrain(s, v, PERSONALITIES.builder, botPlan, saving);
      farmCamps(s, v, botPlan);
    }
    botWarlord();
  }
  const t0 = performance.now();
  const r = applyAction(s, { type: 'advance', to: Math.floor(s.time + 1e-6) + 1 });
  dayMs.push(performance.now() - t0);
  if (!r.ok) throw new Error(r.error);
  s = r.state;
  checkInvariants(s);
  for (const id of s.villageOrder) {
    const o = s.villages[id].owner;
    if (owners.get(id) !== o) {
      if (owners.has(id)) captures.push(`hour ${s.time}: ${s.villages[id].name} ${ownerName(s, owners.get(id)!)} → ${ownerName(s, o)}`);
      owners.set(id, o);
    }
  }
  for (const m of s.movements) {
    if (seen.has(m.id) || (m.kind !== 'raid' && m.kind !== 'assault')) continue;
    seen.add(m.id);
    const from = s.villages[m.homeId].owner;
    const to = s.villages[m.toId].owner;
    count(`${kindOf(from)} → ${kindOf(to)} (${m.kind})`);
    if (to === 'player' && from !== 'barbarian' && firstAttackOnPlayer === null) firstAttackOnPlayer = s.time;
  }
  if (Math.round(s.time) % every === 0) summary();
}

summary();
console.log('\nAttacks launched:');
for (const [k, n] of [...attacks.entries()].sort()) console.log(`  ${k.padEnd(34)} ${n}`);
console.log(`First tribe attack on the player: ${firstAttackOnPlayer ? `hour ${firstAttackOnPlayer}` : 'none'}`);
console.log(s.outcome ? `Game over on hour ${s.outcome.at}: ${s.outcome.kind}${s.outcome.by ? ` (${ownerName(s, s.outcome.by)})` : ''}` : 'No winner yet');
console.log(`Captures: ${captures.length}`);
if (bot) {
  const w = s.warlord;
  console.log(
    `Hero: level ${w.level}, health ${w.health}, talents [${w.talents.join(', ')}]; ${warlordLog.lairs} oasis assaults, ${warlordLog.claimed} oases claimed`,
  );
}
for (const c of captures) console.log(`  ${c}`);
console.log(`${hours} hours in ${((performance.now() - started) / 1000).toFixed(1)} s`);
{
  const sorted = [...dayMs].sort((a, b) => a - b);
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))].toFixed(1);
  console.log(`Hour resolution (ms): median ${q(0.5)}, p95 ${q(0.95)}, max ${q(1)} · ${s.villageOrder.length} villages, ${s.tribeOrder.length} clans`);
}
