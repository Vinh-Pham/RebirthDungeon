import { type InputAction, type Keybindings } from "@/game/schemas";
import { useGameStore } from "@/store/gameStore";

export type InputContext =
  | "gameplay"
  | "paused"
  | "inspector"
  | "inventory"
  | "character";

export type ActionListener = (event: KeyboardEvent) => void;

export interface InputManager {
  setContext: (context: InputContext) => void;
  getContext: () => InputContext;
  isHeld: (action: InputAction) => boolean;
  getMoveAxes: () => { forward: number; strafe: number };
  onAction: (action: InputAction, listener: ActionListener) => () => void;
  clearHeld: () => void;
  dispose: () => void;
}

const CONTEXT_ALLOWED_ACTIONS: Record<InputContext, ReadonlySet<InputAction>> = {
  gameplay: new Set<InputAction>([
    "moveForward",
    "moveBackward",
    "moveLeft",
    "moveRight",
    "interact",
    "toggleInventory",
    "toggleCharacter",
    "pause",
    "toggleInspector",
  ]),
  paused: new Set<InputAction>(["pause", "toggleInspector"]),
  inventory: new Set<InputAction>([
    "toggleInventory",
    "toggleCharacter",
    "pause",
    "toggleInspector",
  ]),
  character: new Set<InputAction>([
    "toggleCharacter",
    "toggleInventory",
    "pause",
    "toggleInspector",
  ]),
  inspector: new Set<InputAction>(["pause", "toggleInspector"]),
};

const CONTINUOUS_ACTIONS: ReadonlySet<InputAction> = new Set<InputAction>([
  "moveForward",
  "moveBackward",
  "moveLeft",
  "moveRight",
]);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

/**
 * Normalizes KeyboardEvent.code (or falls back to KeyboardEvent.key for
 * synthetic events where code is empty) into a canonical DOM code string.
 */
function resolveEventCode(event: KeyboardEvent): string {
  if (event.code) {
    return event.code;
  }
  const key = event.key;
  if (key.length === 1 && /[a-zA-Z]/.test(key)) {
    return `Key${key.toUpperCase()}`;
  }
  if (key.length === 1 && /[0-9]/.test(key)) {
    return `Digit${key}`;
  }
  return key;
}

function buildCodeLookup(
  bindings: Keybindings,
): Map<string, InputAction[]> {
  const map = new Map<string, InputAction[]>();
  for (const [action, codes] of Object.entries(bindings) as [
    InputAction,
    string[],
  ][]) {
    for (const code of codes) {
      const existing = map.get(code);
      if (existing) {
        existing.push(action);
      } else {
        map.set(code, [action]);
      }
    }
  }
  return map;
}

/**
 * Action-mapped keyboard input manager backed by Zod-validated keybindings in
 * Zustand. Supports:
 * - Frame-synced held-action polling for Babylon's 60 FPS render loop
 * - Discrete press listeners for shortcuts (interact, pause, inspector, etc.)
 * - Context gating ("gameplay" | "paused" | "inspector") so menus and
 *   editable text inputs never trigger stray gameplay keys
 */
export function createInputManager(
  initialContext: InputContext = "gameplay",
): InputManager {
  let context: InputContext = initialContext;
  let disposed = false;

  const heldActions = new Set<InputAction>();
  const listeners = new Map<InputAction, Set<ActionListener>>();

  let lastBindings = useGameStore.getState().keybindings;
  let codeToActions = buildCodeLookup(lastBindings);

  const unsubscribeStore = useGameStore.subscribe((state) => {
    if (state.keybindings !== lastBindings) {
      lastBindings = state.keybindings;
      codeToActions = buildCodeLookup(lastBindings);
      heldActions.clear();
    }
  });

  const emitAction = (action: InputAction, event: KeyboardEvent) => {
    const actionListeners = listeners.get(action);
    if (!actionListeners || actionListeners.size === 0) {
      return;
    }
    for (const listener of actionListeners) {
      listener(event);
    }
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (disposed) {
      return;
    }

    const code = resolveEventCode(event);
    const actions = codeToActions.get(code);
    if (!actions || actions.length === 0) {
      return;
    }

    const allowed = CONTEXT_ALLOWED_ACTIONS[context];
    const typingInField = isEditableElement(event.target);

    for (const action of actions) {
      if (!allowed.has(action)) {
        continue;
      }

      // While typing inside an input (e.g. Babylon Inspector filter/number field),
      // only allow Escape and F1 through.
      if (typingInField && action !== "pause" && action !== "toggleInspector") {
        continue;
      }

      // Keep OS shortcuts (Cmd+Q, Cmd+R, Ctrl+C, etc.) working unless it's Escape/F1
      if (
        (event.metaKey || event.ctrlKey || event.altKey) &&
        action !== "pause" &&
        action !== "toggleInspector"
      ) {
        continue;
      }

      if (CONTINUOUS_ACTIONS.has(action)) {
        event.preventDefault();
        heldActions.add(action);
        continue;
      }

      if (event.repeat) {
        continue;
      }

      event.preventDefault();
      emitAction(action, event);
    }
  };

  const handleKeyUp = (event: KeyboardEvent) => {
    if (disposed) {
      return;
    }
    const code = resolveEventCode(event);
    const actions = codeToActions.get(code);
    if (!actions) {
      return;
    }
    for (const action of actions) {
      if (CONTINUOUS_ACTIONS.has(action)) {
        heldActions.delete(action);
      }
    }
  };

  const clearHeld = () => {
    heldActions.clear();
  };

  const handleVisibilityChange = () => {
    if (document.hidden) {
      clearHeld();
    }
  };

  window.addEventListener("keydown", handleKeyDown, { capture: true });
  window.addEventListener("keyup", handleKeyUp, { capture: true });
  window.addEventListener("blur", clearHeld);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  const setContext = (nextContext: InputContext) => {
    if (context === nextContext) {
      return;
    }
    context = nextContext;
    if (context !== "gameplay") {
      clearHeld();
    }
  };

  const onAction = (
    action: InputAction,
    listener: ActionListener,
  ): (() => void) => {
    let set = listeners.get(action);
    if (!set) {
      set = new Set();
      listeners.set(action, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  };

  const isHeld = (action: InputAction): boolean => {
    return context === "gameplay" && heldActions.has(action);
  };

  const getMoveAxes = (): { forward: number; strafe: number } => {
    if (context !== "gameplay" || heldActions.size === 0) {
      return { forward: 0, strafe: 0 };
    }
    const forward =
      (heldActions.has("moveForward") ? 1 : 0) -
      (heldActions.has("moveBackward") ? 1 : 0);
    const strafe =
      (heldActions.has("moveRight") ? 1 : 0) -
      (heldActions.has("moveLeft") ? 1 : 0);
    return { forward, strafe };
  };

  const dispose = () => {
    if (disposed) {
      return;
    }
    disposed = true;
    clearHeld();
    listeners.clear();
    unsubscribeStore();
    window.removeEventListener("keydown", handleKeyDown, { capture: true });
    window.removeEventListener("keyup", handleKeyUp, { capture: true });
    window.removeEventListener("blur", clearHeld);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };

  return {
    setContext,
    getContext: () => context,
    isHeld,
    getMoveAxes,
    onAction,
    clearHeld,
    dispose,
  };
}
