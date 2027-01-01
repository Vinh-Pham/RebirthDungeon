import { useEffect, useRef } from "react";
import { useDesktop, useWindowManager, useWmState } from "@surdeddd/wmkit/react";
import { Backpack, User } from "lucide-react";

import {
  CharacterHeaderBadges,
  CharacterWindowContent,
} from "@/components/CharacterWindow";
import { GameWindow } from "@/components/GameWindow";
import {
  InventoryHeaderBadge,
  InventoryWindowContent,
} from "@/components/InventoryModal";
import { Kbd } from "@/components/ui/kbd";
import { formatKeyCode } from "@/game/schemas";
import { useGameStore } from "@/store/gameStore";

interface GameWindowDesktopProps {
  onCloseInventory: () => void;
  onCloseCharacter: () => void;
}

const INVENTORY_WIN_ID = "inventory";
const CHARACTER_WIN_ID = "character";

const WINDOW_SPECS = {
  [INVENTORY_WIN_ID]: {
    title: "Character Inventory",
    width: 750,
    height: 540,
  },
  [CHARACTER_WIN_ID]: {
    title: "Character Status",
    width: 730,
    height: 515,
  },
} as const;

type GameWindowId = keyof typeof WINDOW_SPECS;

function computeInitialWindowBounds(
  id: GameWindowId,
  savedPos: { x: number; y: number } | undefined,
  otherOpen: boolean,
) {
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 720;
  const spec = WINDOW_SPECS[id];
  const width = Math.min(spec.width, Math.max(320, vw - 32));
  const height = Math.min(spec.height, Math.max(360, vh - 40));

  if (savedPos) {
    return {
      x: Math.max(12, Math.min(savedPos.x, Math.max(12, vw - width - 12))),
      y: Math.max(12, Math.min(savedPos.y, Math.max(12, vh - height - 12))),
      width,
      height,
    };
  }

  let x = Math.round((vw - width) / 2);
  let y = Math.round((vh - height) / 2);

  // Cascade slightly if the companion window is already visible so both title bars show
  if (otherOpen) {
    const offset = id === CHARACTER_WIN_ID ? 36 : -36;
    x = Math.max(16, Math.min(x + offset, Math.max(16, vw - width - 16)));
    y = Math.max(16, Math.min(y + 26, Math.max(16, vh - height - 16)));
  }

  return { x, y, width, height };
}

/**
 * Floating RPG window layer managed by @surdeddd/wmkit.
 * Supports opening Inventory (I) and Character (C) windows simultaneously,
 * dragging them freely by their title bars, clicking to bring to front,
 * and closing individually via their top-right X buttons or hotkeys.
 */
export function GameWindowDesktop({
  onCloseInventory,
  onCloseCharacter,
}: GameWindowDesktopProps) {
  const inventoryOpen = useGameStore((s) => s.inventoryOpen);
  const characterOpen = useGameStore((s) => s.characterOpen);
  const inventoryKey = formatKeyCode(
    useGameStore((s) => s.keybindings.toggleInventory[0] ?? "KeyI"),
  );
  const characterKey = formatKeyCode(
    useGameStore((s) => s.keybindings.toggleCharacter[0] ?? "KeyC"),
  );
  const pauseKey = formatKeyCode(
    useGameStore((s) => s.keybindings.pause[0] ?? "Escape"),
  );

  const wm = useWindowManager({
    keepInViewport: true,
    minVisible: 80,
  });

  const { ref: desktopRef, binder } = useDesktop(wm, {
    snap: false,
    grouping: false,
    keyboard: false,
    autoViewport: true,
    magnetism: { threshold: 10 },
    stacking: { base: 30, gap: 1 },
  });

  const wmState = useWmState(wm);
  const savedPositionsRef = useRef<
    Partial<Record<GameWindowId, { x: number; y: number }>>
  >({});

  // Sync window close / move events from wmkit back to game scene controller & saved positions
  useEffect(() => {
    const offMove = wm.on("move", ({ window: win }) => {
      if (win.id === INVENTORY_WIN_ID || win.id === CHARACTER_WIN_ID) {
        savedPositionsRef.current[win.id] = {
          x: win.bounds.x,
          y: win.bounds.y,
        };
      }
    });

    const offClose = wm.on("close", ({ window: win }) => {
      if (win.id === INVENTORY_WIN_ID) {
        savedPositionsRef.current[INVENTORY_WIN_ID] = {
          x: win.bounds.x,
          y: win.bounds.y,
        };
        if (useGameStore.getState().inventoryOpen) {
          onCloseInventory();
        }
      } else if (win.id === CHARACTER_WIN_ID) {
        savedPositionsRef.current[CHARACTER_WIN_ID] = {
          x: win.bounds.x,
          y: win.bounds.y,
        };
        if (useGameStore.getState().characterOpen) {
          onCloseCharacter();
        }
      }
    });

    return () => {
      offMove();
      offClose();
    };
  }, [wm, onCloseInventory, onCloseCharacter]);

  // Sync Zustand `inventoryOpen` -> wmkit window lifecycle
  useEffect(() => {
    const existing = wm.get(INVENTORY_WIN_ID);
    if (inventoryOpen && !existing) {
      const bounds = computeInitialWindowBounds(
        INVENTORY_WIN_ID,
        savedPositionsRef.current[INVENTORY_WIN_ID],
        Boolean(wm.get(CHARACTER_WIN_ID)),
      );
      wm.open({
        id: INVENTORY_WIN_ID,
        title: WINDOW_SPECS[INVENTORY_WIN_ID].title,
        ...bounds,
        draggable: true,
        resizable: false,
        closable: true,
        minimizable: false,
        maximizable: false,
        snappable: false,
      });
    } else if (!inventoryOpen && existing) {
      savedPositionsRef.current[INVENTORY_WIN_ID] = {
        x: existing.bounds.x,
        y: existing.bounds.y,
      };
      wm.close(INVENTORY_WIN_ID);
    }
  }, [wm, inventoryOpen]);

  // Sync Zustand `characterOpen` -> wmkit window lifecycle
  useEffect(() => {
    const existing = wm.get(CHARACTER_WIN_ID);
    if (characterOpen && !existing) {
      const bounds = computeInitialWindowBounds(
        CHARACTER_WIN_ID,
        savedPositionsRef.current[CHARACTER_WIN_ID],
        Boolean(wm.get(INVENTORY_WIN_ID)),
      );
      wm.open({
        id: CHARACTER_WIN_ID,
        title: WINDOW_SPECS[CHARACTER_WIN_ID].title,
        ...bounds,
        draggable: true,
        resizable: false,
        closable: true,
        minimizable: false,
        maximizable: false,
        snappable: false,
      });
    } else if (!characterOpen && existing) {
      savedPositionsRef.current[CHARACTER_WIN_ID] = {
        x: existing.bounds.x,
        y: existing.bounds.y,
      };
      wm.close(CHARACTER_WIN_ID);
    }
  }, [wm, characterOpen]);

  const hasInventoryWin = Boolean(wmState.windows[INVENTORY_WIN_ID]);
  const hasCharacterWin = Boolean(wmState.windows[CHARACTER_WIN_ID]);
  const anyWindowOpen = hasInventoryWin || hasCharacterWin;

  return (
    <>
      {anyWindowOpen && (
        <div
          className="pointer-events-none fixed inset-0 z-20 bg-background/25 backdrop-blur-[2px] transition-opacity duration-150"
          aria-hidden="true"
        />
      )}

      <div
        ref={desktopRef}
        data-game-desktop
        className="pointer-events-none fixed inset-0 z-30 overflow-hidden"
      >
        {hasInventoryWin && (
          <GameWindow
            binder={binder}
            windowId={INVENTORY_WIN_ID}
            title={WINDOW_SPECS[INVENTORY_WIN_ID].title}
            icon={Backpack}
            headerExtra={<InventoryHeaderBadge />}
            footerLeft={
              <>
                <span>Press</span>
                <Kbd>{inventoryKey}</Kbd>
                <span>or</span>
                <Kbd>{pauseKey}</Kbd>
                <span>to close</span>
              </>
            }
          >
            <InventoryWindowContent />
          </GameWindow>
        )}

        {hasCharacterWin && (
          <GameWindow
            binder={binder}
            windowId={CHARACTER_WIN_ID}
            title={WINDOW_SPECS[CHARACTER_WIN_ID].title}
            icon={User}
            headerExtra={<CharacterHeaderBadges />}
            footerLeft={
              <>
                <span>Press</span>
                <Kbd>{characterKey}</Kbd>
                <span>or</span>
                <Kbd>{pauseKey}</Kbd>
                <span>to close</span>
              </>
            }
          >
            <CharacterWindowContent />
          </GameWindow>
        )}
      </div>
    </>
  );
}
