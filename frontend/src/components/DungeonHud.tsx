import {
  DoorClosed,
  DoorOpen,
  Heart,
  LoaderCircle,
  TriangleAlert,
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
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { formatKeyCode } from "@/game/schemas";
import { useGameStore } from "@/store/gameStore";

export function DungeonHud() {
  const paused = useGameStore((s) => s.paused);
  const inspectorOpen = useGameStore((s) => s.inspectorOpen);
  const prompt = useGameStore((s) => s.prompt);
  const combat = useGameStore((s) => s.combat);
  const player = useGameStore((s) => s.player);
  const keybindings = useGameStore((s) => s.keybindings);

  const hudHidden = paused || inspectorOpen;
  const hpPercent = Math.round((player.hp / player.maxHp) * 100);
  const moveForwardKey = formatKeyCode(keybindings.moveForward[0] ?? "KeyW");
  const moveLeftKey = formatKeyCode(keybindings.moveLeft[0] ?? "KeyA");
  const moveBackKey = formatKeyCode(keybindings.moveBackward[0] ?? "KeyS");
  const moveRightKey = formatKeyCode(keybindings.moveRight[0] ?? "KeyD");
  const interactKey = formatKeyCode(keybindings.interact[0] ?? "KeyE");
  const pauseKey = formatKeyCode(keybindings.pause[0] ?? "Escape");
  const inspectorKey = formatKeyCode(keybindings.toggleInspector[0] ?? "F1");

  return (
    <>
      {/* Subtle crimson edge flash when struck by the dungeon spider */}
      {combat.hitFlashIntensity > 0 && (
        <div
          className="pointer-events-none fixed inset-0 bg-destructive/20 ring-8 ring-destructive/50 ring-inset transition-opacity duration-75"
          style={{ opacity: combat.hitFlashIntensity }}
          aria-hidden="true"
        />
      )}

      {/* Subtle center reticle (hidden while pause menu or inspector is open) */}
      {!hudHidden && (
        <div
          className="pointer-events-none fixed top-1/2 left-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/70 shadow-sm"
          aria-hidden="true"
        />
      )}

      {/* Player RPG vitality card (Zustand + Zod configured HP) */}
      {!hudHidden && (
        <div
          className="pointer-events-none fixed top-4 left-4 w-56"
          aria-label="Player vitality"
        >
          <Item
            variant="outline"
            size="xs"
            className="bg-card/80 shadow-md backdrop-blur-md"
          >
            <ItemMedia variant="icon">
              <Heart className="text-destructive" />
            </ItemMedia>
            <ItemContent>
              <Progress value={hpPercent} className="gap-1.5">
                <ProgressLabel className="text-xs">Health</ProgressLabel>
                <ProgressValue className="text-xs">
                  {() => `${player.hp} / ${player.maxHp}`}
                </ProgressValue>
              </Progress>
            </ItemContent>
          </Item>
        </div>
      )}

      {/* Threat alert badge when the giant spider notices and hunts the player */}
      {!hudHidden && combat.spiderAggroed && (
        <div
          className="pointer-events-none fixed top-5 left-1/2 -translate-x-1/2 animate-in fade-in slide-in-from-top-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <Badge variant="destructive" className="backdrop-blur-md">
            <TriangleAlert data-icon="inline-start" />
            {combat.hitFlashIntensity > 0.2
              ? `Struck by ${combat.spiderName}! (-${combat.lastDamage} HP)`
              : `${combat.spiderName} Spotted You`}
          </Badge>
        </div>
      )}

      {/* Contextual interaction prompt when approaching the dungeon door */}
      {!hudHidden && prompt.visible && (
        <div
          className="pointer-events-none fixed bottom-16 left-1/2 w-max max-w-sm -translate-x-1/2 animate-in fade-in slide-in-from-bottom-2 duration-150"
          role="status"
          aria-live="polite"
        >
          <Item
            variant="outline"
            size="sm"
            className="bg-card/85 shadow-lg backdrop-blur-md"
          >
            <ItemMedia variant="icon">
              {prompt.isAnimating ? (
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

      {/* Persistent controls prompt bar */}
      {!hudHidden && (
        <div
          className="pointer-events-none fixed bottom-4 left-4 w-max"
          aria-hidden="true"
        >
          <Item
            variant="outline"
            size="xs"
            className="flex-nowrap bg-card/75 backdrop-blur-md"
          >
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>Mouse</Kbd>
              <span>Look</span>
            </div>

            <Separator orientation="vertical" className="h-3.5" />

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <KbdGroup>
                <Kbd>{moveForwardKey}</Kbd>
                <Kbd>{moveLeftKey}</Kbd>
                <Kbd>{moveBackKey}</Kbd>
                <Kbd>{moveRightKey}</Kbd>
              </KbdGroup>
              <span>/</span>
              <Kbd>Arrows</Kbd>
              <span>Move</span>
            </div>

            <Separator orientation="vertical" className="h-3.5" />

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>{interactKey}</Kbd>
              <span>Door</span>
            </div>

            <Separator orientation="vertical" className="h-3.5" />

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>{pauseKey}</Kbd>
              <span>Pause</span>
            </div>

            <Separator orientation="vertical" className="h-3.5" />

            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>{inspectorKey}</Kbd>
              <span>Inspector</span>
            </div>
          </Item>
        </div>
      )}
    </>
  );
}
