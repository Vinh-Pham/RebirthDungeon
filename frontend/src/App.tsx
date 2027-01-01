import { useCallback, useRef } from "react";
import type { Engine } from "@babylonjs/core/Engines/engine";

import { BabylonCanvas } from "@/components/BabylonCanvas";
import { DungeonHud } from "@/components/DungeonHud";
import { GameWindowDesktop } from "@/components/GameWindowDesktop";
import { PauseMenu } from "@/components/PauseMenu";
import {
  createDungeonScene,
  type DungeonSceneController,
} from "@/game/createDungeonScene";
import { useGameStore } from "@/store/gameStore";

function App() {
  const paused = useGameStore((s) => s.paused);
  const inventoryOpen = useGameStore((s) => s.inventoryOpen);
  const characterOpen = useGameStore((s) => s.characterOpen);
  const inspectorOpen = useGameStore((s) => s.inspectorOpen);
  const controllerRef = useRef<DungeonSceneController | null>(null);

  const handleResume = useCallback(() => {
    controllerRef.current?.resume();
  }, []);

  const handleCloseInventory = useCallback(() => {
    controllerRef.current?.setInventoryOpen(false);
  }, []);

  const handleCloseCharacter = useCallback(() => {
    controllerRef.current?.setCharacterOpen(false);
  }, []);

  const handleToggleInspector = useCallback(() => {
    void controllerRef.current?.toggleInspector();
  }, []);

  const handleResetRun = useCallback(() => {
    controllerRef.current?.resetRun();
  }, []);

  const createScene = useCallback(
    (engine: Engine, canvas: HTMLCanvasElement) =>
      createDungeonScene(engine, canvas, {
        onControllerReady: (controller) => {
          controllerRef.current = controller;
        },
      }),
    [],
  );

  return (
    <main className="relative size-full overflow-hidden">
      <BabylonCanvas
        createScene={createScene}
        paused={paused || inventoryOpen || characterOpen || inspectorOpen}
      />
      <DungeonHud />
      <GameWindowDesktop
        onCloseInventory={handleCloseInventory}
        onCloseCharacter={handleCloseCharacter}
      />
      <PauseMenu
        onResume={handleResume}
        onToggleInspector={handleToggleInspector}
        onResetRun={handleResetRun}
      />
    </main>
  );
}

export default App;
