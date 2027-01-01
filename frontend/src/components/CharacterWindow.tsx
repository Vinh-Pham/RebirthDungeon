import { useMemo } from "react";
import {
  Droplets,
  Heart,
  Shield,
  Sparkles,
  Swords,
  TrendingUp,
  Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { computeDerivedCharacterStats } from "@/game/characterStats";
import { useGameStore } from "@/store/gameStore";

interface StatRowProps {
  label: string;
  value: string;
  hint?: string;
  tooltip: string;
}

function StatRow({ label, value, hint, tooltip }: StatRowProps) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <div className="flex cursor-help items-center justify-between gap-2 rounded-md px-2 py-1 text-xs transition-colors hover:bg-muted/60">
            <span className="font-medium tracking-wide text-muted-foreground">
              {label}
            </span>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono font-semibold text-foreground tabular-nums">
                {value}
              </span>
              {hint && (
                <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                  {hint}
                </span>
              )}
            </div>
          </div>
        }
      />
      <TooltipContent side="top" className="max-w-56 text-[11px]">
        {tooltip}
      </TooltipContent>
    </Tooltip>
  );
}

export function CharacterHeaderBadges() {
  const level = useGameStore((s) => s.characterBase.level);
  const ap = useGameStore((s) => s.characterBase.ap);

  return (
    <div className="flex items-center gap-1.5">
      <Badge variant="default" data-stat="level">
        LEVEL {level}
      </Badge>
      <Badge variant="secondary" data-stat="ap">
        AP {ap}
      </Badge>
    </div>
  );
}

export function CharacterWindowContent() {
  const characterBase = useGameStore((s) => s.characterBase);
  const equipmentSlots = useGameStore((s) => s.equipmentSlots);

  const stats = useMemo(
    () => computeDerivedCharacterStats(characterBase, equipmentSlots),
    [characterBase, equipmentSlots],
  );

  const hpPct = Math.round((stats.hp / Math.max(1, stats.maxHp)) * 100);
  const mpPct = Math.round((stats.mp / Math.max(1, stats.maxMp)) * 100);
  const staminaPct = Math.round(
    (stats.stamina / Math.max(1, stats.maxStamina)) * 100,
  );
  const xpPct = Math.round(
    (stats.xp / Math.max(1, stats.xpToNextLevel)) * 100,
  );

  return (
    <TooltipProvider delay={180}>
      <div className="flex flex-col gap-3">
        {/* Vitals & Progression Progress Bars: HP, MP, Stamina, XP */}
        <Card size="sm" className="bg-muted/20">
          <CardHeader>
            <CardTitle>Vitals &amp; Progression</CardTitle>
            <CardDescription>
              Life, mana, stamina reserves, and experience toward the next level
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1" data-stat-bar="hp">
              <Progress
                value={hpPct}
                className="gap-1.5"
                indicatorClassName="bg-stat-hp"
              >
                <ProgressLabel className="flex items-center gap-1.5 text-xs">
                  <Heart className="size-3.5 text-stat-hp" />
                  <span>HP</span>
                </ProgressLabel>
                <ProgressValue className="font-mono text-xs tabular-nums">
                  {() => `${stats.hp} / ${stats.maxHp}`}
                </ProgressValue>
              </Progress>
            </div>

            <div className="flex flex-col gap-1" data-stat-bar="mp">
              <Progress
                value={mpPct}
                className="gap-1.5"
                indicatorClassName="bg-stat-mp"
              >
                <ProgressLabel className="flex items-center gap-1.5 text-xs">
                  <Droplets className="size-3.5 text-stat-mp" />
                  <span>MP</span>
                </ProgressLabel>
                <ProgressValue className="font-mono text-xs tabular-nums">
                  {() => `${stats.mp} / ${stats.maxMp}`}
                </ProgressValue>
              </Progress>
            </div>

            <div className="flex flex-col gap-1" data-stat-bar="stamina">
              <Progress
                value={staminaPct}
                className="gap-1.5"
                indicatorClassName="bg-stat-stamina"
              >
                <ProgressLabel className="flex items-center gap-1.5 text-xs">
                  <Zap className="size-3.5 text-stat-stamina" />
                  <span>Stamina</span>
                </ProgressLabel>
                <ProgressValue className="font-mono text-xs tabular-nums">
                  {() => `${stats.stamina} / ${stats.maxStamina}`}
                </ProgressValue>
              </Progress>
            </div>

            <div className="flex flex-col gap-1" data-stat-bar="xp">
              <Progress
                value={xpPct}
                className="gap-1.5"
                indicatorClassName="bg-stat-xp"
              >
                <ProgressLabel className="flex items-center gap-1.5 text-xs">
                  <TrendingUp className="size-3.5 text-stat-xp" />
                  <span>XP</span>
                </ProgressLabel>
                <ProgressValue className="font-mono text-xs tabular-nums">
                  {() => `${stats.xp} / ${stats.xpToNextLevel} (${xpPct}%)`}
                </ProgressValue>
              </Progress>
            </div>
          </CardContent>
        </Card>

        {/* Primary, Offensive, and Defensive Stats */}
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {/* Primary Attributes */}
          <Card size="sm" className="bg-muted/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-primary" />
                <span>Primary Stats</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-0.5">
              <StatRow
                label="STR"
                value={String(stats.str)}
                tooltip="Increases melee Min Damage (+1 per 3), Max Damage (+1 per 2.5), and Defense (+1 per 10) above 10 STR."
              />
              <StatRow
                label="INT"
                value={String(stats.int)}
                tooltip="Increases Magic Attack (+1 per 5) and Magic Protection (+1 per 20) above 10 INT."
              />
              <StatRow
                label="DEX"
                value={String(stats.dex)}
                tooltip="Increases Balance (up to +50%), Injury Rate (+0.5% min / +1.0% max per 10), and Armor Pierce (+1 per 15)."
              />
              <StatRow
                label="WILL"
                value={String(stats.will)}
                tooltip="Increases Critical (+1.0% per 10), Injury Rate (+0.5% min / +2.0% max per 10), and Magic Defense (+1 per 10)."
              />
              <StatRow
                label="LUCK"
                value={String(stats.luck)}
                tooltip="Increases Critical rate (+1.0% per 5 LUCK above 10) and improves favorable combat rolls."
              />
            </CardContent>
          </Card>

          {/* Offensive / Combat Stats */}
          <Card size="sm" className="bg-muted/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Swords className="size-3.5 text-primary" />
                <span>Combat</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-0.5">
              <StatRow
                label="DAMAGE"
                value={`${stats.minDamage} ~ ${stats.maxDamage}`}
                tooltip="Physical Min ~ Max attack range combining equipped weapon damage and STR scaling."
              />
              <StatRow
                label="MAGIC ATTACK"
                value={String(stats.magicAttack)}
                tooltip="Amplifies magical spell power (+1 per 5 INT above 10 plus magic equipment)."
              />
              <StatRow
                label="INJURY RATE"
                value={`${stats.injuryRateMin}% ~ ${stats.injuryRateMax}%`}
                tooltip="Percentage of physical damage inflicted as lingering wounds (scaled by DEX, WILL, and weapon)."
              />
              <StatRow
                label="CRITICAL"
                value={`${stats.critical}%`}
                tooltip="Chance to land a Critical Hit for massive bonus damage (scaled by WILL, LUCK, and weapon)."
              />
              <StatRow
                label="BALANCE"
                value={`${stats.balance}%`}
                tooltip="Controls how consistently attacks roll near Max Damage (capped at 80%; scaled by DEX and weapon)."
              />
              <StatRow
                label="ARMOR PIERCE"
                value={String(stats.armorPierce)}
                tooltip="Flat enemy Defense ignored on physical attacks (+1 per 15 DEX above 10 plus weapon bonus)."
              />
            </CardContent>
          </Card>

          {/* Defensive & Progression Summary */}
          <Card size="sm" className="bg-muted/20">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5">
                <Shield className="size-3.5 text-primary" />
                <span>Defense</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-0.5">
              <StatRow
                label="DEFENSE"
                value={String(stats.defense)}
                tooltip="Flat physical damage deducted from incoming strikes (scaled by STR and gear)."
              />
              <StatRow
                label="PROTECTION"
                value={String(stats.protection)}
                hint={`(${stats.protectionReductionPct}%)`}
                tooltip="Percentage physical damage reduction and enemy critical mitigation via Mabinogi's logarithmic protection curve."
              />
              <StatRow
                label="MAGIC DEF."
                value={String(stats.magicDefense)}
                tooltip="Flat magical damage deducted from incoming spells (+1 per 10 WILL above 10 plus gear)."
              />
              <StatRow
                label="MAGIC PROT."
                value={String(stats.magicProtection)}
                hint={`(${stats.magicProtectionReductionPct}%)`}
                tooltip="Percentage magical damage reduction (+1 per 20 INT above 10 plus gear)."
              />
              <Separator className="my-1.5" />
              <StatRow
                label="LEVEL"
                value={String(stats.level)}
                tooltip="Current character level (cap 200). Defeating dungeon enemies grants XP and base stat growth."
              />
              <StatRow
                label="AP"
                value={String(stats.ap)}
                tooltip="Ability Points earned on level-up to rank combat, magic, and dungeon survival skills."
              />
            </CardContent>
          </Card>
        </div>
      </div>
    </TooltipProvider>
  );
}
