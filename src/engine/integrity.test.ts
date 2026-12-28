import { describe, expect, it } from 'vitest';
import { zeroResources } from '../data/resources';
import { defaultPlan } from '../data/tactics';
import { emptyUnits, UNITS, type UnitCounts } from '../data/units';
import { villageUnder } from '../ui/map/mapDraw';
import { copyState } from './actions';
import { newClanPlan } from './aiIntel';
import { checkUpgrade, enqueueUpgrade } from './construction';
import { captureVillage } from './conquest';
import { marchesFrom, oasesHeldBy, takeMovement, villagesOf, withLookup } from './lookup';
import { newGame } from './newGame';
import { createRng } from './rng';
import { setTime, withoutRivals } from './testing';
import { advance, settle } from './time';
import type { GameState, Movement, Village } from './types';
import { netProduction, storageCaps, store } from './village';

/* Rules that hold whatever happens: nothing is lost, leaked or left waiting by accident. */

const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });
const quiet = (seed = 5): GameState => setTime(withoutRivals(newGame(seed)), 10);
const camp = (s: GameState, n = 0): Village => s.villageOrder.map((id) => s.villages[id]).filter((v) => v.barbarian && !v.relic)[n];
const clanVillage = (s: GameState, id = s.tribeOrder[0]) => villagesOf(s, id)[0];
let next = 0;
function march(s: GameState, m: Partial<Movement> & Pick<Movement, 'kind' | 'homeId' | 'toId'>): Movement {
  const full: Movement = { id: `m${9000 + next++}`, fromId: m.homeId, troops: emptyUnits(), loot: zeroResources(), departAt: s.time, arriveAt: s.time + 0.5, ...m };
  s.movements.push(full);
  return full;
}

describe('the index of villages and armies', () => {
  it('gives the same answers as looking everywhere, through sends, arrivals and captures', () => {
    const s = newGame(7, 'hard', 'norse', { observer: true });
    const look = () => {
      for (const id of s.tribeOrder) expect(villagesOf(s, id).map((v) => v.id)).toEqual(s.villageOrder.filter((v) => s.villages[v].owner === id));
      for (const id of s.villageOrder) {
        expect(marchesFrom(s, id).map((m) => m.id)).toEqual(s.movements.filter((m) => m.homeId === id).map((m) => m.id));
        expect(oasesHeldBy(s, id)).toEqual([]);
      }
    };
    const a = clanVillage(s);
    const b = clanVillage(s, s.tribeOrder[1]);
    withLookup(s, () => {
      look();
      const one = march(s, { kind: 'raid', homeId: a.id, toId: b.id });
      march(s, { kind: 'raid', homeId: b.id, toId: a.id });
      look();
      takeMovement(s, one);
      march(s, { kind: 'scout', homeId: a.id, toId: b.id });
      look();
      captureVillage(s, b, a.owner, emptyUnits(), createRng(1), []);
      look();
    });
  });

  it('copies a state in full, sharing only what never changes', () => {
    const s = newGame(7);
    march(s, { kind: 'raid', homeId: 'v1', toId: camp(s).id });
    const c = copyState(s);
    expect(c).toEqual(structuredClone(s));
    expect(c.villages.v1.resources).not.toBe(s.villages.v1.resources);
    expect(c.movements[0].troops).not.toBe(s.movements[0].troops);
  });
});

describe('stores', () => {
  it('never throw away stock already above what they hold', () => {
    const s = quiet();
    const v = s.villages.v1;
    const cap = storageCaps(v).timber;
    v.resources = { timber: cap + 700, clay: cap - 30, ore: 0, grain: 0 };
    expect(store(v, { timber: 50, clay: 50, ore: 50, grain: 50 })).toEqual({ timber: 0, clay: 30, ore: 50, grain: 50 });
    expect(v.resources.timber).toBe(cap + 700);
  });

  it('keep it too when raiders come home with loot', () => {
    const s = quiet();
    const v = s.villages.v1;
    const cap = storageCaps(v).timber;
    v.resources.timber = cap + 700;
    march(s, { kind: 'return', homeId: 'v1', toId: 'v1', fromId: camp(s).id, troops: units({ axe: 5 }), loot: { ...zeroResources(), timber: 100 } });
    advance(s, s.time + 0.6);
    expect(v.resources.timber).toBe(cap + 700);
    expect(v.troops.axe).toBe(5);
  });
});

describe('builders', () => {
  it('take up waiting work when a siege wrecks what they were building', () => {
    const s = quiet();
    const v = s.villages.v1;
    Object.assign(v.buildings, { hall: 5, wall: 6, warehouse: 12, granary: 12, watchtower: 0 });
    v.fields = { timber: 8, clay: 8, ore: 8, grain: 14 };
    v.resources = { timber: 9000, clay: 9000, ore: 9000, grain: 9000 };
    enqueueUpgrade(s, v, { type: 'building', id: 'wall' });
    enqueueUpgrade(s, v, { type: 'building', id: 'warehouse' });
    enqueueUpgrade(s, v, { type: 'field', kind: 'clay' });
    expect(v.queue.map((q) => q.finishAt !== undefined)).toEqual([true, true, false]);
    march(s, { kind: 'assault', homeId: clanVillageOf(s).id, toId: 'v1', troops: units({ axe: 3000, ram: 200 }), plan: defaultPlan('assault'), arriveAt: s.time + 0.001 });
    advance(s, s.time + 0.002);
    expect(v.buildings.wall).toBeLessThan(6);
    expect(v.queue.map((q) => q.target.type === 'building' && q.target.id === 'wall')).not.toContain(true);
    expect(v.queue.every((q) => q.finishAt !== undefined)).toBe(true);
  });
});

/** withoutRivals leaves no clans: a barbarian village stands in as the attacker's home. */
const clanVillageOf = (s: GameState) => camp(s, 3);

describe('time', () => {
  it('pays each hour at the rate of its own season', () => {
    const s = setTime(withoutRivals(newGame(5)), 71.5); // the last half hour of autumn
    const v = s.villages.v1;
    v.fields.grain = 10;
    v.resources = zeroResources();
    const autumn = netProduction(s, v).grain;
    s.time = 72; // winter begins
    expect(netProduction(s, v).grain).toBeLessThan(autumn);
    settle(s, v, 72, []);
    expect(v.resources.grain).toBeCloseTo(autumn / 2, 6);
  });

  it('gives an army a new home when its village falls in the same moment it returns', () => {
    const s = setTime(newGame(5), 100);
    const [a, b] = s.tribeOrder;
    const home = clanVillage(s, a);
    const attacker = clanVillage(s, b);
    s.pacts = [];
    home.troops = emptyUnits();
    home.loyalty = 5;
    const second = camp(s, 5);
    second.owner = a;
    second.barbarian = undefined;
    second.troops = emptyUnits();
    march(s, { kind: 'assault', homeId: attacker.id, toId: home.id, troops: units({ axe: 500, noble: 3 }), plan: defaultPlan('assault'), arriveAt: 100.25 });
    march(s, { kind: 'return', homeId: home.id, toId: home.id, fromId: attacker.id, troops: units({ lightCav: 77 }), arriveAt: 100.25 });
    advance(s, 100.3);
    expect(home.owner).toBe(b);
    expect(home.troops.lightCav).toBe(0);
    expect(second.troops.lightCav).toBe(77);
  });

  it('lets the Watchtower warn the very moment an army comes into view', () => {
    const s = quiet();
    s.villages.v1.buildings.watchtower = 1; // sees one hour ahead
    march(s, { kind: 'raid', homeId: camp(s).id, toId: 'v1', troops: units({ axe: 9 }), plan: defaultPlan('raid'), arriveAt: 11.3 });
    advance(s, 10.29);
    expect(s.movements[0].spotted).toBeUndefined();
    advance(s, 10.31);
    expect(s.movements[0].spotted).toBe(true);
    expect(s.log.at(-1)).toMatchObject({ kind: 'warning', at: 10.3 });
  });

  it('feeds and starves people alike whatever the speed of resources', () => {
    const at = (produce: number, axe: number, grain: number) => {
      const s = setTime(withoutRivals(newGame(5, 'normal', 'norse', { speed: { preset: 'custom', world: 10, build: 10, train: 10, march: 10, produce } })), 10);
      s.villages.v1.resources = { timber: 500, clay: 500, ore: 500, grain };
      s.villages.v1.troops = units({ axe });
      return s;
    };
    // The land yields 30 grain an hour; a couple of people live there.
    const grain = Math.round(netProduction(at(10, 0, 0), at(10, 0, 0).villages.v1, false).grain);
    // An Axeman eats a tenth of a grain. Two mouths too many: two leave, not one or ten.
    const spare = Math.round(grain / UNITS.axe.upkeep);
    const left = [2, 10, 50].map((produce) => {
      const s = at(produce, spare + 2, 0);
      advance(s, 11);
      return s.villages.v1.troops.axe;
    });
    expect(left).toEqual([spare, spare, spare]);
    // Grain for five more: a field that brings two more people may be built.
    const ok = [1, 10, 100].map((produce) => {
      const s = at(produce, spare - 50, 500);
      return checkUpgrade(s, s.villages.v1, { type: 'field', kind: 'timber' }).ok;
    });
    expect(ok).toEqual([true, true, true]);
  });
});

describe('what the player hears', () => {
  it('is not cluttered by the merchants of other clans', () => {
    const s = setTime(newGame(5), 10);
    const a = clanVillage(s);
    march(s, { kind: 'trade', homeId: a.id, toId: a.id, merchants: 2, loot: { ...zeroResources(), timber: 100 } });
    advance(s, 10.6);
    expect(s.log.filter((e) => e.kind === 'trade')).toEqual([]);
  });

  it('is nothing about scouts that reach a village of their own', () => {
    const s = quiet();
    const c = camp(s);
    march(s, { kind: 'scout', homeId: 'v1', toId: c.id, troops: units({ scout: 6 }) });
    c.owner = 'player';
    c.barbarian = undefined;
    c.troops = units({ scout: 50 });
    advance(s, 10.6);
    expect(c.troops.scout).toBe(56);
    expect(s.reports).toEqual([]);
  });

  it('is where the Hero lives, even if the village falls while they are away', () => {
    const s = setTime(newGame(5), 100);
    const v = s.villages.v1;
    const other = camp(s, 4);
    other.owner = 'player';
    other.barbarian = undefined;
    s.warlord.away = true;
    march(s, { kind: 'return', homeId: 'v1', toId: 'v1', fromId: other.id, troops: units({ axe: 3 }), warlord: true, arriveAt: 105 });
    const health = s.warlord.health;
    captureVillage(s, v, s.tribeOrder[0], emptyUnits(), createRng(1), []);
    expect(s.warlord).toMatchObject({ homeId: other.id, away: true, health });
    expect(s.movements[0].homeId).toBe(other.id);
  });
});

it('a clan’s plan survives a trip through a file', () => {
  expect(JSON.parse(JSON.stringify(newClanPlan()))).toEqual(newClanPlan());
});

it('on the map, a click finds the village under its picture, and a village’s own tile always wins', () => {
  const s = newGame(5);
  const v = s.villages.v1;
  expect(villageUnder(s, v.x + 0.5, v.y + 0.5, 30)?.id).toBe('v1');
  // The roofs of a big village reach over its tile; from far away it is a dot and they don't.
  v.fields = { timber: 20, clay: 20, ore: 20, grain: 20 };
  v.buildings.hall = 20;
  expect(villageUnder(s, v.x + 0.5, v.y - 0.3, 30)?.id).toBe('v1');
  expect(villageUnder(s, v.x + 0.5, v.y - 0.3, 6)?.id).not.toBe('v1');
  const c = camp(s);
  c.x = v.x;
  c.y = v.y - 1;
  expect(villageUnder(s, v.x + 0.5, v.y - 0.3, 30)?.id).toBe(c.id);
});
