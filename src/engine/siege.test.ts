import { describe, expect, it } from 'vitest';
import { CULTURES } from '../data/cultures';
import { emptyUnits, type UnitCounts } from '../data/units';
import { combatTable, playAiGame } from './balance';
import { catapultDamage, defensePower, ramDamage } from './combat/simulate';
import { cultureMods } from './realm';

const units = (u: Partial<UnitCounts>): UnitCounts => ({ ...emptyUnits(), ...u });

describe('three kinds of attack', () => {
  it('weights each defender by what it is attacked with', () => {
    // Spearmen hold cavalry best, Swordsmen infantry, and Archers are weak against archers.
    const spears = units({ spear: 10 });
    const swords = units({ sword: 10 });
    expect(defensePower(spears, units({ lightCav: 1 }), 0)).toBeGreaterThan(defensePower(swords, units({ lightCav: 1 }), 0));
    expect(defensePower(swords, units({ axe: 1 }), 0)).toBeGreaterThan(defensePower(spears, units({ axe: 1 }), 0));
    const archers = units({ archer: 10 });
    expect(defensePower(archers, units({ mountedArcher: 1 }), 0)).toBeLessThan(defensePower(archers, units({ axe: 1 }), 0));
  });

  it('blends the defense values in proportion to the attack', () => {
    const d = units({ spear: 10 });
    const inf = defensePower(d, units({ axe: 10 }), 0);
    const cav = defensePower(d, units({ lightCav: 6 }), 0); // 6 × 75 = 450 = 10 × 45
    const mixed = defensePower(d, units({ axe: 10, lightCav: 6 }), 0);
    expect(mixed).toBeCloseTo((inf + cav) / 2, 5);
  });
});

describe('siege', () => {
  it('rams knock down more of a low wall than a high one', () => {
    expect(ramDamage(0, 5)).toBe(0);
    expect(ramDamage(10, 0)).toBe(0);
    expect(ramDamage(45, 2)).toBe(2); // capped at the wall's level
    expect(ramDamage(45, 10)).toBeCloseTo(45 / 35, 5);
    expect(ramDamage(45, 10, 1.5)).toBeGreaterThan(ramDamage(45, 10));
  });

  it('rams lower the defense of a walled village', () => {
    const d = units({ spear: 50 });
    expect(defensePower(d, units({ axe: 20, ram: 20 }), 8)).toBeLessThan(defensePower(d, units({ axe: 20 }), 8));
  });

  it('catapults need more shots for bigger buildings', () => {
    expect(catapultDamage(10, 5)).toBe(0);
    expect(catapultDamage(30, 5)).toBe(1);
    expect(catapultDamage(500, 3)).toBe(3);
    expect(catapultDamage(60, 2)).toBeGreaterThan(catapultDamage(60, 10));
  });
});

describe('cultures', () => {
  it('give bonuses only, each on its own side', () => {
    const neutral = cultureMods(null, null);
    for (const c of Object.values(CULTURES)) {
      const m = cultureMods(c, c);
      expect(m.att).toBe(1);
      expect(m.def).toBe(1);
      for (const v of [...Object.values(m.attClass), ...Object.values(m.defClass), m.attMounted, m.wallFactor, m.envoy, m.carry]) {
        expect(v).toBeGreaterThanOrEqual(1);
        expect(v).toBeLessThanOrEqual(1.35);
      }
    }
    expect(cultureMods(CULTURES.slavs, null).wallFactor).toBe(neutral.wallFactor);
    expect(cultureMods(null, CULTURES.slavs).wallFactor).toBeGreaterThan(1);
    expect(cultureMods(CULTURES.norse, null).carry).toBeGreaterThan(1);
  });
});

describe('balance smoke test (a small version of npm run balance)', () => {
  it('keeps each culture within the combat bounds', () => {
    const { rows } = combatTable(300);
    for (const r of rows) {
      // Never far ahead on both sides at once.
      expect(Math.min(r.attackEdge, r.defenseEdge)).toBeLessThan(0.04);
      // No speciality worth more than 12% of an army.
      expect(Math.max(r.attackEdge, r.defenseEdge)).toBeLessThan(0.12);
      if (r.specialty) {
        expect(r.specialty.edge).toBeGreaterThan(0.015);
        expect(r.specialty.edge).toBeLessThan(0.12);
      }
    }
  }, 60_000);

  it('lets every culture grow in an AI-only game', () => {
    const results = [0, 1].flatMap((s) => playAiGame(s, 100));
    for (const r of results) expect(r.pop[100] ?? 0).toBeGreaterThan(0);
  }, 60_000);
});
