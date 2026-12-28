/**
 * Culture balance backtest.
 *
 *   npm run balance -- [--seeds 60] [--hours 300] [--samples 2000]
 *
 * Prints the combat table (what each culture's bonuses are worth in battle) and an AI-only tournament
 * (how each culture fares over whole games), then checks both against the balance targets.
 * The games are shared out over a few processes; which process plays a game doesn't change its result.
 */
import './engine';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { combatTable, playAiGame, popSpread, SIDES, summarize, type TribeResult } from '../src/engine/balance';

const args = process.argv.slice(2);
const arg = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const seeds = arg('seeds', 60);
const turns = arg('hours', arg('turns', 300));
const samples = arg('samples', 2000);

// A helper process: plays every nth game and hands the results back.
const helper = args.indexOf('--helper');
if (helper >= 0) {
  const [first, step] = args[helper + 1].split('/').map(Number);
  for (let s = first; s < seeds; s += step) console.log(JSON.stringify([s, playAiGame(s, turns)]));
  process.exit(0);
}

/** Plays all the games in several processes, leaving some of the computer free. */
async function playAll(): Promise<TribeResult[][]> {
  const workers = Math.max(1, Math.min(seeds, 8, availableParallelism() - 3));
  const games: TribeResult[][] = [];
  let done = 0;
  await Promise.all(
    Array.from(
      { length: workers },
      (_, i) =>
        new Promise<void>((resolve, reject) => {
          const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url), '--helper', `${i}/${workers}`, '--seeds', `${seeds}`, '--hours', `${turns}`], {
            stdio: ['ignore', 'pipe', 'inherit'],
          });
          let rest = '';
          child.stdout.on('data', (chunk: Buffer) => {
            const lines = (rest + chunk.toString()).split('\n');
            rest = lines.pop()!;
            for (const line of lines) {
              const [s, result] = JSON.parse(line) as [number, TribeResult[]];
              games[s] = result;
              process.stdout.write(++done % 10 === 0 ? `${done}` : '.');
            }
          });
          child.on('error', reject);
          child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`A helper process stopped with code ${code}`))));
        }),
    ),
  );
  return games;
}

const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;
const pad = (s: string | number, n: number) => String(s).padStart(n);
let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? '  ok ' : ' FAIL'} ${what}`);
  if (!ok) failures++;
};

console.log(`\n== Combat: standard armies (axes, light cavalry, rams vs spears, swords, archers behind Wall 5), ${samples} battles each`);
const t0 = Date.now();
const combat = combatTable(samples);
console.log(`Neutral even point: defense ×${combat.even.toFixed(2)}\n`);
console.log('culture     attack worth  defense worth  speciality (own army)  win% attacking  neutral win% vs them  lost per killed');
for (const r of combat.rows) {
  const spec = r.specialty ? `${r.specialty.side} ${pct(r.specialty.edge)}` : '—';
  console.log(
    `${r.side.padEnd(10)} ${pad(pct(r.attackEdge), 12)} ${pad(pct(r.defenseEdge), 14)} ${pad(spec, 22)} ${pad((r.attackWin * 100).toFixed(0) + '%', 15)} ${pad((r.defendLoss * 100).toFixed(0) + '%', 21)} ${pad(r.exchange.toFixed(2), 16)}`,
  );
}
console.log('\nAttacker (row) win% against defender (column), at the neutral even point:');
console.log('           ' + SIDES.map((s) => s.slice(0, 7).padStart(8)).join(''));
for (const a of SIDES) console.log(a.padEnd(11) + SIDES.map((d) => pad(`${Math.round(combat.matrix[a][d] * 100)}%`, 8)).join(''));
console.log(`(${((Date.now() - t0) / 1000).toFixed(1)}s)`);

for (const r of combat.rows.filter((r) => r.side !== 'neutral')) {
  if (r.specialty) {
    const { side, edge } = r.specialty;
    check(edge >= 0.03 && edge <= 0.1, `${r.side}: ${side} speciality worth ${pct(edge)} of army (target +3%…+10%)`);
  }
  check(!(r.attackEdge > 0.03 && r.defenseEdge > 0.03), `${r.side}: not ahead in both attack and defense by more than 3% (${pct(r.attackEdge)} / ${pct(r.defenseEdge)})`);
}

console.log(`\n== Tournament: ${seeds} AI-only games of ${turns} game hours (Normal), cultures and natures rotated over the tribes`);
const t1 = Date.now();
const t = summarize(await playAll(), turns);
console.log(` (${((Date.now() - t1) / 1000).toFixed(0)}s)\n`);
const days = Object.keys(t.summary[0].pop).map(Number);
console.log(`culture    games ${days.map((d) => `pop h${d}`.padStart(9)).join('')}  villages  relics  fallen  wins`);
for (const c of t.summary) {
  console.log(
    `${c.culture.padEnd(10)} ${pad(c.games, 5)} ${days.map((d) => pad(Math.round(c.pop[d]), 9)).join('')} ${pad(c.villages.toFixed(2), 9)} ${pad(c.relics.toFixed(2), 7)} ${pad(c.fallen, 7)} ${pad(c.wins, 5)}`,
  );
}
console.log(`Games won by a tribe: ${t.wins} of ${t.games}`);
const checkDay = days.includes(200) ? 200 : days[days.length - 1];
const spread = popSpread(t.summary, checkDay);
check(spread <= 1.12, `population spread at hour ${checkDay}: best/worst = ${spread.toFixed(3)} (target ≤ 1.12)`);
const totalWins = t.summary.reduce((s, c) => s + c.wins, 0);
for (const c of t.summary) {
  const fair = (totalWins * c.games) / t.summary.reduce((s, x) => s + x.games, 0);
  check(totalWins < 5 || c.wins <= Math.max(1.5 * fair, fair + 2), `${c.culture}: ${c.wins} wins (fair share ${fair.toFixed(1)})`);
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll balance checks passed.');
process.exitCode = failures ? 1 : 0;
