import { create } from "zustand";
import { immer } from "zustand/middleware/immer";

import {
  DEFAULT_KEYBINDINGS,
  GameSettingsSchema,
  GIANT_SPIDER_CONFIG,
  KeybindingsSchema,
  PLAYER_CONFIG,
  type InputAction,
  type Keybindings,
} from "@/game/schemas";

export interface InteractionPromptState {
  visible: boolean;
  key: string;
  label: string;
  description: string;
  doorOpen: boolean;
  isAnimating: boolean;
  blocked: boolean;
}

export interface CombatHudState {
  spiderName: string;
  spiderAggroed: boolean;
  hitFlashIntensity: number;
  hitCount: number;
  lastDamage: number;
}

export interface PlayerHudState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
}

export interface EngineSubsystemState {
  physicsReady: boolean;
  navMeshReady: boolean;
  navMeshPathNodes: number;
}

interface GameStoreState {
  paused: boolean;
  inspectorOpen: boolean;
  mouseSensitivity: number;
  keybindings: Keybindings;
  player: PlayerHudState;
  prompt: InteractionPromptState;
  combat: CombatHudState;
  subsystems: EngineSubsystemState;

  // Actions called by Babylon 60 FPS loop (via useGameStore.getState()) or React UI
  setPaused: (paused: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setMouseSensitivity: (sensitivity: number) => void;
  setActionKeys: (action: InputAction, codes: string[]) => void;
  resetKeybindings: () => void;
  setPrompt: (prompt: InteractionPromptState) => void;
  setSpiderAggro: (aggroed: boolean) => void;
  recordPlayerHit: (damage: number) => void;
  setHitFlashIntensity: (intensity: number) => void;
  setPhysicsReady: (ready: boolean) => void;
  setNavMeshReady: (ready: boolean) => void;
  setNavMeshPathNodes: (count: number) => void;
  resetCombatStats: () => void;
}

const INITIAL_PROMPT: InteractionPromptState = {
  visible: false,
  key: "E",
  label: "",
  description: "",
  doorOpen: false,
  isAnimating: false,
  blocked: false,
};

const INITIAL_COMBAT: CombatHudState = {
  spiderName: GIANT_SPIDER_CONFIG.name,
  spiderAggroed: false,
  hitFlashIntensity: 0,
  hitCount: 0,
  lastDamage: 0,
};

const INITIAL_PLAYER: PlayerHudState = {
  hp: PLAYER_CONFIG.maxHp,
  maxHp: PLAYER_CONFIG.maxHp,
  stamina: PLAYER_CONFIG.maxStamina,
  maxStamina: PLAYER_CONFIG.maxStamina,
};

function cloneDefaultKeybindings(): Keybindings {
  return {
    moveForward: [...DEFAULT_KEYBINDINGS.moveForward],
    moveBackward: [...DEFAULT_KEYBINDINGS.moveBackward],
    moveLeft: [...DEFAULT_KEYBINDINGS.moveLeft],
    moveRight: [...DEFAULT_KEYBINDINGS.moveRight],
    interact: [...DEFAULT_KEYBINDINGS.interact],
    pause: [...DEFAULT_KEYBINDINGS.pause],
    toggleInspector: [...DEFAULT_KEYBINDINGS.toggleInspector],
  };
}

export const useGameStore = create<GameStoreState>()(
  immer((set) => ({
    paused: false,
    inspectorOpen: false,
    mouseSensitivity: PLAYER_CONFIG.mouseSensitivity,
    keybindings: cloneDefaultKeybindings(),
    player: { ...INITIAL_PLAYER },
    prompt: { ...INITIAL_PROMPT },
    combat: { ...INITIAL_COMBAT },
    subsystems: {
      physicsReady: false,
      navMeshReady: false,
      navMeshPathNodes: 0,
    },

    setPaused: (paused) =>
      set((state) => {
        state.paused = paused;
      }),

    setInspectorOpen: (open) =>
      set((state) => {
        state.inspectorOpen = open;
      }),

    setMouseSensitivity: (sensitivity) =>
      set((state) => {
        const parsed = GameSettingsSchema.safeParse({
          mouseSensitivity: sensitivity,
        });
        if (parsed.success) {
          state.mouseSensitivity = parsed.data.mouseSensitivity;
        }
      }),

    setActionKeys: (action, codes) =>
      set((state) => {
        const nextBindings = {
          ...state.keybindings,
          [action]: codes,
        };
        const parsed = KeybindingsSchema.safeParse(nextBindings);
        if (parsed.success) {
          state.keybindings = parsed.data;
        }
      }),

    resetKeybindings: () =>
      set((state) => {
        state.keybindings = cloneDefaultKeybindings();
      }),

    setPrompt: (prompt) =>
      set((state) => {
        if (
          state.prompt.visible === prompt.visible &&
          state.prompt.label === prompt.label &&
          state.prompt.description === prompt.description &&
          state.prompt.doorOpen === prompt.doorOpen &&
          state.prompt.isAnimating === prompt.isAnimating &&
          state.prompt.blocked === prompt.blocked &&
          state.prompt.key === prompt.key
        ) {
          return;
        }
        state.prompt = prompt;
      }),

    setSpiderAggro: (aggroed) =>
      set((state) => {
        state.combat.spiderAggroed = aggroed;
      }),

    recordPlayerHit: (damage) =>
      set((state) => {
        state.combat.hitCount += 1;
        state.combat.lastDamage = damage;
        state.combat.hitFlashIntensity = 1.0;
        // Clamp HP at 10 minimum for now while there is no death/respawn screen yet,
        // or let it reach 0 and allow rebirth recovery from pause menu!
        state.player.hp = Math.max(0, state.player.hp - damage);
      }),

    setHitFlashIntensity: (intensity) =>
      set((state) => {
        const quantized = Math.round(intensity * 20) / 20;
        if (state.combat.hitFlashIntensity !== quantized) {
          state.combat.hitFlashIntensity = quantized;
        }
      }),

    setPhysicsReady: (ready) =>
      set((state) => {
        state.subsystems.physicsReady = ready;
      }),

    setNavMeshReady: (ready) =>
      set((state) => {
        state.subsystems.navMeshReady = ready;
      }),

    setNavMeshPathNodes: (count) =>
      set((state) => {
        if (state.subsystems.navMeshPathNodes !== count) {
          state.subsystems.navMeshPathNodes = count;
        }
      }),

    resetCombatStats: () =>
      set((state) => {
        state.player = { ...INITIAL_PLAYER };
        state.combat = { ...INITIAL_COMBAT };
        state.prompt = { ...INITIAL_PROMPT };
      }),
  })),
);
