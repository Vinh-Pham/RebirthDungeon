import { create } from "zustand";
import { immer } from "zustand/middleware/immer";

import { applyCharacterXpGain } from "@/game/characterStats";
import {
  canEquipItemInSlot,
  DEFAULT_KEYBINDINGS,
  GameSettingsSchema,
  GIANT_SPIDER_CONFIG,
  INITIAL_CHARACTER_STATS,
  INVENTORY_CONFIG,
  ITEM_CATALOG,
  KeybindingsSchema,
  PLAYER_CONFIG,
  type CharacterBaseStats,
  type EquipmentSlotId,
  type InputAction,
  type InventoryStack,
  type Keybindings,
  type PlayerState,
} from "@/game/schemas";

export type InventorySlotLocation =
  | { kind: "grid"; index: number }
  | { kind: "equipment"; slotId: EquipmentSlotId };

export interface InteractionPromptState {
  visible: boolean;
  kind: "door" | "pickup";
  key: string;
  label: string;
  description: string;
  doorOpen: boolean;
  isAnimating: boolean;
  blocked: boolean;
}

export interface PickupNoticeState {
  itemId: string;
  itemName: string;
  quantity: number;
  seq: number;
}

export interface LevelUpNoticeState {
  level: number;
  apGained: number;
  xpGained: number;
  seq: number;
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
  lastHitWasCrit: boolean;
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
  inventoryOpen: boolean;
  characterOpen: boolean;
  inspectorOpen: boolean;
  mouseSensitivity: number;
  keybindings: Keybindings;
  player: PlayerHudState;
  characterBase: CharacterBaseStats;
  prompt: InteractionPromptState;
  combat: CombatHudState;
  subsystems: EngineSubsystemState;
  inventorySlots: (InventoryStack | null)[];
  equipmentSlots: Record<EquipmentSlotId, InventoryStack | null>;
  pickupNotice: PickupNoticeState | null;
  levelUpNotice: LevelUpNoticeState | null;

  // Actions called by Babylon 60 FPS loop (via useGameStore.getState()) or React UI
  setPaused: (paused: boolean) => void;
  setInventoryOpen: (open: boolean) => void;
  setCharacterOpen: (open: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
  setMouseSensitivity: (sensitivity: number) => void;
  setActionKeys: (action: InputAction, codes: string[]) => void;
  resetKeybindings: () => void;
  setPrompt: (prompt: InteractionPromptState) => void;
  setSpiderAggro: (aggroed: boolean) => void;
  recordPlayerHit: (damage: number) => void;
  recordPlayerBlockedHit: (damageTaken: number, rawDamage: number) => void;
  recordEnemyHit: (
    damage: number,
    remainingHp: number,
    dead: boolean,
    isCrit?: boolean,
  ) => void;
  gainXp: (amount: number) => void;
  consumeStamina: (amount: number) => void;
  regenerateVitals: (dt: number, defending?: boolean) => void;
  setActiveAttackLabel: (label: string | null) => void;
  setHitMarkerIntensity: (intensity: number) => void;
  setHitFlashIntensity: (intensity: number) => void;
  setBlockFlashIntensity: (intensity: number) => void;
  setPhysicsReady: (ready: boolean) => void;
  setNavMeshReady: (ready: boolean) => void;
  setNavMeshPathNodes: (count: number) => void;
  setPlayerState: (state: PlayerState) => void;
  setEcsEntities: (count: number) => void;
  addItemToInventory: (itemId: string, quantity: number) => number;
  moveInventoryItem: (
    from: InventorySlotLocation,
    to: InventorySlotLocation,
  ) => boolean;
  clearPickupNotice: () => void;
  clearLevelUpNotice: () => void;
  resetCombatStats: () => void;
}

const INITIAL_PROMPT: InteractionPromptState = {
  visible: false,
  kind: "door",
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
  lastHitWasCrit: false,
};

const INITIAL_PLAYER: PlayerHudState = {
  hp: PLAYER_CONFIG.maxHp,
  maxHp: PLAYER_CONFIG.maxHp,
  stamina: PLAYER_CONFIG.maxStamina,
  maxStamina: PLAYER_CONFIG.maxStamina,
  state: "idle",
};

function createEmptyInventorySlots(): (InventoryStack | null)[] {
  return Array.from({ length: INVENTORY_CONFIG.slotCount }, () => null);
}

function createInitialEquipmentSlots(): Record<
  EquipmentSlotId,
  InventoryStack | null
> {
  return {
    headgear: null,
    body: null,
    gloves: null,
    leggings: null,
    accessory1: null,
    accessory2: null,
    primaryWeapon: { itemId: "iron_broadsword", quantity: 1 },
    secondaryWeapon: null,
  };
}

function cloneDefaultKeybindings(): Keybindings {
  return {
    moveForward: [...DEFAULT_KEYBINDINGS.moveForward],
    moveBackward: [...DEFAULT_KEYBINDINGS.moveBackward],
    moveLeft: [...DEFAULT_KEYBINDINGS.moveLeft],
    moveRight: [...DEFAULT_KEYBINDINGS.moveRight],
    interact: [...DEFAULT_KEYBINDINGS.interact],
    toggleInventory: [...DEFAULT_KEYBINDINGS.toggleInventory],
    toggleCharacter: [...DEFAULT_KEYBINDINGS.toggleCharacter],
    pause: [...DEFAULT_KEYBINDINGS.pause],
    toggleInspector: [...DEFAULT_KEYBINDINGS.toggleInspector],
  };
}

let pickupNoticeSeq = 0;
let levelUpNoticeSeq = 0;

export const useGameStore = create<GameStoreState>()(
  immer((set) => ({
    paused: false,
    inventoryOpen: false,
    characterOpen: false,
    inspectorOpen: false,
    mouseSensitivity: PLAYER_CONFIG.mouseSensitivity,
    keybindings: cloneDefaultKeybindings(),
    player: { ...INITIAL_PLAYER },
    characterBase: { ...INITIAL_CHARACTER_STATS },
    prompt: { ...INITIAL_PROMPT },
    combat: { ...INITIAL_COMBAT },
    subsystems: {
      physicsReady: false,
      navMeshReady: false,
      navMeshPathNodes: 0,
      ecsEntities: 0,
    },
    inventorySlots: createEmptyInventorySlots(),
    equipmentSlots: createInitialEquipmentSlots(),
    pickupNotice: null,
    levelUpNotice: null,

    setPaused: (paused) =>
      set((state) => {
        state.paused = paused;
      }),

    setInventoryOpen: (open) =>
      set((state) => {
        state.inventoryOpen = open;
      }),

    setCharacterOpen: (open) =>
      set((state) => {
        state.characterOpen = open;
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
          state.prompt.kind === prompt.kind &&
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
        state.characterBase.hp = Math.max(0, state.characterBase.hp - damage);
        state.player.hp = Math.round(state.characterBase.hp);
      }),

    recordPlayerBlockedHit: (damageTaken, rawDamage) =>
      set((state) => {
        state.combat.blockedCount += 1;
        state.combat.lastDamage = damageTaken;
        state.combat.lastMitigatedDamage = Math.max(0, rawDamage - damageTaken);
        state.combat.blockFlashIntensity = 1.0;
        state.characterBase.hp = Math.max(
          0,
          state.characterBase.hp - damageTaken,
        );
        state.player.hp = Math.round(state.characterBase.hp);
      }),

    recordEnemyHit: (damage, remainingHp, dead, isCrit = false) =>
      set((state) => {
        state.combat.spiderHp = Math.max(0, remainingHp);
        state.combat.spiderDead = dead;
        state.combat.lastDealtDamage = damage;
        state.combat.lastHitWasCrit = isCrit;
        state.combat.hitMarkerIntensity = 1.0;
        if (dead) {
          state.combat.spiderAggroed = false;
        }
      }),

    gainXp: (amount) =>
      set((state) => {
        const res = applyCharacterXpGain(state.characterBase, amount);
        state.player.hp = Math.round(state.characterBase.hp);
        state.player.maxHp = Math.round(state.characterBase.maxHp);
        state.player.stamina = Math.round(state.characterBase.stamina);
        state.player.maxStamina = Math.round(state.characterBase.maxStamina);
        if (res.levelsGained > 0) {
          levelUpNoticeSeq += 1;
          state.levelUpNotice = {
            level: state.characterBase.level,
            apGained: res.apGained,
            xpGained: amount,
            seq: levelUpNoticeSeq,
          };
        }
      }),

    consumeStamina: (amount) =>
      set((state) => {
        if (amount <= 0) {
          return;
        }
        state.characterBase.stamina = Math.max(
          0,
          state.characterBase.stamina - amount,
        );
        state.player.stamina = Math.round(state.characterBase.stamina);
      }),

    regenerateVitals: (dt, defending = false) =>
      set((state) => {
        if (dt <= 0) {
          return;
        }
        const cb = state.characterBase;
        let changed = false;

        if (cb.mp < cb.maxMp) {
          cb.mp = Math.min(cb.maxMp, cb.mp + dt * 0.8);
          changed = true;
        }

        const stamRate = defending ? 1.2 : 4.5;
        if (cb.stamina < cb.maxStamina) {
          cb.stamina = Math.min(cb.maxStamina, cb.stamina + dt * stamRate);
          changed = true;
        }

        if (changed) {
          state.player.stamina = Math.round(cb.stamina);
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

    addItemToInventory: (itemId, quantity) => {
      const def = ITEM_CATALOG[itemId];
      if (!def || quantity <= 0) {
        return 0;
      }

      let added = 0;
      set((state) => {
        let remaining = quantity;

        // 1. Merge into existing partial stacks first
        for (let i = 0; i < state.inventorySlots.length && remaining > 0; i++) {
          const slot = state.inventorySlots[i];
          if (slot && slot.itemId === itemId && slot.quantity < def.maxStack) {
            const space = def.maxStack - slot.quantity;
            const take = Math.min(space, remaining);
            slot.quantity += take;
            remaining -= take;
            added += take;
          }
        }

        // 2. Fill empty inventory grid slots
        for (let i = 0; i < state.inventorySlots.length && remaining > 0; i++) {
          if (state.inventorySlots[i] === null) {
            const take = Math.min(def.maxStack, remaining);
            state.inventorySlots[i] = { itemId, quantity: take };
            remaining -= take;
            added += take;
          }
        }

        if (added > 0) {
          pickupNoticeSeq += 1;
          state.pickupNotice = {
            itemId,
            itemName: def.name,
            quantity: added,
            seq: pickupNoticeSeq,
          };
        }
      });

      return added;
    },

    moveInventoryItem: (from, to) => {
      if (
        from.kind === to.kind &&
        ((from.kind === "grid" && to.kind === "grid" && from.index === to.index) ||
          (from.kind === "equipment" &&
            to.kind === "equipment" &&
            from.slotId === to.slotId))
      ) {
        return false;
      }

      let moved = false;
      set((state) => {
        const readSlot = (loc: InventorySlotLocation): InventoryStack | null =>
          loc.kind === "grid"
            ? (state.inventorySlots[loc.index] ?? null)
            : state.equipmentSlots[loc.slotId];

        const writeSlot = (
          loc: InventorySlotLocation,
          val: InventoryStack | null,
        ) => {
          if (loc.kind === "grid") {
            if (loc.index >= 0 && loc.index < state.inventorySlots.length) {
              state.inventorySlots[loc.index] = val;
            }
          } else {
            state.equipmentSlots[loc.slotId] = val;
          }
        };

        const sourceStack = readSlot(from);
        if (!sourceStack) {
          return;
        }
        const sourceDef = ITEM_CATALOG[sourceStack.itemId];
        if (!sourceDef) {
          return;
        }

        const targetStack = readSlot(to);
        const targetDef = targetStack ? ITEM_CATALOG[targetStack.itemId] : null;

        // Validate equipment slot compatibility in both directions
        if (to.kind === "equipment" && !canEquipItemInSlot(sourceDef, to.slotId)) {
          return;
        }
        if (
          from.kind === "equipment" &&
          targetDef &&
          !canEquipItemInSlot(targetDef, from.slotId)
        ) {
          return;
        }

        // Stack merge when dropping identical stackable items onto a grid slot
        if (
          to.kind === "grid" &&
          targetStack &&
          targetStack.itemId === sourceStack.itemId &&
          targetStack.quantity < sourceDef.maxStack
        ) {
          const space = sourceDef.maxStack - targetStack.quantity;
          const transfer = Math.min(space, sourceStack.quantity);
          targetStack.quantity += transfer;
          sourceStack.quantity -= transfer;
          if (sourceStack.quantity <= 0) {
            writeSlot(from, null);
          }
          moved = true;
          return;
        }

        // Otherwise move or swap cleanly
        const srcCopy: InventoryStack = {
          itemId: sourceStack.itemId,
          quantity: sourceStack.quantity,
        };
        const dstCopy: InventoryStack | null = targetStack
          ? { itemId: targetStack.itemId, quantity: targetStack.quantity }
          : null;

        writeSlot(to, srcCopy);
        writeSlot(from, dstCopy);
        moved = true;
      });

      return moved;
    },

    clearPickupNotice: () =>
      set((state) => {
        state.pickupNotice = null;
      }),

    clearLevelUpNotice: () =>
      set((state) => {
        state.levelUpNotice = null;
      }),

    resetCombatStats: () =>
      set((state) => {
        state.inventoryOpen = false;
        state.characterOpen = false;
        state.player = { ...INITIAL_PLAYER };
        state.characterBase = { ...INITIAL_CHARACTER_STATS };
        state.combat = { ...INITIAL_COMBAT };
        state.prompt = { ...INITIAL_PROMPT };
        state.inventorySlots = createEmptyInventorySlots();
        state.equipmentSlots = createInitialEquipmentSlots();
        state.pickupNotice = null;
        state.levelUpNotice = null;
      }),
  })),
);
