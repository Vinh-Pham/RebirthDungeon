import { World } from "miniplex";

import type { SpiderAIState } from "@/game/createDungeonSpider";
import type { FirstPersonSwordHandle } from "@/game/createFirstPersonSword";
import type { PlayerState, SwordAttackVariant } from "@/game/schemas";

export interface TransformComponent {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface VelocityComponent {
  x: number;
  y: number;
  z: number;
  speed: number;
  strafeInput: number;
  forwardInput: number;
  lookDeltaX: number;
  lookDeltaY: number;
}

export interface PlayerStateComponent {
  state: PlayerState;
  stateTime: number;
  stillnessTime: number;
  inspectProgress: number; // 0..1 along sword inspection choreography
  inspectCooldown: number;
  inspectBlend: number; // 0..1 smooth blend into/out of inspect pose
  defending: boolean;
  defendBlend: number; // 0..1 smooth blend into/out of close sword guard
  blockImpactTimer: number;
  staggerTimer: number;
  walkCycle: number;
  walkBlend: number;
  swayX: number;
  swayY: number;
  strafeBank: number;
}

export interface ViewmodelComponent {
  rig: FirstPersonSwordHandle;
}

export interface MeleeAttackComponent {
  active: boolean;
  variantIndex: 0 | 1 | 2;
  variant: SwordAttackVariant;
  progress: number; // 0..1 along active attack swing
  hitChecked: boolean;
  queuedNext: boolean;
  comboResetTimer: number;
  nextComboIndex: 0 | 1 | 2;
}

export interface HealthComponent {
  hp: number;
  maxHp: number;
}

export interface EnemyAIComponent {
  enemyId: string;
  aiState: SpiderAIState;
  aggroed: boolean;
}

export interface InteractableComponent {
  kind: "door";
  open: boolean;
  animating: boolean;
}

export interface LootPickupComponent {
  itemId: string;
  quantity: number;
  focused: boolean;
}

export interface DungeonEntity {
  id: string;
  kind: "player" | "enemy" | "door" | "pickup";
  transform?: TransformComponent;
  velocity?: VelocityComponent;
  playerState?: PlayerStateComponent;
  viewmodel?: ViewmodelComponent;
  meleeAttack?: MeleeAttackComponent;
  health?: HealthComponent;
  enemyAI?: EnemyAIComponent;
  interactable?: InteractableComponent;
  loot?: LootPickupComponent;
}

export type DungeonEcsWorld = World<DungeonEntity>;

export function createDungeonEcsWorld(): DungeonEcsWorld {
  return new World<DungeonEntity>();
}
