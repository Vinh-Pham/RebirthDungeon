import { useState } from "react";
import { Application } from "@wailsio/runtime";
import { Bug, LogOut, Play, RotateCcw } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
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
      <DialogContent showCloseButton={false} className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Game Paused</DialogTitle>
          <DialogDescription>
            Mouse unlocked. Resume exploring the dungeon or quit the game.
          </DialogDescription>
        </DialogHeader>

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
          <p className="text-center text-xs text-muted-foreground" role="status">
            Quit requested. Close this browser tab if running outside the app.
          </p>
        )}

        <DialogFooter className="sm:justify-between">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Press</span>
            <Kbd>{pauseKey}</Kbd>
            <span>to resume</span>
          </div>
          <span className="text-xs text-muted-foreground">Rebirth Dungeon</span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
