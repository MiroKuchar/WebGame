import { readAnew } from './core';
import { describe, expect, it } from 'vitest';
import { REGION_IDS, REGIONS } from '../data/regions';
import { GUARD_EVERY, GUARD_LOYALTY, GUARD_RANGE, GUARDED_LOYALTY } from '../data/relics';
import { emptyUnits, UNITS, type UnitCounts } from '../data/units';
import { SAFE_HOURS, START_MARGIN, WORLD_SIZE_IDS } from '../data/worldSize';
import { applyAction } from './actions';
import { addGuests, advance, foundAlliance, joinAlliance, loseTroops } from './drills';
import { checkSend, totalUnits, unitsUpkeep } from './army';
import { guardedBy, guardHost, guardStrength } from './guardians';
import { distance, garrisonOf, isSafe, middleOf, shrinesOf, stationedAbroad, villagesOf } from './world';
import { migrate, newGame } from './newGame';
import { setTime, withoutRivals } from './testing';
import { SAVE_VERSION } from '../data/rules';
import type { BattleReport, GameAction, GameState, Village } from './types';
import { netProduction } from './village';

const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });
const run = (s: GameState, a: GameAction): GameState => {
  const r = applyAction(s, a);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const battles = (s: GameState) => s.reports.filter((r): r is BattleReport => r.kind === 'battle');
const clanVillage = (s: GameState, i = 0): Village => villagesOf(s, s.tribeOrder[i])[0];

/** The player's only village, moved next to a guarded shrine. */
function besideShrine(s: GameState, away = 3): { home: Village; shrine: Village } {
  const shrine = shrinesOf(s)[0];
  const home = s.villages.v1;
  [home.x, home.y] = [shrine.x + away, shrine.y];
  return { home, shrine };
}

describe('where a game starts', () => {
  it('puts the player in the part of the land they chose, and nobody in the middle', () => {
    for (const region of REGION_IDS) {
      for (let seed = 1; seed <= 4; seed++) {
        const s = newGame(seed, 'normal', 'norse', { region });
        const middle = middleOf(s);
        const { x, y } = s.villages.v1;
        expect(distance({ x, y }, middle)).toBeGreaterThanOrEqual(s.world.heart! + START_MARGIN - 1);
        const angle = REGIONS[region].angle;
        if (angle === null) continue;
        const off = Math.abs((((Math.atan2(y - middle.y, x - middle.x) * 180) / Math.PI - angle + 540) % 360) - 180);
        expect(off).toBeLessThanOrEqual(25);
      }
    }
  });

  it('every size has five shrines in the middle and room around them', () => {
    // Nothing is changed by hand here, and reading a huge land anew for each of its villages takes minutes.
    readAnew(false);
    for (const size of WORLD_SIZE_IDS) {
      const s = newGame(3, 'normal', 'norse', { size, observer: true });
      expect(shrinesOf(s)).toHaveLength(5);
      const near = Object.values(s.villages).filter((v) => v.owner === 'barbarian' && !v.oasis && !v.relic && guardedBy(s, v));
      expect(near.length).toBeGreaterThan(3);
      for (const v of [...near, ...shrinesOf(s)]) expect(v.loyalty).toBe(GUARDED_LOYALTY);
    }
    readAnew(true);
  });
});

describe('the guardians of the shrines', () => {
  it('ride out once a day at a village settled in their sight, and drive its people out in the end', () => {
    const s = setTime(withoutRivals(newGame(2, 'normal', 'norse', { ironman: true })), 40);
    const { home, shrine } = besideShrine(s);
    home.loyalty = 100;
    advance(s, 41);
    expect(home.wrathAt).toBe(41 + GUARD_EVERY);
    expect(s.log.some((e) => e.kind === 'warning' && e.text.includes(shrine.name))).toBe(true);
    advance(s, 41 + GUARD_EVERY + 3);
    const [first] = battles(s).filter((r) => r.attackerVillageId === shrine.id);
    expect(first.attackerWon).toBe(true);
    expect(first.loyalty).toEqual({ before: 100, after: 100 - GUARD_LOYALTY });
    // Nobody helps: the second blow is the last, and in Ironman that ends the game.
    advance(s, 41 + 2 * GUARD_EVERY + 3);
    expect(home.owner).toBe('barbarian');
    expect(s.outcome?.kind).toBe('defeat');
  });

  it('are thrown back by enough defenders, and stop when the shrine is taken', () => {
    const s = setTime(withoutRivals(newGame(2)), 40);
    const { home, shrine } = besideShrine(s);
    home.troops = units({ spear: 6000, sword: 6000 });
    home.buildings.wall = 10;
    home.resources.grain = 1e6;
    advance(s, 41 + GUARD_EVERY + 3);
    const [r] = battles(s).filter((x) => x.attackerVillageId === shrine.id);
    expect(r.attackerWon).toBe(false);
    expect(home.loyalty).toBe(100);
    for (const v of shrinesOf(s)) if (distance(v, home) <= GUARD_RANGE) v.owner = 'player';
    advance(s, s.time + 1);
    expect(home.wrathAt).toBeUndefined();
  });

  it('are too strong for one village of the time, and grow up to a limit', () => {
    const attack = (u: UnitCounts) => u.warden * UNITS.warden.attack + u.knight * UNITS.knight.attack;
    expect(attack(guardHost(200))).toBeGreaterThan(1000 * UNITS.axe.attack);
    expect(guardStrength(400)).toBeGreaterThan(guardStrength(200));
    expect(guardStrength(5000)).toBe(guardStrength(9000));
  });

  it('only Nobles from a village nearby can win a guarded shrine', () => {
    const s = setTime(withoutRivals(newGame(2)), 40);
    const { home, shrine } = besideShrine(s, GUARD_RANGE + 5);
    home.troops = units({ axe: 500, noble: 1 });
    const send = () => checkSend(s, 'v1', shrine.id, units({ axe: 100, noble: 1 }), 'assault');
    expect(send()).toMatchObject({ ok: false, reason: expect.stringMatching(/Settle nearby/) });
    expect(checkSend(s, 'v1', shrine.id, units({ axe: 100 }), 'assault').ok).toBe(true);
    home.x = shrine.x + GUARD_RANGE;
    expect(send().ok).toBe(true);
    // From another clan it can be taken from anywhere.
    home.x = shrine.x + GUARD_RANGE + 5;
    const t = newGame(2);
    t.villages[shrine.id].owner = t.tribeOrder[0];
    setTime(t, 200);
    t.villages.v1.troops = units({ axe: 500, noble: 1 });
    expect(checkSend(t, 'v1', shrine.id, units({ axe: 100, noble: 1 }), 'assault').ok).toBe(true);
  });
});

describe('support', () => {
  /** The player and a clan in one alliance. */
  const allies = () => {
    const s = newGame(4);
    s.alliances = {};
    for (const id of s.tribeOrder) s.tribes[id].alliance = undefined;
    s.playerAlliance = undefined;
    joinAlliance(s, foundAlliance(s, 'player', 'Hearth League'), s.tribeOrder[0]);
    return { s, host: clanVillage(s) };
  };

  it('stands guard with an ally, is fed from home, and comes back when recalled', () => {
    const { s: start, host } = allies();
    let s = start;
    s.villages.v1.troops = units({ spear: 300 });
    s.villages.v1.resources.grain = 700;
    const fed = netProduction(s, s.villages.v1, false).grain;
    s = run(s, { type: 'sendArmy', fromId: 'v1', toId: host.id, troops: units({ spear: 300 }), mission: 'support' });
    advance(s, s.movements.find((m) => m.kind === 'support')!.arriveAt + 0.01);
    expect(s.villages[host.id].guests).toEqual({ v1: units({ spear: 300 }) });
    expect(stationedAbroad(s, s.villages.v1)).toHaveLength(1);
    expect(Math.abs(netProduction(s, s.villages.v1, false).grain - fed)).toBeLessThanOrEqual(1);
    expect(unitsUpkeep(units({ spear: 300 }))).toBeCloseTo(30);
    s = run(s, { type: 'recallTroops', homeId: 'v1', hostId: host.id });
    expect(s.villages[host.id].guests).toBeUndefined();
    advance(s, s.movements.find((m) => m.kind === 'return' && m.homeId === 'v1')!.arriveAt + 0.01);
    expect(s.villages.v1.troops.spear).toBe(300);
    expect(applyAction(s, { type: 'recallTroops', homeId: 'v1', hostId: host.id }).ok).toBe(false);
  });

  it('is only for allies and own villages, and never for Nobles', () => {
    const { s, host } = allies();
    s.villages.v1.troops = units({ spear: 50, noble: 1 });
    expect(checkSend(s, 'v1', host.id, units({ spear: 50 }), 'support').ok).toBe(true);
    expect(checkSend(s, 'v1', host.id, units({ noble: 1 }), 'support').ok).toBe(false);
    expect(checkSend(s, 'v1', host.id, units({ spear: 50 }), 'support', undefined, true).ok).toBe(false);
    expect(checkSend(s, 'v1', clanVillage(s, 1).id, units({ spear: 50 }), 'support').ok).toBe(false);
  });

  it('shares the losses of a battle by numbers, down to the last man', () => {
    const s = withoutRivals(newGame(2));
    const [home, host] = [s.villages.v1, Object.values(s.villages).find((v) => v.barbarian)!];
    host.owner = 'player';
    host.troops = units({ spear: 100 });
    addGuests(s, host, home.id, units({ spear: 300, sword: 10 }));
    loseTroops(s, host, units({ spear: 200, sword: 10 }));
    expect(host.troops.spear).toBe(50);
    expect(host.guests![home.id]).toEqual(units({ spear: 150 }));
    loseTroops(s, host, units({ spear: 200 }));
    expect(totalUnits(garrisonOf(host))).toBe(0);
    expect(host.guests).toBeUndefined();
    expect(home.abroad).toBeUndefined();
  });

  it('goes home when the alliance ends', () => {
    const { s, host } = allies();
    addGuests(s, host, 'v1', units({ spear: 40 }));
    const left = run(s, { type: 'leaveAlliance' });
    advance(left, left.time + 1.01);
    expect(left.villages[host.id].guests).toBeUndefined();
    expect(left.movements.some((m) => m.kind === 'return' && m.homeId === 'v1' && m.troops.spear === 40) || left.villages.v1.troops.spear === 40).toBe(true);
  });
});

describe('starting again', () => {
  /** The second clan's army and Nobles arrive at a village that has given up. */
  const conquer = (s: GameState, v: Village) => {
    v.loyalty = 5;
    v.troops = units({});
    const from = clanVillage(s, 1);
    s.movements.push({
      id: 'mX', kind: 'assault', homeId: from.id, fromId: from.id, toId: v.id, troops: units({ axe: 1000, noble: 2 }),
      loot: { timber: 0, clay: 0, ore: 0, grain: 0 }, departAt: s.time, arriveAt: s.time + 0.5,
    });
  };

  it('a beaten clan gets a new village under protection, which it loses by attacking', () => {
    const s = setTime(newGame(4), 100);
    const id = s.tribeOrder[0];
    conquer(s, clanVillage(s));
    advance(s, 101);
    const [v] = villagesOf(s, id);
    expect(s.tribes[id]).toMatchObject({ restarts: 1 });
    expect(distance(v, middleOf(s))).toBeGreaterThanOrEqual(s.world.heart! + START_MARGIN - 1);
    expect(isSafe(s, id)).toBe(true);
    s.villages.v1.troops = units({ axe: 50 });
    expect(checkSend(s, 'v1', v.id, units({ axe: 50 }), 'raid')).toMatchObject({ ok: false, reason: expect.stringMatching(/protected/) });
    setTime(s, s.time + SAFE_HOURS);
    expect(isSafe(s, id)).toBe(false);
  });

  it('so does the player, but not in Ironman', () => {
    for (const ironman of [false, true]) {
      const s = setTime(newGame(4, 'normal', 'norse', { ironman }), 100);
      conquer(s, s.villages.v1);
      advance(s, 101);
      expect(s.outcome?.kind).toBe(ironman ? 'defeat' : undefined);
      expect(villagesOf(s, 'player')).toHaveLength(ironman ? 0 : 1);
      if (!ironman) {
        expect(isSafe(s, 'player')).toBe(true);
        expect(s.warlord.homeId).toBe(villagesOf(s, 'player')[0].id);
      }
    }
  });
});

describe('saves from before armies of thousands', () => {
  it('open with five times the troops, on their old land', () => {
    const now = newGame(4);
    delete now.world.heart;
    now.villages.v1.troops = units({ axe: 20, noble: 1 });
    now.villages.v1.training.barracks = [{ unitId: 'spear', remaining: 3, count: 4 }];
    const strip = <T,>(x: T): T => JSON.parse(JSON.stringify(x, (k, v) => (k === 'warden' || k === 'knight' ? undefined : v)));
    const old = strip({ ...now, version: 12 }) as unknown as GameState;
    expect('warden' in old.villages.v1.troops).toBe(false);
    const s = migrate(old)!;
    expect(s.version).toBe(SAVE_VERSION);
    expect(s.villages.v1.troops).toEqual(units({ axe: 100, noble: 1 }));
    expect(s.villages.v1.training.barracks[0]).toMatchObject({ remaining: 15, count: 20 });
    // The save itself is left alone, and the old land keeps its peace.
    expect(old.villages.v1.troops.axe).toBe(20);
    advance(s, 30);
    expect(Object.values(s.villages).every((v) => v.wrathAt === undefined)).toBe(true);
    expect(Object.values(s.villages).every((v) => Object.values(v.troops).every(Number.isFinite))).toBe(true);
  });
});
