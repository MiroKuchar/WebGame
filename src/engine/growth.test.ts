import { describe, expect, it } from 'vitest';
import { cellarCapacity } from '../data/buildings';
import { RESEARCH_MAX, researchCost, researchFactor } from '../data/research';
import { RESOURCE_KEYS } from '../data/resources';
import { hoursToNextSeason, SEASON_HOURS, SEASON_IDS, SEASONS, seasonOf } from '../data/seasons';
import { defaultPlan } from '../data/tactics';
import { emptyUnits, type UnitCounts } from '../data/units';
import { applyAction } from './actions';
import { neutralEffects, simulateBattle } from './drills';
import { takeLoot } from './battle';
import { checkSend } from './army';
import { newGame } from './newGame';
import { researchLevel } from './world';
import { researchMods } from './research';
import { createRng } from './rng';
import { nextHour, withoutRivals } from './testing';
import type { GameAction, GameState } from './types';
import { netProduction } from './village';

const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });
const run = (state: GameState, action: GameAction): GameState => {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const endTurns = (s: GameState, n: number) => {
  for (let i = 0; i < n; i++) s = run(s, nextHour(s));
  return s;
};

function richGame(): GameState {
  const s = withoutRivals(newGame(8));
  const v = s.villages.v1;
  Object.assign(v.buildings, { hall: 10, barracks: 5, warehouse: 15, granary: 15 });
  Object.assign(v.fields, { timber: 10, clay: 10, ore: 10, grain: 20 });
  v.resources = { timber: 40000, clay: 40000, ore: 40000, grain: 40000 };
  return s;
}

describe('smithy research', () => {
  it('needs a smithy, and a bigger one for deeper levels', () => {
    let s = richGame();
    expect(applyAction(s, { type: 'research', villageId: 'v1', unitId: 'axe' }).ok).toBe(false);
    s.villages.v1.buildings.smithy = 1;
    s = run(s, { type: 'research', villageId: 'v1', unitId: 'axe' });
    expect(s.villages.v1.resources.timber).toBe(40000 - researchCost('axe', 1).timber);
    // One research at a time.
    expect(applyAction(s, { type: 'research', villageId: 'v1', unitId: 'spear' }).ok).toBe(false);
    s = endTurns(s, 10);
    expect(researchLevel(s, 'player', 'axe')).toBe(1);
    expect(s.stats.totals.researched).toBe(1);
    expect(s.stats.achievements.smith).toBeDefined();
    // Level 2 needs Smithy 5.
    expect(applyAction(s, { type: 'research', villageId: 'v1', unitId: 'axe' }).ok).toBe(false);
    s.villages.v1.buildings.smithy = 10;
    for (let l = 2; l <= RESEARCH_MAX; l++) {
      s = run(s, { type: 'research', villageId: 'v1', unitId: 'axe' });
      s = endTurns(s, 12);
    }
    expect(researchLevel(s, 'player', 'axe')).toBe(RESEARCH_MAX);
    expect(applyAction(s, { type: 'research', villageId: 'v1', unitId: 'axe' }).ok).toBe(false);
    expect(researchMods(s, 'player').axe).toBeCloseTo(researchFactor(RESEARCH_MAX));
  });

  it('cancelling refunds everything', () => {
    let s = richGame();
    s.villages.v1.buildings.smithy = 1;
    s.villages.v1.resources = { timber: 20000, clay: 20000, ore: 20000, grain: 20000 };
    const before = { ...s.villages.v1.resources };
    s = run(s, { type: 'research', villageId: 'v1', unitId: 'spear' });
    s = run(s, { type: 'cancelResearch' });
    expect(s.villages.v1.resources).toEqual(before);
    expect(s.research.player?.job).toBeUndefined();
  });

  it('tips an even battle without deciding it: level 1 wins 55–70%, and more levels win more', () => {
    const trial = (axe: number, factor: number) => {
      const rng = createRng(7);
      let wins = 0;
      const n = 600;
      for (let i = 0; i < n; i++) {
        const e = neutralEffects();
        e.all.attUnit.axe *= factor;
        const o = simulateBattle(
          { mission: 'assault', attacker: units({ axe }), defender: units({ spear: 300, sword: 200 }), wallLevel: 3, effects: e, retreatAt: defaultPlan('assault').retreatAt },
          rng,
        );
        if (o.attackerWon) wins++;
      }
      return wins / n;
    };
    // The army size where Axemen without research win about half the time.
    let axe = 300;
    while (trial(axe, 1) < 0.47) axe += 10;
    const plain = trial(axe, 1);
    const one = trial(axe, researchFactor(1));
    const three = trial(axe, researchFactor(RESEARCH_MAX));
    expect(plain).toBeLessThan(0.6);
    expect(one).toBeGreaterThan(Math.max(0.55, plain));
    expect(one).toBeLessThan(0.7);
    expect(three).toBeGreaterThan(one);
  });
});

describe('hiding place', () => {
  it('keeps its amount of every resource out of reach', () => {
    const stock = { timber: 1000, clay: 200, ore: 0, grain: 600 };
    const hidden = cellarCapacity(3);
    const loot = takeLoot(stock, units({ axe: 500 }), 1, 1, hidden);
    for (const k of RESOURCE_KEYS) expect(loot[k]).toBe(Math.max(0, stock[k] - hidden));
    // It stacks with Evacuate: only a share of what is not hidden can be taken.
    const evac = takeLoot(stock, units({ axe: 500 }), 0.4, 1, hidden);
    expect(evac.timber).toBe(Math.floor((1000 - hidden) * 0.4));
  });

  it('grows to about 2,000 at level 10', () => {
    expect(cellarCapacity(0)).toBe(0);
    expect(cellarCapacity(1)).toBe(150);
    expect(cellarCapacity(10)).toBeGreaterThan(1800);
    expect(cellarCapacity(10)).toBeLessThan(2500);
  });
});

describe('seasons', () => {
  it('turn every game day, starting in spring', () => {
    expect(seasonOf(0).id).toBe('spring');
    expect(seasonOf(SEASON_HOURS - 0.01).id).toBe('spring');
    expect(seasonOf(SEASON_HOURS).id).toBe('summer');
    expect(seasonOf(SEASON_HOURS * 3 + 1).id).toBe('winter');
    expect(seasonOf(SEASON_HOURS * 4 + 1).id).toBe('spring');
    expect(hoursToNextSeason(0)).toBe(SEASON_HOURS);
    expect(hoursToNextSeason(SEASON_HOURS - 1)).toBe(1);
  });

  it('leave a year of grain within 3% of a year without seasons', () => {
    const yearly = SEASON_IDS.reduce((t, id) => t + SEASONS[id].production.grain, 0) / SEASON_IDS.length;
    expect(Math.abs(yearly - 1)).toBeLessThanOrEqual(0.03);
    const s = richGame();
    let withSeasons = 0;
    let without = 0;
    for (let day = 1; day <= SEASON_HOURS * 4; day++) {
      s.time = day;
      withSeasons += netProduction(s, s.villages.v1).grain + 1000;
      without += netProduction(s, s.villages.v1, false).grain + 1000;
    }
    expect(Math.abs(withSeasons / without - 1)).toBeLessThanOrEqual(0.03);
  });

  it('slow anything that sets out in winter by an hour', () => {
    const s = richGame();
    s.villages.v1.troops = units({ axe: 10 });
    const camp = Object.values(s.villages).find((v) => v.owner === 'barbarian' && !v.oasis && !v.relic)!;
    s.time = 40;
    const summer = checkSend(s, 'v1', camp.id, units({ axe: 10 }), 'raid', defaultPlan('raid')).travel;
    s.time = SEASON_HOURS * 3 + 5;
    const winter = checkSend(s, 'v1', camp.id, units({ axe: 10 }), 'raid', defaultPlan('raid')).travel;
    expect(winter).toBeCloseTo(summer + 1, 9);
  });
});

describe('chronicle', () => {
  it('records history and awards achievements once', () => {
    let s = richGame();
    s = endTurns(s, 10);
    expect(s.stats.history.length).toBeGreaterThanOrEqual(2);
    expect(s.stats.achievements.breakGround).toBe(1);
    expect(s.stats.achievements.builder).toBe(1);
    const count = s.log.filter((e) => e.kind === 'achievement' && e.text.includes('Builder')).length;
    expect(count).toBe(1);
  });
});
