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
  type PlayerState,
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
  spiderHp: number;
  spiderMaxHp: number;
  spiderDead: boolean;
  hitFlashIntensity: number;
  blockFlashIntensity: number;
  hitCount: number;
  blockedCount: number;
  lastDamage: number;
  lastMitigatedDamage: number;
  activeAttackLabel: string | null;
  hitMarkerIntensity: number;
  lastDealtDamage: number;
}

export interface PlayerHudState {
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  state: PlayerState;
}

export interface EngineSubsystemState {
  physicsReady: boolean;
  navMeshReady: boolean;
  navMeshPathNodes: number;
  ecsEntities: number;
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
  recordPlayerBlockedHit: (damageTaken: number, rawDamage: number) => void;
  recordEnemyHit: (damage: number, remainingHp: number, dead: boolean) => void;
  setActiveAttackLabel: (label: string | null) => void;
  setHitMarkerIntensity: (intensity: number) => void;
  setHitFlashIntensity: (intensity: number) => void;
  setBlockFlashIntensity: (intensity: number) => void;
  setPhysicsReady: (ready: boolean) => void;
  setNavMeshReady: (ready: boolean) => void;
  setNavMeshPathNodes: (count: number) => void;
  setPlayerState: (state: PlayerState) => void;
  setEcsEntities: (count: number) => void;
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
  spiderHp: GIANT_SPIDER_CONFIG.maxHp,
  spiderMaxHp: GIANT_SPIDER_CONFIG.maxHp,
  spiderDead: false,
  hitFlashIntensity: 0,
  blockFlashIntensity: 0,
  hitCount: 0,
  blockedCount: 0,
  lastDamage: 0,
  lastMitigatedDamage: 0,
  activeAttackLabel: null,
  hitMarkerIntensity: 0,
  lastDealtDamage: 0,
};

const INITIAL_PLAYER: PlayerHudState = {
  hp: PLAYER_CONFIG.maxHp,
  maxHp: PLAYER_CONFIG.maxHp,
  stamina: PLAYER_CONFIG.maxStamina,
  maxStamina: PLAYER_CONFIG.maxStamina,
  state: "idle",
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
      ecsEntities: 0,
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

    recordPlayerBlockedHit: (damageTaken, rawDamage) =>
      set((state) => {
        state.combat.blockedCount += 1;
        state.combat.lastDamage = damageTaken;
        state.combat.lastMitigatedDamage = Math.max(0, rawDamage - damageTaken);
        state.combat.blockFlashIntensity = 1.0;
        state.player.hp = Math.max(0, state.player.hp - damageTaken);
      }),

    recordEnemyHit: (damage, remainingHp, dead) =>
      set((state) => {
        state.combat.spiderHp = Math.max(0, remainingHp);
        state.combat.spiderDead = dead;
        state.combat.lastDealtDamage = damage;
        state.combat.hitMarkerIntensity = 1.0;
        if (dead) {
          state.combat.spiderAggroed = false;
        }
      }),

    setActiveAttackLabel: (label) =>
      set((state) => {
        if (state.combat.activeAttackLabel !== label) {
          state.combat.activeAttackLabel = label;
        }
      }),

    setHitMarkerIntensity: (intensity) =>
      set((state) => {
        const quantized = Math.round(intensity * 20) / 20;
        if (state.combat.hitMarkerIntensity !== quantized) {
          state.combat.hitMarkerIntensity = quantized;
        }
      }),

    setHitFlashIntensity: (intensity) =>
      set((state) => {
        const quantized = Math.round(intensity * 20) / 20;
        if (state.combat.hitFlashIntensity !== quantized) {
          state.combat.hitFlashIntensity = quantized;
        }
      }),

    setBlockFlashIntensity: (intensity) =>
      set((state) => {
        const quantized = Math.round(intensity * 20) / 20;
        if (state.combat.blockFlashIntensity !== quantized) {
          state.combat.blockFlashIntensity = quantized;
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

    setPlayerState: (playerState) =>
      set((state) => {
        if (state.player.state !== playerState) {
          state.player.state = playerState;
        }
      }),

    setEcsEntities: (count) =>
      set((state) => {
        if (state.subsystems.ecsEntities !== count) {
          state.subsystems.ecsEntities = count;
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
