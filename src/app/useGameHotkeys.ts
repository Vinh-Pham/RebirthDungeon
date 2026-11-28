import { useEffect } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import type { GameSession } from "../game/core/session";
import { skillSlotKeys, type GameView, type Panel } from "./contracts";

const directions: Record<string, [number, number]> = {
  up: [0, -1],
  down: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};
const panels = ["character", "inventory", "skills", "journal", "gates"];

function ignoreShortcut(event: KeyboardEvent) {
  return (
    event.defaultPrevented ||
    event.isComposing ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    (event.target instanceof Element && Boolean(event.target.closest('[data-log-options], [role="listbox"], [role="option"], [role="combobox"][aria-expanded="true"]')))
  );
}

export function useGameHotkeys(game: GameSession, view: GameView, toggleLog: () => void, suspended: boolean) {
  const { actions } = game;
  useEffect(() => {
    // Keyup can land on a different element when a dialog opens or focus moves.
    const release = (event: KeyboardEvent) => game.releaseDirection(event.code || event.key.toLowerCase());
    window.addEventListener("keyup", release, true);
    return () => {
      window.removeEventListener("keyup", release, true);
      game.pause();
    };
  }, [game]);
  useHotkeys("n", () => actions.navigate("creation"), {
    enabled: !suspended && view.screen === "title" && !view.busy,
    useKey: true,
    ignoreModifiers: true,
    ignoreEventWhen: (event) => ignoreShortcut(event) || event.repeat,
  });

  useHotkeys(
    "escape",
    (event) => {
      if (
        event.target instanceof Element &&
        event.target
          .closest('[role="grid"]')
          ?.querySelector('[data-picked="true"]')
      ) {
        return;
      }
      event.preventDefault();
      if (view.panel) actions.panel();
      else if (view.loadedSkill) actions.cancelLoadedSkill();
      else actions.panel("settings");
    },
    {
      enabled: !suspended && view.screen === "world",
      enableOnFormTags: Boolean(view.panel),
      enableOnContentEditable: Boolean(view.panel),
      ignoreModifiers: true,
      ignoreEventWhen: (event) => ignoreShortcut(event) || event.repeat,
      eventListenerOptions: { capture: true },
    },
  );

  // Match saved KeyboardEvent.key values literally, including punctuation.
  useHotkeys(
    "*",
    (event) => {
      const key = event.key.toLowerCase();
      if (key === view.settings.bindings.log) {
        event.preventDefault();
        if (!event.repeat) toggleLog();
        return;
      }

      const skillSlot = skillSlotKeys.findIndex((slotKey) => slotKey === key);
      if (skillSlot !== -1) {
        event.preventDefault();
        if (!event.repeat) actions.useSkillSlot(skillSlot);
        return;
      }
      if (/^f[1-4]$/.test(key)) {
        event.preventDefault();
        if (!event.repeat) actions.useQuickSlot(Number(key[1]) - 1);
        return;
      }
      const command = Object.keys(view.settings.bindings).find(
        (id) => view.settings.bindings[id] === key,
      );
      const direction = directions[command ?? key.replace(/^arrow/, "")];
      if (direction) {
        if (
          key.startsWith("arrow") &&
          event.target instanceof Element &&
          event.target.closest('[data-game-scroll], [role="dialog"], [role="tablist"]')
        ) return;
        event.preventDefault();
        if (!event.repeat) game.holdDirection(event.code || key, ...direction);
        return;
      }

      if (event.repeat) return;
      if (command === "interact" || key === "enter" || key === " ") {
        if (
          (key === "enter" || key === " ") &&
          event.target instanceof Element &&
          event.target.closest('button, a, [role="button"]')
        ) {
          return;
        }
        event.preventDefault();
        actions.interact();
      } else if (command && panels.includes(command)) {
        event.preventDefault();
        if (view.windows.some(({ id }) => id === command)) actions.closePanel(command as Panel);
        else actions.panel(command as Panel);
      }
    },
    {
      enabled: !suspended && view.screen === "world",
      ignoreEventWhen: ignoreShortcut,
    },
  );
}
