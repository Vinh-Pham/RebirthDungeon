import { z } from "zod";

export const Vec3Schema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  z: z.number().finite(),
});

export const PlayerConfigSchema = z.object({
  spawn: Vec3Schema,
  eyeHeight: z.number().positive(),
  capsuleHeight: z.number().positive(),
  capsuleRadius: z.number().positive(),
  moveSpeed: z.number().positive(),
  groundAcceleration: z.number().positive(),
  gravity: z.number().positive(),
  maxHp: z.number().int().positive(),
  maxStamina: z.number().int().positive(),
  mouseSensitivity: z.number().min(0.0005).max(0.01),
});

export const EnemyConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  spawn: Vec3Schema,
  scale: z.number().positive(),
  maxHp: z.number().int().positive(),
  chaseSpeed: z.number().positive(),
  turnSpeed: z.number().positive(),
  aggroRangeOpenDoor: z.number().positive(),
  attackDamage: z.number().int().positive(),
  attackTriggerRange: z.number().positive(),
  attackHitRange: z.number().positive(),
  minSeparation: z.number().positive(),
  knockbackImpulse: z.number().positive(),
  knockbackDecay: z.number().positive(),
  windupDuration: z.number().positive(),
  strikeDuration: z.number().positive(),
  recoverDuration: z.number().positive(),
  attackCooldown: z.number().nonnegative(),
});

export const DungeonConfigSchema = z.object({
  wallLength: z.number().positive(),
  wallHeight: z.number().positive(),
  wallThickness: z.number().positive(),
  doorwayZ: z.number(),
  doorHingeX: z.number(),
  doorInteractRange: z.number().positive(),
  doorOpenAngleRad: z.number(),
  doorAnimDuration: z.number().positive(),
});

export const GameSettingsSchema = z.object({
  mouseSensitivity: z.number().min(0.0005).max(0.01),
});

export const InputActionSchema = z.enum([
  "moveForward",
  "moveBackward",
  "moveLeft",
  "moveRight",
  "interact",
  "pause",
  "toggleInspector",
]);

export const PlayerStateSchema = z.enum([
  "idle",
  "walking",
  "inspecting",
  "attacking",
  "defending",
  "staggered",
]);

export const DefendConfigSchema = z.object({
  damageMultiplier: z.number().min(0).max(1),
  knockbackMultiplier: z.number().min(0).max(1),
  moveSpeedMultiplier: z.number().min(0.1).max(1),
  blockImpactDurationSec: z.number().positive(),
  blockFlashDurationSec: z.number().positive(),
});

export const SwordAttackVariantSchema = z.enum([
  "slash_right",
  "slash_left",
  "overhead_chop",
]);

export const SwordAttackMoveSchema = z.object({
  variant: SwordAttackVariantSchema,
  label: z.string().min(1),
  durationSec: z.number().positive(),
  hitPoint: z.number().min(0.1).max(0.9),
  damage: z.number().int().positive(),
  knockback: z.number().nonnegative(),
  reach: z.number().positive(),
  arcCos: z.number().min(-1).max(1),
});

export const MeleeConfigSchema = z.object({
  comboResetSec: z.number().positive(),
  queueThreshold: z.number().min(0.1).max(0.95),
  hitMarkerDurationSec: z.number().positive(),
  moves: z.tuple([
    SwordAttackMoveSchema,
    SwordAttackMoveSchema,
    SwordAttackMoveSchema,
  ]),
});

export const ViewmodelConfigSchema = z.object({
  basePosition: Vec3Schema,
  baseRotation: Vec3Schema,
  scale: z.number().positive(),
  inspectIdleDelaySec: z.number().positive(),
  inspectDurationSec: z.number().positive(),
  inspectRepeatCooldownSec: z.number().positive(),
  staggerDurationSec: z.number().positive(),
  walkBobFrequency: z.number().positive(),
  walkBobAmpX: z.number().nonnegative(),
  walkBobAmpY: z.number().nonnegative(),
  walkBobAmpZ: z.number().nonnegative(),
});

export const KeybindingCodesSchema = z.array(z.string().min(1)).min(1);

export const KeybindingsSchema = z.object({
  moveForward: KeybindingCodesSchema,
  moveBackward: KeybindingCodesSchema,
  moveLeft: KeybindingCodesSchema,
  moveRight: KeybindingCodesSchema,
  interact: KeybindingCodesSchema,
  pause: KeybindingCodesSchema,
  toggleInspector: KeybindingCodesSchema,
});

export type Vec3Config = z.infer<typeof Vec3Schema>;
export type PlayerConfig = z.infer<typeof PlayerConfigSchema>;
export type EnemyConfig = z.infer<typeof EnemyConfigSchema>;
export type DungeonConfig = z.infer<typeof DungeonConfigSchema>;
export type GameSettings = z.infer<typeof GameSettingsSchema>;
export type InputAction = z.infer<typeof InputActionSchema>;
export type Keybindings = z.infer<typeof KeybindingsSchema>;
export type PlayerState = z.infer<typeof PlayerStateSchema>;
export type DefendConfig = z.infer<typeof DefendConfigSchema>;
export type SwordAttackVariant = z.infer<typeof SwordAttackVariantSchema>;
export type SwordAttackMove = z.infer<typeof SwordAttackMoveSchema>;
export type MeleeConfig = z.infer<typeof MeleeConfigSchema>;
export type ViewmodelConfig = z.infer<typeof ViewmodelConfigSchema>;

/**
 * Validated static RPG and dungeon configuration parsed once at startup via Zod v4.
 */
export const PLAYER_CONFIG: PlayerConfig = PlayerConfigSchema.parse({
  spawn: { x: 0, y: 0, z: -1.5 },
  eyeHeight: 1.7,
  capsuleHeight: 1.78,
  capsuleRadius: 0.42,
  moveSpeed: 4.4,
  groundAcceleration: 36.0,
  gravity: 22.0,
  maxHp: 100,
  maxStamina: 100,
  mouseSensitivity: 0.0022,
});

export const GIANT_SPIDER_CONFIG: EnemyConfig = EnemyConfigSchema.parse({
  id: "giant_black_spider",
  name: "Giant Black Spider",
  spawn: { x: 0, y: 0, z: 15.6 },
  scale: 0.96,
  maxHp: 80,
  chaseSpeed: 3.15,
  turnSpeed: 5.5,
  aggroRangeOpenDoor: 12.0,
  attackDamage: 15,
  attackTriggerRange: 2.45,
  attackHitRange: 2.75,
  minSeparation: 1.45,
  knockbackImpulse: 11.5,
  knockbackDecay: 6.5,
  windupDuration: 0.38,
  strikeDuration: 0.18,
  recoverDuration: 0.52,
  attackCooldown: 0.35,
});

export const DUNGEON_CONFIG: DungeonConfig = DungeonConfigSchema.parse({
  wallLength: 4.0,
  wallHeight: 3.6,
  wallThickness: 0.54,
  doorwayZ: 8.0,
  doorHingeX: -0.78,
  doorInteractRange: 3.4,
  doorOpenAngleRad: -(105 * Math.PI) / 180,
  doorAnimDuration: 0.95,
});

export const DEFAULT_KEYBINDINGS: Keybindings = KeybindingsSchema.parse({
  moveForward: ["KeyW", "ArrowUp"],
  moveBackward: ["KeyS", "ArrowDown"],
  moveLeft: ["KeyA", "ArrowLeft"],
  moveRight: ["KeyD", "ArrowRight"],
  interact: ["KeyE"],
  pause: ["Escape"],
  toggleInspector: ["F1"],
});

export const VIEWMODEL_CONFIG: ViewmodelConfig = ViewmodelConfigSchema.parse({
  basePosition: { x: 0.3, y: -0.25, z: 0.68 },
  baseRotation: { x: 0.28, y: -0.22, z: 0.16 },
  scale: 0.78,
  inspectIdleDelaySec: 2.5,
  inspectDurationSec: 4.8,
  inspectRepeatCooldownSec: 5.5,
  staggerDurationSec: 0.36,
  walkBobFrequency: 9.2,
  walkBobAmpX: 0.03,
  walkBobAmpY: 0.026,
  walkBobAmpZ: 0.02,
});

export const DEFEND_CONFIG: DefendConfig = DefendConfigSchema.parse({
  damageMultiplier: 0.35,
  knockbackMultiplier: 0.38,
  moveSpeedMultiplier: 0.68,
  blockImpactDurationSec: 0.24,
  blockFlashDurationSec: 0.45,
});

export const MELEE_CONFIG: MeleeConfig = MeleeConfigSchema.parse({
  comboResetSec: 1.25,
  queueThreshold: 0.45,
  hitMarkerDurationSec: 0.22,
  moves: [
    {
      variant: "slash_right",
      label: "Diagonal Slash",
      durationSec: 0.46,
      hitPoint: 0.36,
      damage: 20,
      knockback: 4.8,
      reach: 3.1,
      arcCos: 0.42,
    },
    {
      variant: "slash_left",
      label: "Backhand Sweep",
      durationSec: 0.48,
      hitPoint: 0.38,
      damage: 24,
      knockback: 5.4,
      reach: 3.25,
      arcCos: 0.34,
    },
    {
      variant: "overhead_chop",
      label: "Overhead Cleave",
      durationSec: 0.58,
      hitPoint: 0.44,
      damage: 36,
      knockback: 8.2,
      reach: 3.45,
      arcCos: 0.5,
    },
  ],
});

/**
 * Formats a DOM KeyboardEvent.code into a concise HUD keycap label.
 */
export function formatKeyCode(code: string): string {
  if (code.startsWith("Key") && code.length === 4) {
    return code.slice(3);
  }
  if (code.startsWith("Digit") && code.length === 6) {
    return code.slice(5);
  }
  switch (code) {
    case "Escape":
      return "Esc";
    case "Space":
      return "Space";
    case "ArrowUp":
      return "↑";
    case "ArrowDown":
      return "↓";
    case "ArrowLeft":
      return "←";
    case "ArrowRight":
      return "→";
    case "ShiftLeft":
    case "ShiftRight":
      return "Shift";
    default:
      return code;
  }
}
