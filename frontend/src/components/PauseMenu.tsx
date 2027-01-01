import { useState } from "react";
import { Application } from "@wailsio/runtime";
import { Bug, LogOut, Pause, Play, RotateCcw, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { formatKeyCode } from "@/game/schemas";
import { useGameStore } from "@/store/gameStore";

interface PauseMenuProps {
  onResume: () => void;
  onToggleInspector: () => void;
  onResetRun: () => void;
}

export function PauseMenu({
  onResume,
  onToggleInspector,
  onResetRun,
}: PauseMenuProps) {
  const open = useGameStore((s) => s.paused);
  const inspectorOpen = useGameStore((s) => s.inspectorOpen);
  const subsystems = useGameStore((s) => s.subsystems);
  const pauseKey = formatKeyCode(
    useGameStore((s) => s.keybindings.pause[0] ?? "Escape"),
  );
  const [quitNotice, setQuitNotice] = useState(false);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setQuitNotice(false);
      onResume();
    }
  };

  const handleQuit = async () => {
    try {
      await Application.Quit();
    } catch {
      // Fallback when running outside the Wails desktop shell (e.g. browser preview)
    }

    window.close();
    setQuitNotice(true);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="flex flex-col gap-0 overflow-hidden border border-border/80 bg-popover/95 p-0 shadow-2xl backdrop-blur-md sm:max-w-sm"
      >
        {/* Consistent Window Title Bar */}
        <header className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/70 bg-muted/60 px-3.5 select-none">
          <div className="flex min-w-0 items-center gap-2">
            <Pause className="size-4 shrink-0 text-primary" />
            <DialogTitle className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
              Game Paused
            </DialogTitle>
          </div>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Close Game Paused"
            className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
            onClick={() => {
              setQuitNotice(false);
              onResume();
            }}
          >
            <X />
          </Button>
        </header>

        {/* Window Content Body */}
        <div className="flex flex-col gap-3 p-4">
          <DialogDescription>
            Mouse unlocked. Resume exploring the dungeon or quit the game.
          </DialogDescription>

          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={subsystems.physicsReady ? "secondary" : "outline"}>
              Havok {subsystems.physicsReady ? "Ready" : "Loading"}
            </Badge>
            <Badge variant={subsystems.navMeshReady ? "secondary" : "outline"}>
              NavMesh {subsystems.navMeshReady ? "Ready" : "Loading"}
            </Badge>
            <Badge variant="secondary">
              ECS {subsystems.ecsEntities} Entities
            </Badge>
          </div>

          <Separator />

          <div className="flex flex-col gap-2">
            <Button
              variant="default"
              size="lg"
              className="w-full"
              onClick={() => {
                setQuitNotice(false);
                onResume();
              }}
            >
              <Play data-icon="inline-start" />
              Resume Game
            </Button>

            <Button
              variant="secondary"
              size="lg"
              className="w-full"
              onClick={() => {
                setQuitNotice(false);
                onResetRun();
              }}
            >
              <RotateCcw data-icon="inline-start" />
              Reset Run
            </Button>

            <Button
              variant="outline"
              size="lg"
              className="w-full"
              onClick={() => {
                setQuitNotice(false);
                onToggleInspector();
              }}
            >
              <Bug data-icon="inline-start" />
              {inspectorOpen ? "Close Inspector" : "Open Inspector"}
            </Button>

            <Button
              variant="destructive"
              size="lg"
              className="w-full"
              onClick={handleQuit}
            >
              <LogOut data-icon="inline-start" />
              Quit Game
            </Button>
          </div>

          {quitNotice && (
            <p
              className="text-center text-xs text-muted-foreground"
              role="status"
            >
              Quit requested. Close this browser tab if running outside the app.
            </p>
          )}
        </div>

        {/* Consistent Window Status Footer */}
        <footer className="flex h-9 shrink-0 items-center justify-between gap-2 border-t border-border/60 bg-muted/35 px-3.5 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <span>Press</span>
            <Kbd>{pauseKey}</Kbd>
            <span>to resume</span>
          </div>
          <span className="text-[11px] text-muted-foreground/75">
            Rebirth Dungeon
          </span>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
