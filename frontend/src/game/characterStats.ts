import {
  ITEM_CATALOG,
  type CharacterBaseStats,
  type EquipmentSlotId,
  type InventoryStack,
} from "@/game/schemas";

export interface DerivedCharacterStats {
  // Vitals & progression
  level: number;
  xp: number;
  xpToNextLevel: number;
  ap: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  stamina: number;
  maxStamina: number;

  // Primary stats (effective totals including equipment modifiers)
  str: number;
  int: number;
  dex: number;
  will: number;
  luck: number;

  // Defensive stats
  defense: number;
  protection: number;
  protectionReductionPct: number;
  magicDefense: number;
  magicProtection: number;
  magicProtectionReductionPct: number;

  // Offensive & combat stats
  minDamage: number;
  maxDamage: number;
  magicAttack: number;
  injuryRateMin: number; // %
  injuryRateMax: number; // %
  critical: number; // %
  balance: number; // % (capped at 80%)
  armorPierce: number;
}

export interface CombatDamageRoll {
  damage: number;
  isCrit: boolean;
  injuryDamage: number;
}

const SQRT2 = Math.SQRT2;
const TEN_SQRT2 = 10 * SQRT2;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/**
 * Mabinogi logarithmic Protection / Magic Protection damage-reduction formula:
 *   reduction% = (100 / sqrt(2)) * log10((prot + 10*sqrt(2)) / (10*sqrt(2)))
 * Reaches 100% at protection >= 358.
 */
export function computeProtectionReductionPct(protection: number): number {
  if (protection <= 0) {
    return 0;
  }
  const pct = (100 / SQRT2) * Math.log10((protection + TEN_SQRT2) / TEN_SQRT2);
  return round1(clamp(pct, 0, 100));
}

/**
 * Mabinogi Dexterity-to-Balance diminishing returns curve (inverse of
 * DEX = 20.34565 / 2^(B / -8.728944) - 9.814582), capped at +50% from DEX.
 */
export function computeBalanceFromDex(dex: number): number {
  const ratio = (Math.max(0, dex) + 9.814582) / 20.34565;
  if (ratio <= 1) {
    return 0;
  }
  const bal = 8.728944 * Math.log2(ratio);
  return clamp(bal, 0, 50);
}

/**
 * Experience required to advance from `level` to `level + 1`.
 */
export function xpRequiredForLevel(level: number): number {
  const clampedLevel = Math.max(1, Math.floor(level));
  return Math.round(100 * Math.pow(clampedLevel, 1.35));
}

/**
 * Computes all 21 Mabinogi-inspired RPG character stats from base stats and
 * currently equipped items.
 *
 * Key Mabinogi rules implemented:
 * - First 10 points of STR/INT/DEX/WILL/LUCK do not contribute to derived combat bonuses.
 * - STR: +1 max melee dmg / 2.5, +1 min melee dmg / 3, +1 Defense / 10.
 * - INT: +1 Magic Attack / 5, +1 Magic Protection / 20.
 * - DEX: Balance curve (max 50%), +0.5% min / +1.0% max Injury per 10, +1 Armor Pierce / 15.
 * - WILL: +1.0% Critical / 10, +0.5% min / +2.0% max Injury per 10, +1 Magic Defense / 10.
 * - LUCK: +1.0% Critical / 5.
 * - Balance caps at 80%; Critical caps at 999.9%.
 */
export function computeDerivedCharacterStats(
  base: CharacterBaseStats,
  equipmentSlots: Record<EquipmentSlotId, InventoryStack | null>,
): DerivedCharacterStats {
  let bonusStr = 0;
  let bonusInt = 0;
  let bonusDex = 0;
  let bonusWill = 0;
  let bonusLuck = 0;

  let gearMinDmg = 0;
  let gearMaxDmg = 0;
  let gearMagicAtk = 0;
  let gearCrit = 0;
  let gearBalance = 0;
  let gearInjuryMin = 0;
  let gearInjuryMax = 0;
  let gearArmorPierce = 0;
  let gearDefense = 0;
  let gearProtection = 0;
  let gearMagicDefense = 0;
  let gearMagicProtection = 0;

  const hasWeaponEquipped = equipmentSlots.primaryWeapon !== null;

  for (const stack of Object.values(equipmentSlots)) {
    if (!stack) {
      continue;
    }
    const def = ITEM_CATALOG[stack.itemId];
    const b = def?.statBonuses;
    if (!b) {
      continue;
    }
    bonusStr += b.str ?? 0;
    bonusInt += b.int ?? 0;
    bonusDex += b.dex ?? 0;
    bonusWill += b.will ?? 0;
    bonusLuck += b.luck ?? 0;

    gearMinDmg += b.minDamage ?? 0;
    gearMaxDmg += b.maxDamage ?? 0;
    gearMagicAtk += b.magicAttack ?? 0;
    gearCrit += b.critical ?? 0;
    gearBalance += b.balance ?? 0;
    gearInjuryMin += b.injuryMin ?? 0;
    gearInjuryMax += b.injuryMax ?? 0;
    gearArmorPierce += b.armorPierce ?? 0;
    gearDefense += b.defense ?? 0;
    gearProtection += b.protection ?? 0;
    gearMagicDefense += b.magicDefense ?? 0;
    gearMagicProtection += b.magicProtection ?? 0;
  }

  const str = clamp(base.str + bonusStr, 0, 1500);
  const intStat = clamp(base.int + bonusInt, 0, 1500);
  const dex = clamp(base.dex + bonusDex, 0, 1500);
  const will = clamp(base.will + bonusWill, 0, 1500);
  const luck = clamp(base.luck + bonusLuck, 0, 1500);

  // First 10 points of primary stats do not contribute to derived combat bonuses
  const effStr = Math.max(0, str - 10);
  const effInt = Math.max(0, intStat - 10);
  const effDex = Math.max(0, dex - 10);
  const effWill = Math.max(0, will - 10);
  const effLuck = Math.max(0, luck - 10);

  // Unarmed fallback damage when no weapon is equipped
  const unarmedMin = hasWeaponEquipped ? 0 : 4;
  const unarmedMax = hasWeaponEquipped ? 0 : 9;

  const minDamage = Math.max(
    1,
    Math.floor(unarmedMin + gearMinDmg + effStr / 3),
  );
  const maxDamage = Math.max(
    minDamage,
    Math.floor(unarmedMax + gearMaxDmg + effStr / 2.5),
  );

  const magicAttack = Math.floor(effInt / 5 + gearMagicAtk);

  const defense = Math.floor(base.baseDefense + effStr / 10 + gearDefense);
  const protection = Math.floor(base.baseProtection + gearProtection);
  const protectionReductionPct = computeProtectionReductionPct(protection);

  const magicDefense = Math.floor(
    base.baseMagicDefense + effWill / 10 + gearMagicDefense,
  );
  const magicProtection = Math.floor(
    base.baseMagicProtection + effInt / 20 + gearMagicProtection,
  );
  const magicProtectionReductionPct =
    computeProtectionReductionPct(magicProtection);

  const injuryRateMin = round1(
    clamp(
      gearInjuryMin + (effDex / 10) * 0.5 + (effWill / 10) * 0.5,
      0,
      100,
    ),
  );
  const injuryRateMax = round1(
    clamp(
      Math.max(
        injuryRateMin,
        gearInjuryMax + (effDex / 10) * 1.0 + (effWill / 10) * 2.0,
      ),
      0,
      100,
    ),
  );

  // Critical: (Will - 10) / 10 + (Luck - 10) / 5 + gear (capped at 999.9%)
  const critical = round1(
    clamp(effWill / 10 + effLuck / 5 + gearCrit, 0, 999.9),
  );

  // Balance: DEX curve (0..50%) + weapon balance (or +30% unarmed), capped at 80%
  const baseBalance = hasWeaponEquipped ? gearBalance : 30 + gearBalance;
  const balance = Math.round(
    clamp(baseBalance + computeBalanceFromDex(dex), 0, 80),
  );

  // Armor Pierce: floor((DEX - 10) / 15) + gear
  const armorPierce = Math.floor(effDex / 15 + gearArmorPierce);

  return {
    level: base.level,
    xp: base.xp,
    xpToNextLevel: xpRequiredForLevel(base.level),
    ap: base.ap,
    hp: Math.round(base.hp),
    maxHp: Math.round(base.maxHp),
    mp: Math.round(base.mp),
    maxMp: Math.round(base.maxMp),
    stamina: Math.round(base.stamina),
    maxStamina: Math.round(base.maxStamina),
    str: Math.floor(str),
    int: Math.floor(intStat),
    dex: Math.floor(dex),
    will: Math.floor(will),
    luck: Math.floor(luck),
    defense,
    protection,
    protectionReductionPct,
    magicDefense,
    magicProtection,
    magicProtectionReductionPct,
    minDamage,
    maxDamage,
    magicAttack,
    injuryRateMin,
    injuryRateMax,
    critical,
    balance,
    armorPierce,
  };
}

/**
 * Rolls player physical melee damage using Mabinogi's Balance-weighted range,
 * Critical chance (reduced by target Protection * 2), Armor Pierce vs enemy Defense,
 * and enemy Protection percentage reduction.
 */
export function rollPlayerMeleeDamage(
  stats: DerivedCharacterStats,
  moveMultiplier: number,
  enemyDefense: number,
  enemyProtection: number,
  randomUnit: () => number,
): CombatDamageRoll {
  // Approximate bell-shaped Balance distribution using average of 2 uniform samples
  const balanceFrac = stats.balance / 100;
  const median =
    stats.minDamage + (stats.maxDamage - stats.minDamage) * balanceFrac;
  const spread = Math.max(
    stats.maxDamage - median,
    median - stats.minDamage,
  );
  const bellNoise = (randomUnit() + randomUnit() - 1) * 0.72;
  const rolledBase = clamp(
    median + bellNoise * spread,
    stats.minDamage,
    stats.maxDamage,
  );

  // Critical roll: effective crit rate reduced by 2% per point of target Protection (cap 30%+)
  const effectiveCritPct = clamp(stats.critical - enemyProtection * 2, 0, 50);
  const isCrit = randomUnit() * 100 < effectiveCritPct;
  const critMultiplier = isCrit ? 1.8 : 1.0;

  // Armor Pierce reduces enemy flat Defense (cannot go below 0)
  const effectiveEnemyDefense = Math.max(0, enemyDefense - stats.armorPierce);
  const afterDefense = Math.max(
    1,
    rolledBase * moveMultiplier * critMultiplier - effectiveEnemyDefense,
  );

  // Enemy Protection applies percentage mitigation
  const protReduction = computeProtectionReductionPct(enemyProtection) / 100;
  const finalDamage = Math.max(1, Math.round(afterDefense * (1 - protReduction)));

  // Injury rate rolled between min & max (reduced by 1% per enemy protection)
  const effInjMin = Math.max(0, stats.injuryRateMin - enemyProtection);
  const effInjMax = Math.max(effInjMin, stats.injuryRateMax - enemyProtection);
  const injPct = effInjMin + (effInjMax - effInjMin) * randomUnit();
  const injuryDamage = Math.round(finalDamage * (injPct / 100));

  return { damage: finalDamage, isCrit, injuryDamage };
}

/**
 * Computes incoming physical damage after player Defense, Protection %, and
 * optional right-click sword defend mitigation.
 */
export function computeIncomingPhysicalDamage(
  rawDamage: number,
  stats: DerivedCharacterStats,
  defending: boolean,
  defendMultiplier: number,
): number {
  const afterDef = Math.max(1, rawDamage - stats.defense);
  const protMult = 1 - stats.protectionReductionPct / 100;
  const afterProt = Math.max(1, afterDef * protMult);
  const finalVal = defending ? afterProt * defendMultiplier : afterProt;
  return Math.max(1, Math.round(finalVal));
}

/**
 * Applies gained XP to a character's base stats (mutates draft or returns level-up count).
 * Each level grants +1 AP, Mabinogi-style base stat growth, and restores HP/MP/Stamina.
 */
export function applyCharacterXpGain(
  base: CharacterBaseStats,
  amount: number,
): { levelsGained: number; apGained: number } {
  if (amount <= 0 || base.level >= 200) {
    return { levelsGained: 0, apGained: 0 };
  }

  base.xp += Math.round(amount);
  let levelsGained = 0;
  let apGained = 0;

  while (base.level < 200) {
    const needed = xpRequiredForLevel(base.level);
    if (base.xp < needed) {
      break;
    }
    base.xp -= needed;
    base.level += 1;
    levelsGained += 1;
    apGained += 1;
    base.ap += 1;

    // Level-up base growth
    base.maxHp += 5;
    base.maxMp += 3;
    base.maxStamina += 4;
    base.str += 2;
    base.int += 1;
    base.dex += 1.5;
    base.will += 1.5;
    base.luck += 1;

    // Level-up restores vitals cleanly (as in Mabinogi)
    base.hp = base.maxHp;
    base.mp = base.maxMp;
    base.stamina = base.maxStamina;
  }

  return { levelsGained, apGained };
}
