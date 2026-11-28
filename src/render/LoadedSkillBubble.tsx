import { useLayoutEffect, useRef, type RefObject } from "react";
import type { Viewport } from "pixi-viewport";
import type { Container } from "pixi.js";
import { combatCommands } from "../app/combatCommands";
import type { GameView } from "../app/contracts";

const frameWidth = 32;
const frameHeight = 33;

export function LoadedSkillBubble({
  viewport,
  actor,
  tileSize,
  skill,
  onCancel,
}: {
  viewport: Viewport;
  actor: RefObject<Container | null>;
  tileSize: number;
  skill: NonNullable<GameView["loadedSkill"]>;
  onCancel: () => void;
}) {
  const bubble = useRef<HTMLButtonElement>(null);
  const [name, , icon] = combatCommands[skill];
  const assets = `${import.meta.env.BASE_URL}assets/`;

  useLayoutEffect(() => {
    const element = bubble.current;
    if (!element) return;
    const followHead = () => {
      const player = actor.current;
      if (!player || viewport.destroyed) return;
      const head = viewport.toScreen(player.x + tileSize / 2, player.y);
      const offscreen = head.x < 0 || head.x > viewport.screenWidth || head.y < 0 || head.y > viewport.screenHeight;
      element.hidden = offscreen;
      if (offscreen) return;
      const x = Math.max(0, Math.min(viewport.screenWidth - frameWidth, Math.round(head.x) - frameWidth / 2));
      const y = Math.max(0, Math.round(head.y) - frameHeight - 2);
      const transform = `translate(${x}px, ${y}px)`;
      if (element.style.transform !== transform) element.style.transform = transform;
    };
    followHead();
    viewport.on("frame-end", followHead);
    return () => {
      viewport.off("frame-end", followHead);
    };
  }, [actor, tileSize, viewport]);

  return (
    <button
      type="button"
      ref={bubble}
      aria-label={`Cancel ${name}`}
      aria-keyshortcuts="Escape"
      title={`Cancel ${name} (Esc)`}
      onClick={onCancel}
      className="absolute left-0 top-0 z-2 cursor-pointer select-none p-[4px] pb-[7px] [image-rendering:pixelated]"
      style={{
        width: frameWidth,
        height: frameHeight,
        background: `url("${assets}frames/skill_thought_bubble.png") no-repeat border-box, var(--combat-skill-background) content-box`,
      }}
    >
      <img
        className="absolute left-2 top-[3px] h-6 w-4"
        src={assets + icon}
        alt={`${name} loaded`}
        draggable={false}
      />
    </button>
  );
}
