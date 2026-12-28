import { nextHour } from '../engine/testing';
import { describe, expect, it } from 'vitest';
import { newGame } from '../engine/newGame';
import { applyAction } from '../engine/actions';
import { OLDEST_SAVE } from '../engine/migrate';
import { SAVE_VERSION, type GameState } from '../engine/types';
import { createSaveService, exportGame, importGame, ironSlot, isCompatible, memoryStorage } from './persistence';

const game = (ironman = false, id = 'gA') => newGame(7, 'normal', 'slavs', { ironman, gameId: id });
const endTurn = (g: GameState) => {
  const r = applyAction(g, nextHour(g));
  if (!r.ok) throw new Error(r.error);
  return r.state;
};

describe('save slots', () => {
  it('autosaves a normal game to the autosave slot and lists it', async () => {
    const saves = createSaveService(memoryStorage());
    const g = endTurn(game());
    await saves.autosave(g);
    const list = await saves.list();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ slot: 'auto', gameId: 'gA', culture: 'slavs', day: g.time, ironman: false, version: SAVE_VERSION });
    expect((await saves.latest())?.slot).toBe('auto');
  });

  it('loads a manual save back as it was, even after playing on', async () => {
    const saves = createSaveService(memoryStorage());
    const g = game();
    const saved = await saves.saveTo(g, 'slot2', 'Before the war');
    expect(saved.ok && saved.value.name).toBe('Before the war');
    const later = endTurn(endTurn(g));
    await saves.autosave(later);
    const back = await saves.load('slot2');
    expect(back.ok && back.value.time).toBe(g.time);
    expect((await saves.list()).map((m) => m.slot).sort()).toEqual(['auto', 'slot2']);
  });

  it('refuses unknown slots and deletes saves', async () => {
    const saves = createSaveService(memoryStorage());
    expect((await saves.saveTo(game(), 'slot9')).ok).toBe(false);
    await saves.saveTo(game(), 'slot1');
    await saves.remove('slot1');
    expect(await saves.list()).toEqual([]);
    expect((await saves.load('slot1')).ok).toBe(false);
  });

  it('marks saves from another version as incompatible and will not load them', async () => {
    const kv = memoryStorage();
    const saves = createSaveService(kv);
    const old = { ...game(), version: OLDEST_SAVE - 1 } as unknown as GameState;
    await saves.autosave(old);
    const [meta] = await saves.list();
    expect(isCompatible(meta)).toBe(false);
    expect(await saves.latest()).toBeNull();
    expect((await saves.load('auto')).ok).toBe(false);
  });
});

describe('older saves', () => {
  it('a save from before alliances opens, its relic race kept by the clan that ran it', async () => {
    const kv = memoryStorage();
    const saves = createSaveService(kv);
    const { alliances: _none, ...before } = game();
    await saves.autosave({ ...before, version: 10, relicRace: { owner: 't1', since: 0 } } as unknown as GameState);
    expect((await saves.latest())?.version).toBe(10);
    const r = await saves.load('auto');
    expect(r.ok && r.value).toMatchObject({ version: SAVE_VERSION, alliances: {}, relicRace: { side: 't1' } });
    if (r.ok) expect(endTurn(r.value).time).toBeGreaterThan(before.time);
  });

  it('alliances from before tags and pages get them, with their members and wars kept', async () => {
    const saves = createSaveService(memoryStorage());
    const now = game();
    const { tag: _t, motto: _m, about: _a, posts: _p, joined: _j, history: _h, ...old } = Object.values(now.alliances)[0];
    const war = now.tribeOrder.find((id) => !now.tribes[id].alliance)!;
    await saves.autosave({ ...now, version: 11, alliances: { [old.id]: { ...old, target: war } } } as unknown as GameState);
    const r = await saves.load('auto');
    if (!r.ok) throw new Error('did not load');
    const a = r.value.alliances[old.id];
    expect(a).toMatchObject({ name: old.name, members: old.members, target: war, posts: {} });
    expect(a.tag.length).toBeGreaterThan(1);
    expect(a.about).toBeTruthy();
    expect(Object.keys(a.joined).sort()).toEqual([...old.members].sort());
    expect(endTurn(r.value).alliances[old.id].history.length).toBeGreaterThan(0);
  });
});

describe('ironman', () => {
  it('keeps one save of its own and refuses manual saves and exports', async () => {
    const saves = createSaveService(memoryStorage());
    const g = game(true, 'gIron');
    await saves.autosave(g);
    expect((await saves.list()).map((m) => m.slot)).toEqual([ironSlot('gIron')]);
    expect((await saves.saveTo(g, 'slot1')).ok).toBe(false);
    expect(exportGame(g).ok).toBe(false);
  });

  it('erases the save when the tribe is defeated, and keeps it after a victory', async () => {
    const saves = createSaveService(memoryStorage());
    const g = game(true, 'gIron');
    await saves.autosave(g);
    await saves.autosave({ ...g, outcome: { kind: 'defeat', at: g.time } });
    expect(await saves.list()).toEqual([]);
    expect((await saves.load(ironSlot('gIron'))).ok).toBe(false);

    const won = game(true, 'gWin');
    await saves.autosave({ ...won, outcome: { kind: 'dominion', at: won.time } });
    expect((await saves.list()).map((m) => m.slot)).toEqual([ironSlot('gWin')]);
  });

  it('runs ironman and normal games side by side without touching each other', async () => {
    const saves = createSaveService(memoryStorage());
    await saves.autosave(game(false, 'gA'));
    await saves.autosave(game(true, 'gB'));
    expect((await saves.list()).map((m) => m.slot).sort()).toEqual(['auto', ironSlot('gB')]);
  });
});

describe('export and import', () => {
  it('round-trips a game through a file', () => {
    const g = endTurn(game());
    const file = exportGame(g);
    expect(file.ok).toBe(true);
    const back = importGame(file.ok ? file.value : '');
    expect(back.ok).toBe(true);
    if (back.ok) {
      expect(back.value.time).toBe(g.time);
      expect(back.value.villageOrder).toEqual(g.villageOrder);
      expect(back.value.ironman).toBe(false);
    }
  });

  it('rejects files that are not games, from other versions, or damaged', () => {
    expect(importGame('not json').ok).toBe(false);
    expect(importGame('{"hello":1}').ok).toBe(false);
    const g = game();
    expect(importGame(JSON.stringify({ emberwild: true, version: OLDEST_SAVE - 1, game: { ...g, version: OLDEST_SAVE - 1 } })).ok).toBe(false);
    const broken = { ...g, villageOrder: [...g.villageOrder, 'nowhere'] };
    expect(importGame(JSON.stringify({ emberwild: true, version: SAVE_VERSION, game: broken })).ok).toBe(false);
  });
});
