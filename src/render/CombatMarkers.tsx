import { useLayoutEffect, useRef } from "react";
import type { Viewport } from "pixi-viewport";
import type { GameView } from "../app/contracts";
import { key } from "../game/world/world";

export function CombatMarkers({
  encounter,
  visible,
  viewport,
  tileSize,
  onAttackEnemy,
}: {
  encounter: NonNullable<GameView["encounter"]>;
  visible?: ReadonlySet<string>;
  viewport: Viewport;
  tileSize: number;
  onAttackEnemy: (id: string) => void;
}) {
  const enemyLayer = useRef<HTMLDivElement>(null);
  const enemies = encounter.enemies.filter(({ position }) => !visible || visible.has(key(position.x, position.y)));

  useLayoutEffect(() => {
    const buttons = enemyLayer.current?.querySelectorAll("button");
    if (!buttons) return;

    const anchors = enemies.map(({ position }, index) => ({
      x: (position.x + 0.5) * tileSize,
      y: position.y * tileSize,
      button: buttons[index],
    }));
    const placeMarkers = () => {
      const spriteHeight = tileSize * viewport.scale.y;
      for (const { x, y, button } of anchors) {
        const anchor = viewport.toScreen(x, y);
        const transform = `translate(${Math.round(anchor.x)}px, ${Math.round(anchor.y) - 1}px)`;
        if (button.style.transform !== transform) button.style.transform = transform;
        button.hidden =
          anchor.x < 0 ||
          anchor.x >= viewport.screenWidth ||
          anchor.y + spriteHeight <= 0 ||
          anchor.y >= viewport.screenHeight;
      }
    };
    placeMarkers();
    viewport.on("frame-end", placeMarkers);
    return () => {
      viewport.off("frame-end", placeMarkers);
    };
  }, [enemies, viewport, tileSize]);

  return (
    <div ref={enemyLayer} role="group" aria-label="Enemies" className="pointer-events-none absolute inset-0">
      {enemies.map((enemy) => (
        <button
          type="button"
          className="enemy-marker pointer-events-auto absolute top-0 left-0 w-max -translate-x-1/2 -translate-y-full border-0 bg-transparent px-1 py-[2px] font-[Departure,monospace] text-[10px] leading-[1.15] text-[#d6dad3] aria-pressed:z-1 aria-pressed:text-[#f2ec8b] focus-visible:underline focus-visible:outline-none"
          key={enemy.id}
          aria-label={`Attack ${enemy.name}`}
          aria-pressed={encounter.target === enemy.id}
          onClick={() => onAttackEnemy(enemy.id)}
        >
          {enemy.name}
        </button>
      ))}
    </div>
  );
}
