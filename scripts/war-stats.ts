/**
 * How the clans wage war, measured in an observed world.
 *
 *   npm run war-stats -- [--seed 7] [--hours 480] [--difficulty normal] [--size small]
 *
 * Prints, every four days: villages and armies, clan-against-clan battles and their size, farming,
 * scouting and captures. Run several seeds side by side as separate processes.
 */
import { CULTURE_IDS } from '../src/data/cultures';
import { WORLD_SIZE_IDS, type WorldSizeId } from '../src/data/worldSize';
import { DIFFICULTY_IDS, type Difficulty } from '../src/data/tribes';
import { armyWorth, isFresh, sumResources } from '../src/engine/aiIntel';
import { ownedTroops, totalUnits } from '../src/engine/army';
import { aliveTribes } from '../src/engine/diplomacy';
import { villagesOf } from '../src/engine/lookup';
import { newGame } from '../src/engine/newGame';
import { advance } from '../src/engine/time';
import type { BattleReport } from '../src/engine/types';
import { population } from '../src/engine/village';

const args = process.argv.slice(2);
const arg = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const seed = Number(arg('seed', '7'));
const hours = Number(arg('hours', '480'));
const difficulty = arg('difficulty', 'normal') as Difficulty;
if (!DIFFICULTY_IDS.includes(difficulty)) throw new Error(`Unknown difficulty ${difficulty}`);
const size = arg('size', 'small') as WorldSizeId;
if (!WORLD_SIZE_IDS.includes(size)) throw new Error(`Unknown size ${size}`);

const at = (xs: number[], q: number) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))] : 0);
const s = newGame(seed, difficulty, CULTURE_IDS[seed % CULTURE_IDS.length], { observer: true, size });
const fresh = () => ({ clan: [] as BattleReport[], farm: [] as BattleReport[], joint: 0, scouts: 0, scoutsLost: 0, captures: 0, fromClans: 0, blind: 0 });
let w = fresh();
const seen = new Set<string>();
const sent = new Set<string>();
const ms: number[] = [];
const started = performance.now();

for (let h = 1; h <= hours && !s.outcome; h++) {
  const t0 = performance.now();
  advance(s, h);
  ms.push(performance.now() - t0);
  for (const m of s.movements) {
    if (m.kind !== 'assault' || sent.has(m.id)) continue;
    sent.add(m.id);
    const home = s.villages[m.homeId];
    const target = s.villages[m.toId];
    if (home.owner === 'barbarian' || target.owner === 'barbarian' || target.owner === home.owner) continue;
    // Every strike on a clan must rest on a sighting (older by the time a joint strike sets out).
    if (!isFresh(s, s.tribes[home.owner]?.ai?.sightings[target.id]) && !m.wave) w.blind++;
  }
  for (const r of s.reports) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    if (r.kind === 'scout') {
      w.scouts++;
      if (!r.seen) w.scoutsLost++;
      continue;
    }
    if (r.attackerOwner === 'barbarian') continue;
    if (r.wave) w.joint++;
    if (r.captured) {
      w.captures++;
      if (r.defenderOwner !== 'barbarian') w.fromClans++;
    }
    (r.defenderOwner === 'barbarian' ? w.farm : w.clan).push(r);
  }
  if (h % 96 === 0 || h === hours) {
    const clans = aliveTribes(s).map((t) => villagesOf(s, t.id));
    const armies = clans.map((vs) => vs.reduce((n, v) => n + totalUnits(ownedTroops(s, v)), 0));
    // Single Noble escorts are not strikes.
    const size = w.clan.filter((r) => r.attackerTroops.noble === 0).map((r) => totalUnits(r.attackerTroops));
    const raids = w.farm.filter((r) => r.mission === 'raid');
    const won = (rs: BattleReport[]) => (rs.length ? Math.round((100 * rs.filter((r) => r.attackerWon).length) / rs.length) : 0);
    const loot = raids.reduce((n, r) => n + sumResources(r.loot), 0);
    const cost = raids.reduce((n, r) => n + armyWorth(r.attackerLosses), 0);
    const phases = aliveTribes(s).reduce<Record<string, number>>((o, t) => ({ ...o, [t.ai!.phase]: (o[t.ai!.phase] ?? 0) + 1 }), {});
    console.log(
      `h${h}: clans ${clans.length}, villages med ${at(clans.map((c) => c.length), 0.5)} max ${Math.max(...clans.map((c) => c.length))}, people/village ${at(clans.flat().map(population), 0.5)}, army med ${at(armies, 0.5)} max ${Math.max(...armies)}\n` +
        `   strikes on clans ${size.length} (${won(w.clan)}% won): size med ${at(size, 0.5)} p90 ${at(size, 0.9)} max ${Math.max(0, ...size)}; joint armies ${w.joint}; unscouted ${w.blind}\n` +
        `   farm raids ${raids.length} (${won(raids)}% won): size med ${at(raids.map((r) => totalUnits(r.attackerTroops)), 0.5)}, loot ${loot}, troops lost worth ${cost}\n` +
        `   scoutings ${w.scouts} (${w.scoutsLost} caught); captures ${w.captures} (${w.fromClans} from clans); ${JSON.stringify(phases)}`,
    );
    w = fresh();
  }
}
console.log(`Hour (ms): median ${at(ms, 0.5).toFixed(1)}, p95 ${at(ms, 0.95).toFixed(1)}, max ${Math.max(...ms).toFixed(1)}; ${((performance.now() - started) / 1000).toFixed(1)} s in all`);
