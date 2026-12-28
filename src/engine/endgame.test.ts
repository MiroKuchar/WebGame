import { describe, expect, it } from 'vitest';
import { DOMINION_HOLD_HOURS } from '../data/alliances';
import { RELIC_HOLD_HOURS, RELIC_IDS } from '../data/relics';
import { applyAction } from './actions';
import { armySpeed, checkVictory } from './drills';
import { checkTrain } from './army';
import { checkUpgrade, netProduction } from './village';
import { newGame } from './newGame';
import { QUEST_TEXTS } from '../data/quests';
import { realmMods, relicLeader } from './realm';
import { questDone } from './quests';
import { checkSend } from './army';
import { nextHour, setTime, withoutRivals } from './testing';
import type { GameAction, GameEvent, GameState, Village } from './types';
import { distance, middleOf, terrainAt } from './world';
import { CULTURE_IDS, CULTURES } from '../data/cultures';
import { emptyUnits } from '../data/units';
import { START_MARGIN } from '../data/worldSize';

const run = (state: GameState, action: GameAction): GameState => {
  const r = applyAction(state, action);
  if (!r.ok) throw new Error(r.error);
  return r.state;
};
const shrines = (s: GameState): Village[] => s.villageOrder.map((id) => s.villages[id]).filter((v) => v.relic);
const give = (_s: GameState, v: Village, owner: Village['owner']) => {
  v.owner = owner;
  v.barbarian = undefined;
};

describe('cultures', () => {
  it('every culture trains the same units', () => {
    for (const culture of CULTURE_IDS) {
      const s = withoutRivals(newGame(1, 'normal', culture));
      const v = s.villages.v1;
      Object.assign(v.buildings, { hall: 10, barracks: 5, stable: 5, workshop: 3, warehouse: 10, granary: 10 });
      v.resources = { timber: 9000, clay: 9000, ore: 9000, grain: 9000 };
      for (const u of ['spear', 'sword', 'axe', 'archer', 'scout', 'lightCav', 'mountedArcher', 'heavyCav', 'ram', 'catapult'] as const) {
        expect(checkTrain(s, v, u, 1).ok).toBe(true);
      }
    }
  });

  it('each culture gets its own small edge', () => {
    const g = (c: (typeof CULTURE_IDS)[number]) => newGame(1, 'normal', c);
    const norse = g('norse');
    const slavs = g('slavs');
    const magyars = g('magyars');
    const franks = g('franks');
    const celts = g('celts');
    const camp = Object.values(norse.villages).find((v) => v.barbarian)!;
    // Norse: infantry hits harder and carries more.
    expect(realmMods(norse, 'player', camp).attClass.infantry).toBeGreaterThan(1);
    expect(realmMods(norse, 'player', camp).carry).toBeGreaterThan(1);
    expect(realmMods(slavs, 'player', camp).carry).toBe(1);
    // Slavs: cheaper wall that counts more.
    const wall = (s: GameState) => checkUpgrade(s, s.villages.v1, { type: 'building', id: 'wall' }).cost.clay;
    expect(wall(slavs)).toBeLessThan(wall(norse));
    expect(realmMods(slavs, camp.owner, slavs.villages.v1).wallFactor).toBeGreaterThan(1);
    expect(realmMods(norse, camp.owner, norse.villages.v1).wallFactor).toBe(1);
    // Magyars: mounted units hit harder and ride faster.
    expect(realmMods(magyars, 'player', camp).attMounted).toBeGreaterThan(1);
    const riders = { ...emptyUnits(), lightCav: 5 };
    const rideTo = (s: GameState) => checkSend(s, 'v1', camp.id, riders).travel;
    expect(armySpeed(riders, CULTURES[magyars.culture].mountedSpeed)).toBe(armySpeed(riders) + 1);
    expect(rideTo(magyars)).toBeLessThan(rideTo(norse));
    // Franks: faster building, stronger Nobles.
    const turns = (s: GameState) => checkUpgrade(s, s.villages.v1, { type: 'field', kind: 'timber' }).hours;
    const late = (s: GameState) => {
      s.villages.v1.buildings.hall = 1;
      return checkUpgrade(s, s.villages.v1, { type: 'building', id: 'warehouse' }).hours;
    };
    expect(turns(franks)).toBeLessThanOrEqual(turns(norse));
    expect(late(franks)).toBeLessThan(late(norse));
    expect(realmMods(franks, 'player', camp).envoy).toBeGreaterThan(realmMods(norse, 'player', camp).envoy);
    // Celts: stronger scouts and archers.
    expect(CULTURES.celts.scoutPower).toBeGreaterThan(CULTURES.norse.scoutPower ?? 1);
    expect(realmMods(norse, camp.owner, celts.villages.v1).defClass.ranged ?? 1).toBe(1);
    expect(realmMods(celts, camp.owner, celts.villages.v1).defClass.ranged).toBeGreaterThan(1);
  });

  it('village and tribe names follow their culture', () => {
    const s = newGame(5, 'hard', 'slavs');
    const ends = CULTURES.slavs.placeEnd;
    expect(ends.some((e) => s.villages.v1.name.endsWith(e))).toBe(true);
    for (const id of s.tribeOrder) {
      const t = s.tribes[id];
      expect(t.name.startsWith(CULTURES[t.culture].name + ' of ')).toBe(true);
      expect(CULTURES[t.culture].people).toContain(t.chieftain);
    }
    // Cultures are spread evenly: no culture leads another by more than one clan.
    const counts = CULTURE_IDS.map((c) => s.tribeOrder.filter((id) => s.tribes[id].culture === c).length);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    // Every clan has its own colour and capital name.
    expect(new Set(s.tribeOrder.map((id) => s.tribes[id].color)).size).toBe(s.tribeOrder.length);
    expect(new Set(s.tribeOrder.map((id) => s.tribes[id].name)).size).toBe(s.tribeOrder.length);
  });

  it('every rival tribe has a culture', () => {
    const s = newGame(4, 'hard');
    for (const id of s.tribeOrder) expect(CULTURE_IDS).toContain(s.tribes[id].culture);
  });
});

describe('relic shrines', () => {
  it('five shrines, one per relic, on open ground in the middle of the land, where nobody starts', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = newGame(seed, 'hard');
      const list = shrines(s);
      const middle = middleOf(s);
      for (const v of Object.values(s.villages)) if (v.owner !== 'barbarian') expect(distance(v, middle)).toBeGreaterThanOrEqual(s.world.heart! + START_MARGIN - 1);
      expect(list.map((v) => v.relic).sort()).toEqual([...RELIC_IDS].sort());
      for (const v of list) {
        expect(v.owner).toBe('barbarian');
        expect(distance(v, middle)).toBeLessThan(s.world.heart!);
        expect(['lake', 'mountain']).not.toContain(terrainAt(s.world, v.x, v.y));
      }
    }
  });

  it('shrine guardians never ride out as war parties', () => {
    let s = withoutRivals(newGame(2));
    for (const v of shrines(s)) v.barbarian!.grudge = 100;
    for (let i = 0; i < 40; i++) s = run(s, nextHour(s));
    const fromShrines = s.movements.filter((m) => s.villages[m.homeId]?.relic);
    expect(fromShrines).toHaveLength(0);
  });

  it('the Ember Crown raises production of its holder', () => {
    const s = withoutRivals(newGame(3));
    const before = netProduction(s, s.villages.v1).timber;
    give(s, shrines(s).find((v) => v.relic === 'crown')!, 'player');
    expect(netProduction(s, s.villages.v1).timber).toBe(Math.round(before * 1.1));
  });
});

describe('victory and defeat', () => {
  it('holding four relics starts a countdown; keeping them wins', () => {
    let s = newGame(5);
    const [a, b, c, d] = shrines(s);
    for (const v of [a, b, c, d]) give(s, v, 'player');
    expect(relicLeader(s)).toBe('player');
    s = run(s, nextHour(s));
    expect(s.relicRace?.side).toBe('player');
    for (let i = 0; i < RELIC_HOLD_HOURS && !s.outcome; i++) s = run(s, nextHour(s));
    expect(s.outcome?.kind).toBe('relicWin');
    // The game is over, but the player may keep playing.
    expect(applyAction(s, nextHour(s)).ok).toBe(false);
    s = run(s, { type: 'playOn' });
    expect(applyAction(s, nextHour(s)).ok).toBe(true);
  });

  it('losing a relic stops the countdown', () => {
    let s = withoutRivals(newGame(5));
    const [a, b, c, d] = shrines(s);
    for (const v of [a, b, c, d]) give(s, v, 'player');
    s = run(s, nextHour(s));
    s.villages[c.id].owner = 'barbarian';
    s = run(s, nextHour(s));
    expect(s.relicRace).toBeUndefined();
  });

  it('a rival tribe holding four relics long enough beats the player', () => {
    const s = newGame(6);
    const t = s.tribeOrder[0];
    for (const v of shrines(s).slice(0, 4)) give(s, v, t);
    const events: GameEvent[] = [];
    checkVictory(s, events);
    expect(s.relicRace?.side).toBe(t);
    setTime(s, s.time + RELIC_HOLD_HOURS);
    checkVictory(s, events);
    expect(s.outcome).toMatchObject({ kind: 'relicLoss', by: t });
  });

  it('dominion: 80% of the settled villages, held for a day', () => {
    const s = newGame(7);
    const events: GameEvent[] = [];
    const clans = s.villageOrder.map((id) => s.villages[id]).filter((v) => v.owner !== 'barbarian');
    const need = Math.ceil(0.8 * clans.length);
    const rivals = clans.filter((v) => v.owner !== 'player');
    for (const v of rivals.slice(0, need - 2)) v.owner = 'player';
    checkVictory(s, events);
    // One village short.
    expect(s.dominion).toBeUndefined();
    rivals[need - 2].owner = 'player';
    checkVictory(s, events);
    expect(s.dominion).toEqual({ side: 'player', since: s.time });
    setTime(s, s.time + DOMINION_HOLD_HOURS - 1);
    checkVictory(s, events);
    expect(s.outcome).toBeUndefined();
    setTime(s, s.time + 1);
    checkVictory(s, events);
    expect(s.outcome).toMatchObject({ kind: 'dominion', by: 'player' });
  });
});

describe('the guide', () => {
  it('a goal pays out only when done, then the next one starts', () => {
    let s = withoutRivals(newGame(8));
    expect(applyAction(s, { type: 'claimQuest' }).ok).toBe(false);
    s = run(s, { type: 'upgradeField', villageId: 'v1', kind: 'timber' });
    s = run(s, nextHour(s));
    const before = s.villages.v1.resources.timber;
    s = run(s, { type: 'claimQuest' });
    expect(s.quests.current).toBe(1);
    expect(s.villages.v1.resources.timber).toBe(Math.min(600, before + QUEST_TEXTS[0].reward));
  });

  it('goals are unique and none is done at the start', () => {
    const s = withoutRivals(newGame(9));
    expect(QUEST_TEXTS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(QUEST_TEXTS.map((q) => q.id)).size).toBe(QUEST_TEXTS.length);
    // The first goals are already testable on a fresh game: none is done yet.
    expect(QUEST_TEXTS.some((q) => questDone(s, q))).toBe(false);
  });
});
