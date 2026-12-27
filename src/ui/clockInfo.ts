import { useEffect } from 'react';
import { formatEta, msUntil, useClock } from '../store/clock';
import { useGame } from '../store/gameStore';
import type { GameEvent, GameState } from '../engine/types';
import { playerVillages } from '../engine/village';
import { levelHours, targetName } from '../engine/construction';
import { trainingPointsPerHour, UNITS } from '../data/units';
import type { WorldSpeed } from '../data/speed';
import type { IconName } from './icons/paths';

/** Game hours of three everyday things at 1×: a field to level 1, an Axeman, 10 tiles on foot. */
const FIELD_HOURS = levelHours({ type: 'field', kind: 'timber' }, 1, 1);
const AXE_HOURS = UNITS.axe.trainPoints / trainingPointsPerHour(1);
const MARCH_HOURS = 10 / UNITS.axe.speed;

const real = (hours: number, x: number) => formatEta((hours * 3_600_000) / x);

/** The three examples for a speed, in real time. */
export function speedExamples(s: WorldSpeed): string {
  return `Field to level 1: ${real(FIELD_HOURS, s.build)} · an Axeman: ${real(AXE_HOURS, s.train)} · 10 tiles on foot: ${real(MARCH_HOURS, s.march)}`;
}

export interface AwayLine {
  icon: IconName;
  label: string;
  count: number;
  items: string[];
}

/** What happened in (from, to]: from the player's log and reports. */
export function awaySummary(game: GameState, from: number, to: number): AwayLine[] {
  const inRange = (at: number) => at > from - 1e-9 && at <= to + 1e-9;
  const events = game.log.filter((e) => inRange(e.at));
  const pick = (kinds: GameEvent['kind'][]) => events.filter((e) => kinds.includes(e.kind)).map((e) => e.text);
  const battles = game.reports.filter((r) => r.kind === 'battle' && inRange(r.at) && (r.attackerOwner === 'player' || r.defenderOwner === 'player'));
  const won = battles.filter((r) => r.kind === 'battle' && (r.attackerOwner === 'player') === r.attackerWon).length;
  // Only the player's own captures name a village; the rest is word of what other clans did.
  const conquests = events.filter((e) => e.kind === 'conquest');
  const warnings = pick(['warning']);
  const isLoss = (text: string) => text.includes('has fallen to');
  const lines: AwayLine[] = [
    { icon: 'hourglass', label: 'Builds finished', count: 0, items: pick(['construction']) },
    { icon: 'axe', label: 'Troops trained', count: 0, items: pick(['training']) },
    { icon: 'research', label: 'Research done', count: 0, items: pick(['research']) },
    { icon: 'assault', label: battles.length ? `Battles: ${won} won, ${battles.length - won} lost` : 'Battles', count: battles.length, items: pick(['battle']) },
    { icon: 'banner', label: 'Villages won', count: 0, items: conquests.filter((e) => e.villageId).map((e) => e.text) },
    { icon: 'warning', label: 'Villages lost', count: 0, items: warnings.filter(isLoss) },
    { icon: 'warning', label: 'Warnings', count: 0, items: warnings.filter((t) => !isLoss(t)) },
    { icon: 'trophy', label: 'Achievements', count: 0, items: pick(['achievement']) },
    { icon: 'map', label: 'News of other clans', count: 0, items: conquests.filter((e) => !e.villageId).map((e) => e.text) },
  ];
  return lines.map((l) => ({ ...l, count: l.count || l.items.length })).filter((l) => l.count > 0);
}

/** The next of the player's jobs to finish: a build, a unit, research or an army coming home. */
export function nextJob(game: GameState): { label: string; at: number } | null {
  let best: { label: string; at: number } | null = null;
  const consider = (label: string, at: number | undefined) => {
    if (at !== undefined && at > game.time - 1e-9 && (!best || at < best.at)) best = { label, at };
  };
  for (const v of playerVillages(game)) {
    for (const q of v.queue) consider(`${targetName(v, q.target)} ${q.toLevel}`, q.finishAt);
  }
  const job = game.research.player?.job;
  if (job) consider(`${UNITS[job.unit].plural} research`, job.finishAt);
  return best;
}

/** Keeps the tab title on the next thing to finish ("Barracks 6 0:42 · Emberwild"). */
export function useTabTitle() {
  const game = useGame((s) => s.game);
  const text = useClock((c) => {
    if (!game || game.observer || game.outcome) return 'Emberwild';
    const job = nextJob(game);
    if (game.paused) return `Paused · Emberwild`;
    return job ? `${job.label} ${formatEta(msUntil(job.at, c.now, game, c.watch))} · Emberwild` : 'Emberwild';
  });
  useEffect(() => {
    if (!document.title.startsWith('⚠')) document.title = text;
  }, [text]);
}
