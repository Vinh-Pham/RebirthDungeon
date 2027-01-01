import { useEffect } from "react";
import {
  DoorClosed,
  DoorOpen,
  Droplets,
  Heart,
  LoaderCircle,
  PackageCheck,
  Shield,
  ShieldCheck,
  Skull,
  Sparkles,
  Swords,
  TriangleAlert,
  Zap,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Kbd } from "@/components/ui/kbd";
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress";
import { ITEM_CATALOG } from "@/game/schemas";
import { useGameStore } from "@/store/gameStore";

export function DungeonHud() {
  const paused = useGameStore((s) => s.paused);
  const inventoryOpen = useGameStore((s) => s.inventoryOpen);
  const characterOpen = useGameStore((s) => s.characterOpen);
  const inspectorOpen = useGameStore((s) => s.inspectorOpen);
  const prompt = useGameStore((s) => s.prompt);
  const combat = useGameStore((s) => s.combat);
  const player = useGameStore((s) => s.player);
  const characterBase = useGameStore((s) => s.characterBase);
  const pickupNotice = useGameStore((s) => s.pickupNotice);
  const clearPickupNotice = useGameStore((s) => s.clearPickupNotice);
  const levelUpNotice = useGameStore((s) => s.levelUpNotice);
  const clearLevelUpNotice = useGameStore((s) => s.clearLevelUpNotice);

  useEffect(() => {
    if (!pickupNotice) {
      return;
    }
    const timer = window.setTimeout(() => {
      clearPickupNotice();
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [pickupNotice, clearPickupNotice]);

  useEffect(() => {
    if (!levelUpNotice) {
      return;
    }
    const timer = window.setTimeout(() => {
      clearLevelUpNotice();
    }, 3400);
    return () => window.clearTimeout(timer);
  }, [levelUpNotice, clearLevelUpNotice]);

  const hudHidden = paused || inventoryOpen || characterOpen || inspectorOpen;
  const hp = Math.round(characterBase.hp);
  const maxHp = Math.round(characterBase.maxHp);
  const mp = Math.round(characterBase.mp);
  const maxMp = Math.round(characterBase.maxMp);
  const stamina = Math.round(characterBase.stamina);
  const maxStamina = Math.round(characterBase.maxStamina);

  const hpPercent = Math.round((hp / Math.max(1, maxHp)) * 100);
  const mpPercent = Math.round((mp / Math.max(1, maxMp)) * 100);
  const staminaPercent = Math.round((stamina / Math.max(1, maxStamina)) * 100);
  const spiderHpPercent = Math.round(
    (combat.spiderHp / Math.max(1, combat.spiderMaxHp)) * 100,
  );
  const showSpiderBar =
    !combat.spiderDead &&
    (combat.spiderAggroed || combat.spiderHp < combat.spiderMaxHp);
  const stanceDisplay = combat.activeAttackLabel ?? player.state;
  const pickupDef = pickupNotice ? ITEM_CATALOG[pickupNotice.itemId] : null;

  return (
    <>
      {/* Subtle crimson edge flash when struck unguarded */}
      {combat.hitFlashIntensity > 0 && (
        <div
          className="pointer-events-none fixed inset-0 bg-destructive/20 ring-8 ring-destructive/50 ring-inset transition-opacity duration-75"
          style={{ opacity: combat.hitFlashIntensity }}
          aria-hidden="true"
        />
      )}

      {/* Subtle defensive guard edge flash when blocking a spider strike */}
      {combat.blockFlashIntensity > 0 && (
        <div
          className="pointer-events-none fixed inset-0 bg-primary/15 ring-8 ring-primary/45 ring-inset transition-opacity duration-75"
          style={{ opacity: combat.blockFlashIntensity }}
          aria-hidden="true"
        />
      )}

      {/* Subtle center reticle + crisp hitmarker when sword connects */}
      {!hudHidden && (
        <div
          className="pointer-events-none fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
          aria-hidden="true"
        >
          <div className="size-1.5 rounded-full bg-foreground/75 shadow-sm" />
          {combat.hitMarkerIntensity > 0 && (
            <div
              className="pointer-events-none absolute top-1/2 left-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 border-primary/90 transition-opacity duration-75"
              style={{ opacity: combat.hitMarkerIntensity }}
            />
          )}
        </div>
      )}

      {/* Bottom-left Player Vitals HUD: HP (red), MP (blue), Stamina (amber) + Stance */}
      {!hudHidden && (
        <div
          className="pointer-events-none fixed bottom-4 left-4 w-64"
          aria-label="Player vitality"
          data-hud-vitals
        >
          <Item
            variant="outline"
            size="sm"
            className="bg-card/80 shadow-lg backdrop-blur-md"
          >
            <ItemContent className="gap-2">
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="font-medium text-foreground/85">
                  Lv.{characterBase.level}
                </span>
                <span className="flex items-center gap-1 capitalize text-foreground/85">
                  {player.state === "defending" && (
                    <Shield className="size-3 text-primary" />
                  )}
                  {stanceDisplay}
                </span>
              </div>

              <div data-hud-bar="hp">
                <Progress
                  value={hpPercent}
                  className="gap-1"
                  indicatorClassName="bg-stat-hp"
                >
                  <ProgressLabel className="flex items-center gap-1.5 text-xs">
                    <Heart className="size-3.5 text-stat-hp" />
                    <span>HP</span>
                  </ProgressLabel>
                  <ProgressValue className="font-mono text-xs tabular-nums">
                    {() => `${hp} / ${maxHp}`}
                  </ProgressValue>
                </Progress>
              </div>

              <div data-hud-bar="mp">
                <Progress
                  value={mpPercent}
                  className="gap-1"
                  indicatorClassName="bg-stat-mp"
                >
                  <ProgressLabel className="flex items-center gap-1.5 text-xs">
                    <Droplets className="size-3.5 text-stat-mp" />
                    <span>MP</span>
                  </ProgressLabel>
                  <ProgressValue className="font-mono text-xs tabular-nums">
                    {() => `${mp} / ${maxMp}`}
                  </ProgressValue>
                </Progress>
              </div>

              <div data-hud-bar="stamina">
                <Progress
                  value={staminaPercent}
                  className="gap-1"
                  indicatorClassName="bg-stat-stamina"
                >
                  <ProgressLabel className="flex items-center gap-1.5 text-xs">
                    <Zap className="size-3.5 text-stat-stamina" />
                    <span>Stamina</span>
                  </ProgressLabel>
                  <ProgressValue className="font-mono text-xs tabular-nums">
                    {() => `${stamina} / ${maxStamina}`}
                  </ProgressValue>
                </Progress>
              </div>
            </ItemContent>
          </Item>
        </div>
      )}

      {/* Enemy health bar when the giant spider is engaged or wounded */}
      {!hudHidden && showSpiderBar && (
        <div
          className="pointer-events-none fixed top-4 left-1/2 w-72 -translate-x-1/2 animate-in fade-in slide-in-from-top-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <Item
            variant="outline"
            size="xs"
            className="bg-card/85 shadow-lg backdrop-blur-md"
          >
            <ItemMedia variant="icon">
              {combat.blockFlashIntensity > 0.15 ? (
                <ShieldCheck className="text-primary" />
              ) : combat.hitMarkerIntensity > 0.15 ? (
                <Swords className="text-primary" />
              ) : (
                <TriangleAlert className="text-destructive" />
              )}
            </ItemMedia>
            <ItemContent>
              <Progress
                value={spiderHpPercent}
                className="gap-1.5"
                indicatorClassName="bg-stat-hp"
              >
                <ProgressLabel className="text-xs">
                  {combat.spiderName}
                </ProgressLabel>
                <ProgressValue className="text-xs">
                  {() => `${combat.spiderHp} / ${combat.spiderMaxHp}`}
                </ProgressValue>
              </Progress>
              {combat.blockFlashIntensity > 0.15 ? (
                <div className="pt-0.5 text-[11px] text-primary">
                  Blocked! (-{combat.lastDamage} HP, mitigated{" "}
                  {combat.lastMitigatedDamage})
                </div>
              ) : combat.hitFlashIntensity > 0.2 ? (
                <div className="pt-0.5 text-[11px] text-destructive">
                  Struck you (-{combat.lastDamage} HP)
                </div>
              ) : combat.hitMarkerIntensity > 0.15 ? (
                <div className="pt-0.5 text-[11px] text-primary">
                  {combat.lastHitWasCrit ? "Critical hit!" : "Sword hit"} (-
                  {combat.lastDealtDamage} HP)
                </div>
              ) : null}
            </ItemContent>
          </Item>
        </div>
      )}

      {/* Victory badge once the giant dungeon spider is slain */}
      {!hudHidden && combat.spiderDead && (
        <div
          className="pointer-events-none fixed top-5 left-1/2 -translate-x-1/2 animate-in fade-in slide-in-from-top-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <Badge variant="secondary" className="bg-card/85 backdrop-blur-md">
            <Skull data-icon="inline-start" />
            {combat.spiderName} Slain
          </Badge>
        </div>
      )}

      {/* Transient level-up notification badge */}
      {!hudHidden && levelUpNotice && (
        <div
          className="pointer-events-none fixed top-24 left-1/2 -translate-x-1/2 animate-in fade-in slide-in-from-top-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <Badge variant="default" className="gap-1.5 px-3 py-1 shadow-md">
            <Sparkles data-icon="inline-start" />
            <span>
              Level Up! Lv.{levelUpNotice.level} (+{levelUpNotice.apGained} AP, +
              {levelUpNotice.xpGained} XP)
            </span>
          </Badge>
        </div>
      )}

      {/* Transient item pickup confirmation badge */}
      {!hudHidden && pickupNotice && (
        <div
          className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 animate-in fade-in slide-in-from-top-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <Badge
            variant="secondary"
            className="gap-1.5 bg-card/85 px-2.5 py-1 backdrop-blur-md"
          >
            {pickupDef?.iconPath ? (
              <img
                src={pickupDef.iconPath}
                alt={pickupNotice.itemName}
                className="size-4 object-contain"
              />
            ) : (
              <PackageCheck data-icon="inline-start" />
            )}
            <span>
              Picked up {pickupNotice.itemName} ×{pickupNotice.quantity}
            </span>
          </Badge>
        </div>
      )}

      {/* Contextual interaction prompt when approaching the dungeon door or focused loot */}
      {!hudHidden && prompt.visible && (
        <div
          className="pointer-events-none fixed bottom-10 left-1/2 w-max max-w-sm -translate-x-1/2 animate-in fade-in slide-in-from-bottom-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <Item
            variant="outline"
            size="sm"
            className="bg-card/85 shadow-lg backdrop-blur-md"
          >
            <ItemMedia variant="icon">
              {prompt.kind === "pickup" ? (
                <Sparkles className="text-primary" />
              ) : prompt.isAnimating ? (
                <LoaderCircle className="animate-spin text-primary" />
              ) : prompt.doorOpen ? (
                <DoorOpen className="text-primary" />
              ) : (
                <DoorClosed className="text-primary" />
              )}
            </ItemMedia>

            <ItemContent>
              <ItemTitle>{prompt.label}</ItemTitle>
              <ItemDescription>{prompt.description}</ItemDescription>
            </ItemContent>

            <ItemActions>
              {prompt.isAnimating ? (
                <Badge variant="secondary">Moving</Badge>
              ) : prompt.blocked ? (
                <Badge variant="secondary">Blocked</Badge>
              ) : (
                <div className="flex items-center gap-1.5">
                  <Badge variant="default">Press</Badge>
                  <Kbd>{prompt.key}</Kbd>
                </div>
              )}
            </ItemActions>
          </Item>
        </div>
      )}
    </>
  );
}
