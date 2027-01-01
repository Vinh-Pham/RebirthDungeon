import { useEffect, useRef } from "react";
import { Engine } from "@babylonjs/core/Engines/engine";
import type { Scene } from "@babylonjs/core/scene";
import { cn } from "cn";

interface BabylonCanvasProps {
  createScene: (engine: Engine, canvas: HTMLCanvasElement) => Scene;
  paused?: boolean;
}

export function BabylonCanvas({
  createScene,
  paused = false,
}: BabylonCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const engine = new Engine(canvas, true, {
      antialias: true,
      preserveDrawingBuffer: true,
      stencil: true,
    });

    const scene = createScene(engine, canvas);

    engine.runRenderLoop(() => {
      scene.render();
    });

    const handleResize = () => {
      engine.resize();
    };

    window.addEventListener("resize", handleResize);
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(canvas);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener("resize", handleResize);
      engine.stopRenderLoop();
      scene.dispose();
      engine.dispose();
    };
  }, [createScene]);

  return (
    <canvas
      ref={canvasRef}
      tabIndex={0}
      className={cn(
        "block size-full touch-none outline-none",
        paused ? "cursor-default" : "cursor-none",
      )}
      aria-label="3D Game Viewport"
    />
  );
}
