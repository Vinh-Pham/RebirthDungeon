import { describe, expect, it } from "vitest";

import {
  applyCharacterXpGain,
  computeBalanceFromDex,
  computeDerivedCharacterStats,
  computeIncomingPhysicalDamage,
  computeProtectionReductionPct,
  rollPlayerMeleeDamage,
  xpRequiredForLevel,
} from "@/game/characterStats";
import { INITIAL_CHARACTER_STATS } from "@/game/schemas";

const EMPTY_EQUIPMENT = {
  headgear: null,
  body: null,
  gloves: null,
  leggings: null,
  accessory1: null,
  accessory2: null,
  primaryWeapon: null,
  secondaryWeapon: null,
};

describe("characterStats (Mabinogi RPG formulas)", () => {
  it("computes protection reduction percentage matching the logarithmic curve", () => {
    expect(computeProtectionReductionPct(0)).toBe(0);
    expect(computeProtectionReductionPct(1)).toBeCloseTo(2.1, 0);
    expect(computeProtectionReductionPct(5)).toBeCloseTo(9.3, 0);
    expect(computeProtectionReductionPct(360)).toBe(100);
  });

  it("computes DEX balance with diminishing returns capped at 50%", () => {
    expect(computeBalanceFromDex(10)).toBe(0);
    expect(computeBalanceFromDex(25)).toBeGreaterThan(5);
    expect(computeBalanceFromDex(25)).toBeLessThan(15);
    expect(computeBalanceFromDex(1200)).toBe(50);
  });

  it("derives all primary and secondary stats accurately with equipped broadsword", () => {
    const equipped = {
      ...EMPTY_EQUIPMENT,
      primaryWeapon: { itemId: "iron_broadsword", quantity: 1 },
    };
    const stats = computeDerivedCharacterStats(INITIAL_CHARACTER_STATS, equipped);

    // STR 25 -> eff 15 -> +5 min, +6 max, +1 defense; Iron Broadsword +12..24 dmg, +1 def
    expect(stats.minDamage).toBe(17);
    expect(stats.maxDamage).toBe(30);
    expect(stats.defense).toBe(4); // 2 base + 1 STR + 1 sword
    expect(stats.magicAttack).toBe(2); // (20 - 10) / 5
    expect(stats.magicDefense).toBe(2); // 1 base + floor((22 - 10) / 10)
    expect(stats.magicProtection).toBe(1); // 1 base + floor((20 - 10) / 20)
    expect(stats.armorPierce).toBe(3); // floor((25 - 10) / 15) + 2 sword
    expect(stats.critical).toBeCloseTo(14.8, 1); // 1.2 WILL + 1.6 LUCK + 12 sword
    expect(stats.balance).toBeGreaterThan(40);
    expect(stats.balance).toBeLessThanOrEqual(80);
    expect(stats.injuryRateMax).toBeGreaterThan(stats.injuryRateMin);
  });

  it("reduces incoming physical damage via defense, protection, and defending guard", () => {
    const stats = computeDerivedCharacterStats(
      INITIAL_CHARACTER_STATS,
      EMPTY_EQUIPMENT,
    );
    const unguarded = computeIncomingPhysicalDamage(15, stats, false, 0.35);
    const guarded = computeIncomingPhysicalDamage(15, stats, true, 0.35);

    expect(unguarded).toBeLessThan(15);
    expect(guarded).toBeLessThan(unguarded);
    expect(guarded).toBeGreaterThanOrEqual(1);
  });

  it("rolls melee damage using Balance, Armor Pierce, and Critical", () => {
    const equipped = {
      ...EMPTY_EQUIPMENT,
      primaryWeapon: { itemId: "iron_broadsword", quantity: 1 },
    };
    const stats = computeDerivedCharacterStats(INITIAL_CHARACTER_STATS, equipped);
    const critRoll = rollPlayerMeleeDamage(stats, 1.0, 2, 3, () => 0.01);
    const normalRoll = rollPlayerMeleeDamage(stats, 1.0, 2, 3, () => 0.99);

    expect(critRoll.isCrit).toBe(true);
    expect(normalRoll.isCrit).toBe(false);
    expect(critRoll.damage).toBeGreaterThan(0);
    expect(normalRoll.damage).toBeGreaterThan(0);
  });

  it("grants level up, AP, stat growth, and vital restore on XP gain", () => {
    const draft = { ...INITIAL_CHARACTER_STATS, hp: 50, mp: 20, stamina: 40 };
    const needed = xpRequiredForLevel(1);
    const res = applyCharacterXpGain(draft, needed + 20);

    expect(res.levelsGained).toBe(1);
    expect(res.apGained).toBe(1);
    expect(draft.level).toBe(2);
    expect(draft.xp).toBe(20);
    expect(draft.ap).toBe(6);
    expect(draft.maxHp).toBe(105);
    expect(draft.hp).toBe(105);
    expect(draft.mp).toBe(draft.maxMp);
    expect(draft.stamina).toBe(draft.maxStamina);
  });
});
