import { useCallback, useRef } from "react";
import type { Engine } from "@babylonjs/core/Engines/engine";

import { BabylonCanvas } from "@/components/BabylonCanvas";
import { DungeonHud } from "@/components/DungeonHud";
import { PauseMenu } from "@/components/PauseMenu";
import {
  createDungeonScene,
  type DungeonSceneController,
} from "@/game/createDungeonScene";
import { useGameStore } from "@/store/gameStore";

function App() {
  const paused = useGameStore((s) => s.paused);
  const inspectorOpen = useGameStore((s) => s.inspectorOpen);
  const controllerRef = useRef<DungeonSceneController | null>(null);

  const handleResume = useCallback(() => {
    controllerRef.current?.resume();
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
        paused={paused || inspectorOpen}
      />
      <DungeonHud />
      <PauseMenu
        onResume={handleResume}
        onToggleInspector={handleToggleInspector}
        onResetRun={handleResetRun}
      />
    </main>
  );
}

export default App;
