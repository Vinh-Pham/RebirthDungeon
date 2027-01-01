import type { DungeonEcsWorld, DungeonEntity } from "@/game/ecs/world";
import {
  DEFEND_CONFIG,
  DUNGEON_CONFIG,
  MELEE_CONFIG,
  VIEWMODEL_CONFIG,
  type PlayerState,
  type SwordAttackMove,
  type SwordAttackVariant,
} from "@/game/schemas";
import { useGameStore } from "@/store/gameStore";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  const inv = 1 - c;
  return 1 - inv * inv * inv;
}

function easeInOutQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

interface PoseOffset {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

function lerpPose(a: PoseOffset, b: PoseOffset, t: number): PoseOffset {
  return {
    offsetX: lerp(a.offsetX, b.offsetX, t),
    offsetY: lerp(a.offsetY, b.offsetY, t),
    offsetZ: lerp(a.offsetZ, b.offsetZ, t),
    rotX: lerp(a.rotX, b.rotX, t),
    rotY: lerp(a.rotY, b.rotY, t),
    rotZ: lerp(a.rotZ, b.rotZ, t),
  };
}

const ZERO_POSE: PoseOffset = {
  offsetX: 0,
  offsetY: 0,
  offsetZ: 0,
  rotX: 0,
  rotY: 0,
  rotZ: 0,
};

export interface MeleeHitEvent {
  enemyEntity: DungeonEntity;
  move: SwordAttackMove;
  knockbackDirX: number;
  knockbackDirZ: number;
}

export interface DungeonEcsStepContext {
  doorOpen: boolean;
  onEnemyMeleeHit?: (event: MeleeHitEvent) => void;
}

function beginAttackComboStep(
  playerEntity: DungeonEntity,
  comboIndex: 0 | 1 | 2,
): void {
  const ps = playerEntity.playerState;
  const melee = playerEntity.meleeAttack;
  if (!ps || !melee) {
    return;
  }

  const move = MELEE_CONFIG.moves[comboIndex];
  melee.active = true;
  melee.variantIndex = comboIndex;
  melee.variant = move.variant;
  melee.progress = 0;
  melee.hitChecked = false;
  melee.queuedNext = false;
  melee.nextComboIndex = ((comboIndex + 1) % 3) as 0 | 1 | 2;
  melee.comboResetTimer = MELEE_CONFIG.comboResetSec;

  ps.state = "attacking";
  ps.stateTime = 0;
  ps.stillnessTime = 0;
  ps.inspectProgress = 0;
  ps.inspectBlend = 0;
  ps.inspectCooldown = Math.max(ps.inspectCooldown, 2.2);

  useGameStore.getState().setActiveAttackLabel(move.label);
}

/**
 * Triggers a broadsword melee attack (or buffers the next hit in the 3-attack combo
 * when clicked during the latter half of an active swing).
 */
export function requestPlayerAttack(playerEntity: DungeonEntity): boolean {
  const ps = playerEntity.playerState;
  const melee = playerEntity.meleeAttack;
  if (!ps || !melee) {
    return false;
  }

  // Brief hit-stagger or active defensive guard cannot be overridden by LMB
  if (ps.staggerTimer > 0.08 || ps.defending) {
    return false;
  }

  if (melee.active) {
    if (melee.progress >= MELEE_CONFIG.queueThreshold) {
      melee.queuedNext = true;
      return true;
    }
    return false;
  }

  const index: 0 | 1 | 2 =
    melee.comboResetTimer > 0 ? melee.nextComboIndex : 0;
  beginAttackComboStep(playerEntity, index);
  return true;
}

/**
 * Sets whether the player is actively holding right-click sword defense.
 */
export function setPlayerDefending(
  playerEntity: DungeonEntity,
  defending: boolean,
): void {
  const ps = playerEntity.playerState;
  if (!ps) {
    return;
  }
  ps.defending = defending;
  if (defending) {
    ps.stillnessTime = 0;
    ps.inspectProgress = 0;
    ps.inspectCooldown = Math.max(ps.inspectCooldown, 2.0);

    const melee = playerEntity.meleeAttack;
    if (melee) {
      melee.queuedNext = false;
      // Allow responsive guard raise during attack recovery frames
      if (melee.active && melee.progress >= 0.62) {
        melee.active = false;
        melee.progress = 0;
        melee.hitChecked = false;
        useGameStore.getState().setActiveAttackLabel(null);
      }
    }
  }
}

/**
 * Returns true if the player is currently holding their broadsword up to defend.
 */
export function isPlayerDefending(playerEntity: DungeonEntity): boolean {
  const ps = playerEntity.playerState;
  if (!ps || !ps.defending || ps.staggerTimer > 0) {
    return false;
  }
  const melee = playerEntity.meleeAttack;
  return !melee?.active || ps.state === "defending";
}

/**
 * Triggers a crisp sword-block recoil pulse when the player absorbs an attack while defending.
 */
export function triggerPlayerBlockImpact(playerEntity: DungeonEntity): void {
  const ps = playerEntity.playerState;
  if (!ps) {
    return;
  }
  ps.blockImpactTimer = DEFEND_CONFIG.blockImpactDurationSec;
  ps.stillnessTime = 0;
  ps.inspectProgress = 0;
}

/**
 * Triggers the ECS stagger state on a player entity (e.g. when struck by the spider).
 */
export function triggerPlayerStagger(playerEntity: DungeonEntity): void {
  const ps = playerEntity.playerState;
  if (!ps) {
    return;
  }
  ps.state = "staggered";
  ps.stateTime = 0;
  ps.staggerTimer = VIEWMODEL_CONFIG.staggerDurationSec;
  ps.stillnessTime = 0;
  ps.inspectProgress = 0;
  ps.inspectCooldown = VIEWMODEL_CONFIG.inspectRepeatCooldownSec;

  const melee = playerEntity.meleeAttack;
  if (melee) {
    melee.active = false;
    melee.progress = 0;
    melee.queuedNext = false;
    melee.hitChecked = false;
  }
  useGameStore.getState().setActiveAttackLabel(null);
}

/**
 * Resets a player entity's ECS state machine & melee combo back to calm idle (e.g. on Reset Run).
 */
export function resetPlayerEcsState(playerEntity: DungeonEntity): void {
  const ps = playerEntity.playerState;
  if (ps) {
    ps.state = "idle";
    ps.stateTime = 0;
    ps.stillnessTime = 0;
    ps.inspectProgress = 0;
    ps.inspectCooldown = 0;
    ps.inspectBlend = 0;
    ps.defending = false;
    ps.defendBlend = 0;
    ps.blockImpactTimer = 0;
    ps.staggerTimer = 0;
    ps.walkCycle = 0;
    ps.walkBlend = 0;
    ps.swayX = 0;
    ps.swayY = 0;
    ps.strafeBank = 0;
  }

  const melee = playerEntity.meleeAttack;
  if (melee) {
    melee.active = false;
    melee.variantIndex = 0;
    melee.variant = MELEE_CONFIG.moves[0].variant;
    melee.progress = 0;
    melee.hitChecked = false;
    melee.queuedNext = false;
    melee.comboResetTimer = 0;
    melee.nextComboIndex = 0;
  }

  useGameStore.getState().setActiveAttackLabel(null);
}

/**
 * Miniplex ECS System 1: Evaluates player movement, active sword attacks, stillness
 * duration, and stagger recovery to drive player character state transitions:
 *   idle <-> walking <-> inspecting / attacking / staggered
 */
export function playerStateSystem(world: DungeonEcsWorld, dt: number): void {
  const players = world.with("playerState", "velocity");

  for (const entity of players) {
    const ps = entity.playerState;
    const vel = entity.velocity;
    const melee = entity.meleeAttack;

    const isMoving =
      vel.speed > 0.25 ||
      Math.abs(vel.forwardInput) > 0.01 ||
      Math.abs(vel.strafeInput) > 0.01;
    const lookMagnitude = Math.hypot(vel.lookDeltaX, vel.lookDeltaY);

    if (ps.inspectCooldown > 0) {
      ps.inspectCooldown = Math.max(0, ps.inspectCooldown - dt);
    }
    if (ps.blockImpactTimer > 0) {
      ps.blockImpactTimer = Math.max(0, ps.blockImpactTimer - dt);
    }

    if (melee && !melee.active && melee.comboResetTimer > 0) {
      melee.comboResetTimer = Math.max(0, melee.comboResetTimer - dt);
      if (melee.comboResetTimer === 0) {
        melee.nextComboIndex = 0;
      }
    }

    let nextState: PlayerState = ps.state;

    if (ps.staggerTimer > 0) {
      ps.staggerTimer = Math.max(0, ps.staggerTimer - dt);
      nextState =
        ps.staggerTimer > 0
          ? "staggered"
          : ps.defending
            ? "defending"
            : isMoving
              ? "walking"
              : "idle";
    } else if (melee?.active) {
      const move = MELEE_CONFIG.moves[melee.variantIndex];
      melee.progress += dt / move.durationSec;
      ps.stillnessTime = 0;
      ps.inspectProgress = 0;

      if (melee.progress >= 1) {
        if (melee.queuedNext && !ps.defending) {
          beginAttackComboStep(entity, melee.nextComboIndex);
          nextState = "attacking";
        } else {
          melee.active = false;
          melee.progress = 0;
          melee.hitChecked = false;
          melee.comboResetTimer = MELEE_CONFIG.comboResetSec;
          useGameStore.getState().setActiveAttackLabel(null);
          nextState = ps.defending
            ? "defending"
            : isMoving
              ? "walking"
              : "idle";
        }
      } else {
        nextState = "attacking";
      }
    } else if (ps.defending) {
      nextState = "defending";
      ps.stillnessTime = 0;
      ps.inspectProgress = 0;
    } else if (isMoving) {
      nextState = "walking";
      ps.stillnessTime = 0;
      ps.inspectProgress = 0;
    } else if (ps.state === "inspecting") {
      // Advance sword inspection choreography; quick sharp camera flick interrupts politely
      if (lookMagnitude > 42) {
        nextState = "idle";
        ps.stillnessTime = 0;
        ps.inspectProgress = 0;
        ps.inspectCooldown = 2.0;
      } else {
        ps.inspectProgress += dt / VIEWMODEL_CONFIG.inspectDurationSec;
        if (ps.inspectProgress >= 1) {
          ps.inspectProgress = 0;
          ps.stillnessTime = 0;
          ps.inspectCooldown = VIEWMODEL_CONFIG.inspectRepeatCooldownSec;
          nextState = "idle";
        }
      }
    } else {
      nextState = "idle";
      // Count continuous stillness while standing calm (slight look motion resets slowly)
      if (lookMagnitude > 28) {
        ps.stillnessTime = Math.max(0, ps.stillnessTime - dt * 1.5);
      } else {
        ps.stillnessTime += dt;
      }

      if (
        ps.inspectCooldown <= 0 &&
        ps.stillnessTime >= VIEWMODEL_CONFIG.inspectIdleDelaySec
      ) {
        nextState = "inspecting";
        ps.inspectProgress = 0;
      }
    }

    if (nextState !== ps.state) {
      ps.state = nextState;
      ps.stateTime = 0;
    } else {
      ps.stateTime += dt;
    }

    // Smooth locomotion & inspection blend factors (walk bob stays active while moving & swinging)
    const targetWalkBlend = isMoving && ps.staggerTimer <= 0 ? 1 : 0;
    ps.walkBlend = lerp(ps.walkBlend, targetWalkBlend, dt * 10);
    if (ps.walkBlend > 0.01) {
      const speedFactor = clamp(vel.speed / 4.4, 0.55, 1.25);
      ps.walkCycle += dt * VIEWMODEL_CONFIG.walkBobFrequency * speedFactor;
    }

    const targetInspectBlend = ps.state === "inspecting" ? 1 : 0;
    ps.inspectBlend = lerp(
      ps.inspectBlend,
      targetInspectBlend,
      dt * (targetInspectBlend > 0 ? 5.5 : 14.0),
    );

    const targetDefendBlend = ps.state === "defending" ? 1 : 0;
    ps.defendBlend = lerp(
      ps.defendBlend,
      targetDefendBlend,
      dt * (targetDefendBlend > 0 ? 15.0 : 11.5),
    );

    // Damped mouse-look inertial sway & strafe banking
    const targetSwayX = clamp(-vel.lookDeltaX * 0.00055, -0.045, 0.045);
    const targetSwayY = clamp(vel.lookDeltaY * 0.00045, -0.035, 0.035);
    ps.swayX = lerp(ps.swayX, targetSwayX, dt * 11);
    ps.swayY = lerp(ps.swayY, targetSwayY, dt * 11);
    ps.strafeBank = lerp(ps.strafeBank, -vel.strafeInput * 0.075, dt * 9);

    // Clear per-frame mouse look delta accumulator once consumed by ECS
    vel.lookDeltaX = 0;
    vel.lookDeltaY = 0;

    // Sync live ECS player state to Zustand store for HUD / debugging
    useGameStore.getState().setPlayerState(ps.state);
  }
}

/**
 * Miniplex ECS System 2: Resolves player broadsword melee hits at the active
 * strike frame of each attack move against living enemy entities.
 */
export function meleeCombatSystem(
  world: DungeonEcsWorld,
  ctx?: DungeonEcsStepContext,
): void {
  const attackers = world.with("meleeAttack", "transform");
  const enemies = world.with("enemyAI", "transform", "health");
  const doorwayZ = DUNGEON_CONFIG.doorwayZ;
  const doorOpen = ctx?.doorOpen ?? true;

  for (const attacker of attackers) {
    const melee = attacker.meleeAttack;
    if (!melee.active || melee.hitChecked) {
      continue;
    }

    const move = MELEE_CONFIG.moves[melee.variantIndex];
    if (melee.progress < move.hitPoint) {
      continue;
    }

    melee.hitChecked = true;

    const pTransform = attacker.transform;
    const forwardX = Math.sin(pTransform.yaw);
    const forwardZ = Math.cos(pTransform.yaw);

    for (const enemy of enemies) {
      if (enemy.health.hp <= 0 || enemy.enemyAI.aiState === "dead") {
        continue;
      }

      const eTransform = enemy.transform;

      // Prevent slashing straight through a closed solid dungeon door
      if (!doorOpen) {
        const playerInRoom = pTransform.z >= doorwayZ;
        const enemyInRoom = eTransform.z >= doorwayZ;
        if (playerInRoom !== enemyInRoom) {
          continue;
        }
      }

      const dx = eTransform.x - pTransform.x;
      const dz = eTransform.z - pTransform.z;
      const dist = Math.hypot(dx, dz);

      // Account for the giant spider's physical body radius (~0.85 m)
      const effectiveReach = move.reach + 0.85;
      if (dist > effectiveReach) {
        continue;
      }

      const dirX = dist > 0.001 ? dx / dist : forwardX;
      const dirZ = dist > 0.001 ? dz / dist : forwardZ;
      const facingDot = forwardX * dirX + forwardZ * dirZ;

      // Generous close-quarters cleave tolerance when point-blank
      if (dist > 1.55 && facingDot < move.arcCos) {
        continue;
      }

      enemy.health.hp = Math.max(0, enemy.health.hp - move.damage);
      ctx?.onEnemyMeleeHit?.({
        enemyEntity: enemy,
        move,
        knockbackDirX: dirX,
        knockbackDirZ: dirZ,
      });
    }
  }
}

/**
 * Computes the multi-phase broadsword inspection choreography pose for p in [0..1]:
 *   0.00..0.18: Raise sword up and inward across view to examine the blade
 *   0.18..0.44: Tilt left broad steel face & fuller toward the torchlight
 *   0.44..0.78: Flip wrist smoothly to inspect the opposite bevel & crossguard
 *   0.78..1.00: Lower smoothly back into ready guard stance
 */
function evaluateInspectPose(p: number): PoseOffset {
  const enter = smoothstep(0.0, 0.18, p);
  const exit = 1.0 - smoothstep(0.78, 1.0, p);
  const envelope = enter * exit;

  // Phase flip: -1 = inspecting left blade face, +1 = flipped to inspect opposite edge
  const flipPhase = smoothstep(0.4, 0.62, p);
  const admireWave = Math.sin(p * Math.PI * 3.0) * 0.05;

  // Pull hand inward & slightly up/forward so gauntlet, crossguard, and full blade stay cleanly framed
  const offsetX = -0.14 * envelope;
  const offsetY = (0.065 + Math.sin(p * Math.PI) * 0.02) * envelope;
  const offsetZ = (0.08 + Math.sin(p * Math.PI * 2) * 0.015) * envelope;

  // Tilt blade diagonally across camera, then smoothly roll & twist wrist to examine both faces
  const rotX = (-0.22 + admireWave * 0.7) * envelope;
  const rotY = lerp(0.55, -0.95, flipPhase) * envelope;
  const rotZ = (0.44 + lerp(0.16, -0.22, flipPhase) + admireWave) * envelope;

  return { offsetX, offsetY, offsetZ, rotX, rotY, rotZ };
}

/**
 * Evaluates one of the 3 distinct first-person broadsword attack animations for p in [0..1]:
 *   1. slash_right:   Upper-right wind-up -> explosive diagonal cleave down-left across center
 *   2. slash_left:    Cross-body left wind-up -> horizontal backhand sweep left-to-right
 *   3. overhead_chop: High overhead raise -> heavy vertical downward chop straight down center
 */
function evaluateAttackPose(
  variant: SwordAttackVariant,
  progress: number,
): PoseOffset {
  const p = clamp(progress, 0, 1);

  if (variant === "slash_right") {
    const windup: PoseOffset = {
      offsetX: 0.13,
      offsetY: 0.17,
      offsetZ: -0.06,
      rotX: -0.44,
      rotY: -0.34,
      rotZ: -0.5,
    };
    const strike: PoseOffset = {
      offsetX: -0.44,
      offsetY: -0.08,
      offsetZ: 0.16,
      rotX: 0.94,
      rotY: 0.88,
      rotZ: 1.24,
    };
    const follow: PoseOffset = {
      offsetX: -0.38,
      offsetY: -0.11,
      offsetZ: 0.06,
      rotX: 0.72,
      rotY: 0.68,
      rotZ: 0.98,
    };

    if (p < 0.24) {
      return lerpPose(ZERO_POSE, windup, easeOutCubic(p / 0.24));
    }
    if (p < 0.5) {
      return lerpPose(windup, strike, easeInOutQuad((p - 0.24) / 0.26));
    }
    if (p < 0.64) {
      return lerpPose(strike, follow, smoothstep(0.5, 0.64, p));
    }
    return lerpPose(follow, ZERO_POSE, easeOutCubic((p - 0.64) / 0.36));
  }

  if (variant === "slash_left") {
    const windup: PoseOffset = {
      offsetX: -0.45,
      offsetY: -0.03,
      offsetZ: -0.02,
      rotX: 0.28,
      rotY: 1.08,
      rotZ: 1.38,
    };
    const strike: PoseOffset = {
      offsetX: 0.18,
      offsetY: 0.06,
      offsetZ: 0.18,
      rotX: 0.64,
      rotY: -0.96,
      rotZ: -0.92,
    };
    const follow: PoseOffset = {
      offsetX: 0.14,
      offsetY: 0.02,
      offsetZ: 0.07,
      rotX: 0.44,
      rotY: -0.68,
      rotZ: -0.64,
    };

    if (p < 0.26) {
      return lerpPose(ZERO_POSE, windup, easeOutCubic(p / 0.26));
    }
    if (p < 0.54) {
      return lerpPose(windup, strike, easeInOutQuad((p - 0.26) / 0.28));
    }
    if (p < 0.68) {
      return lerpPose(strike, follow, smoothstep(0.54, 0.68, p));
    }
    return lerpPose(follow, ZERO_POSE, easeOutCubic((p - 0.68) / 0.32));
  }

  // Variant 3: overhead_chop (heavy vertical finisher cleave)
  const windup: PoseOffset = {
    offsetX: -0.15,
    offsetY: 0.31,
    offsetZ: -0.08,
    rotX: -0.96,
    rotY: 0.14,
    rotZ: 0.22,
  };
  const strike: PoseOffset = {
    offsetX: -0.22,
    offsetY: -0.18,
    offsetZ: 0.24,
    rotX: 1.34,
    rotY: 0.2,
    rotZ: 0.28,
  };
  const hold: PoseOffset = {
    offsetX: -0.21,
    offsetY: -0.19,
    offsetZ: 0.18,
    rotX: 1.24,
    rotY: 0.18,
    rotZ: 0.24,
  };

  if (p < 0.3) {
    return lerpPose(ZERO_POSE, windup, easeOutCubic(p / 0.3));
  }
  if (p < 0.56) {
    return lerpPose(windup, strike, easeInOutQuad((p - 0.3) / 0.26));
  }
  if (p < 0.68) {
    return lerpPose(strike, hold, smoothstep(0.56, 0.68, p));
  }
  return lerpPose(hold, ZERO_POSE, easeOutCubic((p - 0.68) / 0.32));
}

/**
 * Evaluates the close-in broadsword blocking guard pose + parry impact shudder
 * when absorbing an enemy strike while holding right-click.
 */
function evaluateDefendPose(
  defendBlend: number,
  blockImpactTimer: number,
  elapsed: number,
): PoseOffset {
  if (defendBlend <= 0.001 && blockImpactTimer <= 0) {
    return ZERO_POSE;
  }

  const impactPulse =
    blockImpactTimer > 0
      ? Math.sin(
          (blockImpactTimer / DEFEND_CONFIG.blockImpactDurationSec) * Math.PI,
        )
      : 0;

  // Steady guarded breathing brace while holding the blade close across the chest
  const braceBreath = Math.sin(elapsed * 2.6) * 0.003 * defendBlend;

  return {
    offsetX: -0.23 * defendBlend + impactPulse * 0.025,
    offsetY: (0.05 + braceBreath) * defendBlend - impactPulse * 0.028,
    offsetZ: -0.14 * defendBlend - impactPulse * 0.06,
    rotX: -0.2 * defendBlend - impactPulse * 0.19,
    rotY: 0.52 * defendBlend - impactPulse * 0.12,
    rotZ: 0.88 * defendBlend + impactPulse * 0.14,
  };
}

/**
 * Miniplex ECS System 3: Animates the first-person armored right hand & broadsword
 * based on the player's current ECS state (idle breath, figure-8 walk bob, sword
 * inspection choreography, close-in defend guard, 3-hit combo swings, sway, stagger).
 */
export function viewmodelAnimationSystem(
  world: DungeonEcsWorld,
  elapsed: number,
): void {
  const entities = world.with("playerState", "viewmodel");

  for (const entity of entities) {
    const ps = entity.playerState;
    const { rig } = entity.viewmodel;
    const melee = entity.meleeAttack;

    const motionDamp = melee?.active ? 0.3 : lerp(1.0, 0.32, ps.defendBlend);

    // 1. Subtle calm idle breathing motion
    const idleFactor = (1.0 - ps.walkBlend * 0.75) * motionDamp;
    const breathY = Math.sin(elapsed * 2.1) * 0.007 * idleFactor;
    const breathX = Math.cos(elapsed * 1.05) * 0.004 * idleFactor;
    const breathRotZ = Math.sin(elapsed * 1.4) * 0.014 * idleFactor;

    // 2. Rhythmic figure-8 FPS walk bob & stride tilt while moving
    const bobSin = Math.sin(ps.walkCycle);
    const bobDouble = Math.cos(ps.walkCycle * 2.0);
    const walkWeight = ps.walkBlend * motionDamp;
    const walkX = bobSin * VIEWMODEL_CONFIG.walkBobAmpX * walkWeight;
    const walkY =
      (bobDouble * 0.5 - 0.5) * VIEWMODEL_CONFIG.walkBobAmpY * walkWeight;
    const walkZ =
      Math.cos(ps.walkCycle) * VIEWMODEL_CONFIG.walkBobAmpZ * walkWeight;
    const walkRotX = bobDouble * 0.045 * walkWeight;
    const walkRotY = -bobSin * 0.055 * walkWeight;
    const walkRotZ = -bobSin * 0.065 * walkWeight;

    // 3. Sword inspection choreography (blended cleanly via inspectBlend)
    const insp = evaluateInspectPose(ps.inspectProgress);
    const ib = ps.inspectBlend;

    // 4. Close-in sword defending guard + block impact recoil
    const def = evaluateDefendPose(
      ps.defendBlend,
      ps.blockImpactTimer,
      elapsed,
    );

    // 5. Active 3-move broadsword attack animation
    const atk = melee?.active
      ? evaluateAttackPose(melee.variant, melee.progress)
      : ZERO_POSE;

    // 6. Spider hit stagger recoil jolt
    const staggerRatio =
      ps.staggerTimer > 0
        ? Math.sin(
            (ps.staggerTimer / VIEWMODEL_CONFIG.staggerDurationSec) * Math.PI,
          )
        : 0;
    const staggerX = staggerRatio * 0.06;
    const staggerY = -staggerRatio * 0.05;
    const staggerZ = -staggerRatio * 0.08;
    const staggerRotX = -staggerRatio * 0.34;
    const staggerRotZ = -staggerRatio * 0.28;

    rig.applyPose({
      offsetX:
        breathX +
        walkX +
        ps.swayX +
        insp.offsetX * ib +
        def.offsetX +
        atk.offsetX +
        staggerX,
      offsetY:
        breathY +
        walkY +
        ps.swayY +
        insp.offsetY * ib +
        def.offsetY +
        atk.offsetY +
        staggerY,
      offsetZ:
        walkZ + insp.offsetZ * ib + def.offsetZ + atk.offsetZ + staggerZ,
      rotX:
        walkRotX +
        ps.swayY * 1.4 +
        insp.rotX * ib +
        def.rotX +
        atk.rotX +
        staggerRotX,
      rotY:
        walkRotY + ps.swayX * 1.8 + insp.rotY * ib + def.rotY + atk.rotY,
      rotZ:
        breathRotZ +
        walkRotZ +
        ps.strafeBank +
        insp.rotZ * ib +
        def.rotZ +
        atk.rotZ +
        staggerRotZ,
    });
  }
}

/**
 * Runs all active ECS simulation systems for the current frame.
 */
export function stepDungeonEcs(
  world: DungeonEcsWorld,
  dt: number,
  elapsed: number,
  ctx?: DungeonEcsStepContext,
): void {
  playerStateSystem(world, dt);
  meleeCombatSystem(world, ctx);
  viewmodelAnimationSystem(world, elapsed);
}
