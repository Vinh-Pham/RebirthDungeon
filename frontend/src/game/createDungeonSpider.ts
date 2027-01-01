import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

import type { DungeonNavMesh } from "@/game/dungeonNavMesh";
import {
  DUNGEON_CONFIG,
  GIANT_SPIDER_CONFIG,
  type EnemyConfig,
} from "@/game/schemas";

export type SpiderAIState =
  | "idle"
  | "chase"
  | "windup"
  | "strike"
  | "recover"
  | "hurt"
  | "dead";

export interface SpiderDamageResult {
  dealt: number;
  hp: number;
  dead: boolean;
}

export interface SpiderUpdateContext {
  dt: number;
  elapsed: number;
  playerPosition: Vector3;
  doorOpen: boolean;
  isPaused: boolean;
  navMesh: DungeonNavMesh;
}

export interface DungeonSpiderCallbacks {
  onPlayerHit?: (knockbackDir: Vector3, damage: number) => void;
  onAggroChange?: (aggroed: boolean) => void;
  onPathNodesChange?: (count: number) => void;
}

export interface DungeonSpiderHandle {
  update: (ctx: SpiderUpdateContext) => void;
  takeDamage: (
    amount: number,
    knockbackDir: Vector3,
    knockbackForce: number,
  ) => SpiderDamageResult;
  reset: () => void;
  dispose: () => void;
  getState: () => SpiderAIState;
  getPosition: () => Vector3;
  getHp: () => number;
  isDead: () => boolean;
}

interface LegRig {
  side: 1 | -1; // +1 = right (+X), -1 = left (-X)
  index: number; // 0 = front-most .. 3 = rear-most
  hipPivot: TransformNode;
  kneePivot: TransformNode;
  baseYaw: number;
  phaseOffset: number;
  scale: number;
}

const BODY_REST_Y = 0.56;
const KNEE_OFFSET_X = 0.72;
const KNEE_OFFSET_Y = 0.34;
const NAV_REPATH_INTERVAL = 0.14; // seconds

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

/**
 * Safety guard ensuring the spider stays inside dungeon geometry even during
 * lunge frames or before the Recast navmesh finishes initial WASM boot.
 */
function clampSpiderPosition(pos: Vector3, doorOpen: boolean): void {
  const doorwayZ = DUNGEON_CONFIG.doorwayZ;
  pos.z = clamp(pos.z, -3.0, 18.85);

  if (!doorOpen) {
    if (pos.z >= doorwayZ) {
      pos.z = Math.max(pos.z, doorwayZ + 0.95);
    } else {
      pos.z = Math.min(pos.z, doorwayZ - 0.95);
    }
  }

  if (pos.z > doorwayZ + 0.85) {
    pos.x = clamp(pos.x, -4.95, 4.95);
  } else if (pos.z >= doorwayZ - 0.85) {
    pos.x = clamp(pos.x, -0.35, 0.35);
  } else {
    pos.x = clamp(pos.x, -1.15, 1.15);
  }
}

/**
 * Loads the Sculta-modeled giant black spider parts, assembles an articulated
 * 8-leg + dual-fang rig, and runs Recast navmesh pathfinding, aggro, chase,
 * fang-baring attack, and hit logic driven by Zod-validated EnemyConfig.
 */
export function createDungeonSpider(
  scene: Scene,
  callbacks?: DungeonSpiderCallbacks,
  config: EnemyConfig = GIANT_SPIDER_CONFIG,
): DungeonSpiderHandle {
  const spawn = new Vector3(config.spawn.x, config.spawn.y, config.spawn.z);
  const doorwayZ = DUNGEON_CONFIG.doorwayZ;

  const root = new TransformNode("dungeonSpiderRoot", scene);
  root.position.copyFrom(spawn);
  root.rotation.y = Math.PI; // Initially faces -Z (toward the doorway)
  root.scaling.setAll(config.scale);

  const bodyPivot = new TransformNode("spiderBodyPivot", scene);
  bodyPivot.parent = root;
  bodyPivot.position.set(0, BODY_REST_Y, 0);

  const leftFangPivot = new TransformNode("spiderLeftFangPivot", scene);
  leftFangPivot.parent = bodyPivot;
  leftFangPivot.position.set(-0.095, 0.015, 0.42);

  const rightFangPivot = new TransformNode("spiderRightFangPivot", scene);
  rightFangPivot.parent = bodyPivot;
  rightFangPivot.position.set(0.095, 0.015, 0.42);

  const legDefs: Array<{
    z: number;
    x: number;
    yaw: number;
    scale: number;
  }> = [
    { z: 0.23, x: 0.27, yaw: -0.78, scale: 1.07 }, // Pair 1 (front-most)
    { z: 0.08, x: 0.30, yaw: -0.26, scale: 0.97 }, // Pair 2
    { z: -0.09, x: 0.29, yaw: 0.24, scale: 0.97 }, // Pair 3
    { z: -0.23, x: 0.25, yaw: 0.76, scale: 1.08 }, // Pair 4 (rear-most)
  ];

  const legs: LegRig[] = [];
  for (const side of [1, -1] as const) {
    legDefs.forEach((def, index) => {
      const hipPivot = new TransformNode(
        `spiderHip_${side > 0 ? "R" : "L"}_${index}`,
        scene,
      );
      hipPivot.parent = bodyPivot;
      hipPivot.position.set(side * def.x, -0.02, def.z);
      hipPivot.scaling.setAll(def.scale);

      const baseYaw = side > 0 ? def.yaw : Math.PI - def.yaw;
      hipPivot.rotation.y = baseYaw;

      const kneePivot = new TransformNode(
        `spiderKnee_${side > 0 ? "R" : "L"}_${index}`,
        scene,
      );
      kneePivot.parent = hipPivot;
      kneePivot.position.set(KNEE_OFFSET_X, KNEE_OFFSET_Y, 0);

      const groupB = (index % 2 === 0) !== (side < 0);
      const phaseOffset = (groupB ? Math.PI : 0) + index * 0.28;

      legs.push({
        side,
        index,
        hipPivot,
        kneePivot,
        baseYaw,
        phaseOffset,
        scale: def.scale,
      });
    });
  }

  let disposed = false;
  let loaded = false;
  let state: SpiderAIState = "idle";
  let aggroed = false;
  let hp = config.maxHp;
  let stateTimer = 0;
  let attackCooldown = 0;
  let hitAppliedThisStrike = false;
  let hurtTimer = 0;
  let hitFlashTimer = 0;
  let deathProgress = 0;
  let gaitPhase = 0;
  let moveBlend = 0;
  let repathTimer = 0;
  let currentPath: Vector3[] = [];
  const strikeDir = new Vector3(0, 0, -1);
  const knockbackVel = new Vector3(0, 0, 0);

  const flashableMaterials: Array<{
    mat: { emissiveColor?: Color3 };
    baseEmissive: Color3;
  }> = [];
  const hitFlashColor = new Color3(0.85, 0.14, 0.08);

  const setAggro = (next: boolean) => {
    if (aggroed === next) {
      return;
    }
    aggroed = next;
    callbacks?.onAggroChange?.(aggroed);
  };

  const applyHitFlash = (intensity: number) => {
    const t = clamp(intensity, 0, 1);
    for (const entry of flashableMaterials) {
      if (entry.mat.emissiveColor) {
        Color3.LerpToRef(
          entry.baseEmissive,
          hitFlashColor,
          t,
          entry.mat.emissiveColor,
        );
      }
    }
  };

  // Load all 4 Sculta spider GLB assets asynchronously
  void (async () => {
    try {
      const [bodyC, fangC, upperC, lowerC] = await Promise.all([
        LoadAssetContainerAsync("/models/spider_body.glb", scene),
        LoadAssetContainerAsync("/models/spider_fang.glb", scene),
        LoadAssetContainerAsync("/models/spider_leg_upper.glb", scene),
        LoadAssetContainerAsync("/models/spider_leg_lower.glb", scene),
      ]);

      if (disposed || scene.isDisposed) {
        bodyC.dispose();
        fangC.dispose();
        upperC.dispose();
        lowerC.dispose();
        return;
      }

      for (const container of [bodyC, fangC, upperC, lowerC]) {
        for (const mat of container.materials) {
          if ("maxSimultaneousLights" in mat) {
            (mat as { maxSimultaneousLights: number }).maxSimultaneousLights = 8;
          }
          const emissiveMat = mat as unknown as { emissiveColor?: Color3 };
          if (emissiveMat.emissiveColor) {
            flashableMaterials.push({
              mat: emissiveMat,
              baseEmissive: emissiveMat.emissiveColor.clone(),
            });
          }
        }
      }

      const bodyInst = bodyC.instantiateModelsToScene(
        (n) => `spider_body_${n}`,
        false,
      );
      for (const n of bodyInst.rootNodes) {
        n.parent = bodyPivot;
      }

      const rightFangInst = fangC.instantiateModelsToScene(
        (n) => `spider_fang_R_${n}`,
        false,
      );
      for (const n of rightFangInst.rootNodes) {
        n.parent = rightFangPivot;
      }

      const leftFangMirror = new TransformNode("spiderLeftFangMirror", scene);
      leftFangMirror.parent = leftFangPivot;
      leftFangMirror.scaling.x = -1;
      const leftFangInst = fangC.instantiateModelsToScene(
        (n) => `spider_fang_L_${n}`,
        false,
      );
      for (const n of leftFangInst.rootNodes) {
        n.parent = leftFangMirror;
      }

      legs.forEach((leg, i) => {
        const uInst = upperC.instantiateModelsToScene(
          (n) => `spider_upper_${i}_${n}`,
          false,
        );
        for (const n of uInst.rootNodes) {
          n.parent = leg.hipPivot;
        }

        const lInst = lowerC.instantiateModelsToScene(
          (n) => `spider_lower_${i}_${n}`,
          false,
        );
        for (const n of lInst.rootNodes) {
          n.parent = leg.kneePivot;
        }
      });

      loaded = true;
    } catch (err) {
      console.error("Failed to load Sculta spider models:", err);
    }
  })();

  const isSeparatedByClosedDoor = (
    playerPos: Vector3,
    doorOpen: boolean,
  ): boolean => {
    if (doorOpen) {
      return false;
    }
    const spiderInRoom = root.position.z >= doorwayZ;
    const playerInRoom = playerPos.z >= doorwayZ;
    return spiderInRoom !== playerInRoom;
  };

  const rotateToward = (
    targetX: number,
    targetZ: number,
    dt: number,
    speedMult = 1,
  ): void => {
    const dx = targetX - root.position.x;
    const dz = targetZ - root.position.z;
    if (Math.hypot(dx, dz) < 0.05) {
      return;
    }
    const desiredYaw = Math.atan2(dx, dz);
    const diff = normalizeAngle(desiredYaw - root.rotation.y);
    const maxStep = config.turnSpeed * speedMult * dt;
    root.rotation.y = normalizeAngle(
      root.rotation.y + clamp(diff, -maxStep, maxStep),
    );
  };

  const computeNextWaypoint = (
    playerPosition: Vector3,
    doorOpen: boolean,
    blockedByDoor: boolean,
    navMesh: DungeonNavMesh,
  ): { x: number; z: number } => {
    // When separated by a closed door, stalk right up to the doorway threshold
    const goal = blockedByDoor
      ? new Vector3(
          0,
          0,
          root.position.z >= doorwayZ ? doorwayZ + 1.05 : doorwayZ - 1.05,
        )
      : playerPosition;

    // Query Recast Detour NavMesh periodically for obstacle-aware waypoints
    if (navMesh.isReady() && repathTimer <= 0) {
      repathTimer = NAV_REPATH_INTERVAL;
      currentPath = navMesh.computePath(root.position, goal);
      callbacks?.onPathNodesChange?.(currentPath.length);
    }

    // Advance past reached waypoints along the Recast path
    while (currentPath.length > 1) {
      const wp = currentPath[0];
      if (Math.hypot(wp.x - root.position.x, wp.z - root.position.z) < 0.45) {
        currentPath.shift();
      } else {
        break;
      }
    }

    if (currentPath.length > 0) {
      return { x: currentPath[0].x, z: currentPath[0].z };
    }

    // Fallback waypoint before Recast WASM finishes initial tile build
    if (!blockedByDoor && doorOpen) {
      const spiderInRoom = root.position.z > doorwayZ + 0.7;
      const playerInHall = playerPosition.z < doorwayZ - 0.3;
      if (spiderInRoom && playerInHall && Math.abs(root.position.x) > 0.32) {
        return { x: 0, z: doorwayZ + 0.85 };
      }
    }

    return { x: goal.x, z: goal.z };
  };

  const update = (ctx: SpiderUpdateContext) => {
    if (disposed || !loaded || ctx.isPaused) {
      return;
    }

    const { dt, elapsed, playerPosition, doorOpen, navMesh } = ctx;
    if (attackCooldown > 0) {
      attackCooldown = Math.max(0, attackCooldown - dt);
    }
    if (repathTimer > 0) {
      repathTimer = Math.max(0, repathTimer - dt);
    }

    // Apply decaying sword-hit knockback velocity even during hurt/death frames
    if (knockbackVel.lengthSquared() > 0.0004) {
      root.position.x += knockbackVel.x * dt;
      root.position.z += knockbackVel.z * dt;
      clampSpiderPosition(root.position, doorOpen);
      knockbackVel.scaleInPlace(Math.exp(-9.5 * dt));
    } else {
      knockbackVel.setAll(0);
    }

    // Decay crimson hit-flash emissive tint back to base chitin color
    if (hitFlashTimer > 0) {
      hitFlashTimer = Math.max(0, hitFlashTimer - dt);
      applyHitFlash(hitFlashTimer / 0.22);
    }

    // Dead state: dramatic collapse & leg-curl death animation
    if (state === "dead") {
      deathProgress = Math.min(1, deathProgress + dt / 0.82);
      const t = smoothstep(deathProgress);

      bodyPivot.position.y = lerp(BODY_REST_Y, 0.28, t);
      bodyPivot.position.z = lerp(bodyPivot.position.z, 0, dt * 6);
      bodyPivot.rotation.x = lerp(bodyPivot.rotation.x, -0.22, t);
      bodyPivot.rotation.z = lerp(0, 2.75, t);

      const limpFangPitch = lerp(-0.1, 0.22, t);
      rightFangPivot.rotation.x = limpFangPitch;
      rightFangPivot.rotation.z = lerp(0.06, -0.08, t);
      rightFangPivot.rotation.y = 0;
      leftFangPivot.rotation.x = limpFangPitch;
      leftFangPivot.rotation.z = lerp(-0.06, 0.08, t);
      leftFangPivot.rotation.y = 0;

      for (const leg of legs) {
        const twitch =
          (1 - t) * Math.sin(elapsed * 22 + leg.phaseOffset) * 0.14;
        leg.hipPivot.rotation.y = leg.baseYaw;
        leg.hipPivot.rotation.z = lerp(0.1, 0.78, t) + twitch;
        leg.kneePivot.rotation.z = lerp(0, -1.35, t);
      }
      return;
    }

    const toPlayerX = playerPosition.x - root.position.x;
    const toPlayerZ = playerPosition.z - root.position.z;
    const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);
    const blockedByDoor = isSeparatedByClosedDoor(playerPosition, doorOpen);

    // 1. Aggro detection
    if (!aggroed) {
      const playerInsideRoom = playerPosition.z > doorwayZ + 0.15;
      const spottedThroughOpenDoor =
        doorOpen && distToPlayer <= config.aggroRangeOpenDoor;
      if (playerInsideRoom || spottedThroughOpenDoor) {
        setAggro(true);
        state = "chase";
        stateTimer = 0;
        repathTimer = 0;
      }
    }

    // 2. AI State Machine
    let currentSpeed = 0;
    let rearAmount = 0;
    let fangFlare = 0;
    let lungeOffsetZ = 0;
    let hurtRoll = 0;

    if (state === "hurt") {
      hurtTimer = Math.max(0, hurtTimer - dt);
      const hurtPulse = Math.sin((hurtTimer / 0.24) * Math.PI);
      rearAmount = hurtPulse * 0.55;
      fangFlare = hurtPulse * 0.75;
      lungeOffsetZ = -0.18 * hurtPulse;
      hurtRoll = Math.sin(elapsed * 45) * 0.18 * hurtPulse;

      if (hurtTimer <= 0) {
        state = "chase";
        stateTimer = 0;
        repathTimer = 0;
      }
    } else if (state === "idle") {
      rotateToward(0, doorwayZ, dt, 0.35);
    } else if (state === "chase") {
      const waypoint = computeNextWaypoint(
        playerPosition,
        doorOpen,
        blockedByDoor,
        navMesh,
      );

      rotateToward(waypoint.x, waypoint.z, dt, 1.0);

      const navDx = waypoint.x - root.position.x;
      const navDz = waypoint.z - root.position.z;
      const navDist = Math.hypot(navDx, navDz);

      if (
        !blockedByDoor &&
        distToPlayer <= config.attackTriggerRange &&
        attackCooldown <= 0
      ) {
        state = "windup";
        stateTimer = 0;
        hitAppliedThisStrike = false;
        if (distToPlayer > 0.01) {
          strikeDir.set(toPlayerX / distToPlayer, 0, toPlayerZ / distToPlayer);
        } else {
          strikeDir.set(
            Math.sin(root.rotation.y),
            0,
            Math.cos(root.rotation.y),
          );
        }
      } else {
        const stopDist = blockedByDoor ? 0.25 : config.minSeparation;
        const distToFinalGoal = blockedByDoor ? navDist : distToPlayer;
        if (distToFinalGoal > stopDist && navDist > 0.05) {
          const step = Math.min(config.chaseSpeed * dt, navDist);
          root.position.x += (navDx / navDist) * step;
          root.position.z += (navDz / navDist) * step;
          clampSpiderPosition(root.position, doorOpen);
          currentSpeed = config.chaseSpeed;
        } else if (blockedByDoor) {
          rotateToward(playerPosition.x, playerPosition.z, dt, 0.8);
          fangFlare = 0.28 + Math.sin(elapsed * 5.0) * 0.1;
        }
      }
    } else if (state === "windup") {
      stateTimer += dt;
      const t = smoothstep(stateTimer / config.windupDuration);
      rotateToward(playerPosition.x, playerPosition.z, dt, 1.25);

      if (distToPlayer > 0.01) {
        strikeDir.set(toPlayerX / distToPlayer, 0, toPlayerZ / distToPlayer);
      }

      rearAmount = t;
      fangFlare = t;
      lungeOffsetZ = -0.14 * t;

      if (stateTimer >= config.windupDuration) {
        state = "strike";
        stateTimer = 0;
      }
    } else if (state === "strike") {
      stateTimer += dt;
      const p = clamp(stateTimer / config.strikeDuration, 0, 1);
      const lungeCurve = Math.sin(p * Math.PI);

      const lungeMove = (0.48 / config.strikeDuration) * dt * (1 - p);
      if (!blockedByDoor && distToPlayer > 1.15) {
        root.position.x += strikeDir.x * lungeMove;
        root.position.z += strikeDir.z * lungeMove;
        clampSpiderPosition(root.position, doorOpen);
      }

      rearAmount = lerp(1.0, -0.15, smoothstep(p));
      fangFlare = p < 0.45 ? 1.0 : lerp(1.0, -0.2, (p - 0.45) / 0.55);
      lungeOffsetZ = 0.48 * lungeCurve;

      if (!hitAppliedThisStrike && p >= 0.42) {
        hitAppliedThisStrike = true;
        if (!blockedByDoor && distToPlayer <= config.attackHitRange) {
          const kbDir =
            distToPlayer > 0.01
              ? new Vector3(
                  toPlayerX / distToPlayer,
                  0,
                  toPlayerZ / distToPlayer,
                )
              : strikeDir.clone();
          callbacks?.onPlayerHit?.(kbDir, config.attackDamage);
        }
      }

      if (stateTimer >= config.strikeDuration) {
        state = "recover";
        stateTimer = 0;
        attackCooldown = config.attackCooldown;
      }
    } else if (state === "recover") {
      stateTimer += dt;
      const t = smoothstep(stateTimer / config.recoverDuration);
      rotateToward(playerPosition.x, playerPosition.z, dt, 0.55);

      rearAmount = lerp(-0.15, 0, t);
      fangFlare = lerp(-0.15, 0, t);
      lungeOffsetZ = 0;

      if (stateTimer >= config.recoverDuration) {
        state = "chase";
        stateTimer = 0;
        repathTimer = 0;
      }
    }

    // 3. Procedural Articulated Animation (Body, Fangs, and 8 Legs)
    const targetMoveBlend = currentSpeed > 0.1 ? 1 : 0;
    moveBlend = lerp(moveBlend, targetMoveBlend, dt * 10);
    if (moveBlend > 0.01) {
      gaitPhase += dt * (9.5 + currentSpeed * 2.2) * moveBlend;
    }

    const idleBreath = Math.sin(elapsed * 2.8) * 0.022;
    const walkBob = Math.abs(Math.sin(gaitPhase)) * 0.045 * moveBlend;
    const walkRoll = Math.sin(gaitPhase) * 0.045 * moveBlend;

    bodyPivot.position.y = BODY_REST_Y + idleBreath + walkBob + rearAmount * 0.24;
    bodyPivot.position.z = lungeOffsetZ;
    bodyPivot.rotation.x = -rearAmount * 0.52 + idleBreath * 0.4;
    bodyPivot.rotation.z = walkRoll + hurtRoll;

    const idleFangTwitch =
      (aggroed ? 0.08 : 0.025) * Math.sin(elapsed * (aggroed ? 7.5 : 3.2));
    const effectiveFlare = fangFlare + idleFangTwitch;

    const fangPitch = -0.1 - effectiveFlare * 0.72;
    const fangSpreadRoll = 0.06 + effectiveFlare * 0.44;
    const fangSpreadYaw = effectiveFlare * 0.28;

    rightFangPivot.rotation.x = fangPitch;
    rightFangPivot.rotation.z = fangSpreadRoll;
    rightFangPivot.rotation.y = fangSpreadYaw;

    leftFangPivot.rotation.x = fangPitch;
    leftFangPivot.rotation.z = -fangSpreadRoll;
    leftFangPivot.rotation.y = -fangSpreadYaw;

    for (const leg of legs) {
      const cycle = gaitPhase + leg.phaseOffset;
      const swing = Math.sin(cycle) * 0.26 * moveBlend;
      const lift = Math.max(0, Math.cos(cycle)) * 0.34 * moveBlend;

      const idleTwitch =
        leg.index === 0
          ? Math.sin(elapsed * 2.4 + leg.side * 1.1) * 0.04 * (1 - moveBlend)
          : 0;

      let threatLift = 0;
      let threatKneeExtend = 0;
      let threatForwardSweep = 0;

      if (rearAmount > 0.01) {
        if (leg.index === 0) {
          const wave = Math.sin(elapsed * 16 + leg.side) * 0.08 * rearAmount;
          threatLift = rearAmount * 0.85 + wave;
          threatKneeExtend = rearAmount * 0.45;
          threatForwardSweep = rearAmount * 0.32;
        } else if (leg.index === 1) {
          threatLift = rearAmount * 0.38;
          threatKneeExtend = rearAmount * 0.22;
          threatForwardSweep = rearAmount * 0.14;
        } else {
          threatLift = -rearAmount * 0.18;
        }
      }

      const yawDelta =
        leg.side > 0
          ? swing - threatForwardSweep
          : -swing + threatForwardSweep;

      leg.hipPivot.rotation.y = leg.baseYaw + yawDelta;
      leg.hipPivot.rotation.z = lift + threatLift + idleTwitch;
      leg.kneePivot.rotation.z = -lift * 0.45 + threatKneeExtend;
    }
  };

  const takeDamage = (
    amount: number,
    knockbackDir: Vector3,
    knockbackForce: number,
  ): SpiderDamageResult => {
    if (disposed || state === "dead" || amount <= 0) {
      return { dealt: 0, hp, dead: state === "dead" };
    }

    hp = Math.max(0, hp - amount);
    hitFlashTimer = 0.22;
    applyHitFlash(1.0);

    const kbLen = Math.hypot(knockbackDir.x, knockbackDir.z);
    if (kbLen > 0.001 && knockbackForce > 0) {
      knockbackVel.set(
        (knockbackDir.x / kbLen) * knockbackForce,
        0,
        (knockbackDir.z / kbLen) * knockbackForce,
      );
    }

    if (hp <= 0) {
      state = "dead";
      stateTimer = 0;
      deathProgress = 0;
      hurtTimer = 0;
      hitAppliedThisStrike = false;
      currentPath = [];
      setAggro(false);
      callbacks?.onPathNodesChange?.(0);
      return { dealt: amount, hp: 0, dead: true };
    }

    setAggro(true);
    state = "hurt";
    hurtTimer = 0.24;
    stateTimer = 0;
    hitAppliedThisStrike = false;
    repathTimer = 0;
    return { dealt: amount, hp, dead: false };
  };

  const reset = () => {
    root.position.copyFrom(spawn);
    root.rotation.y = Math.PI;
    bodyPivot.position.set(0, BODY_REST_Y, 0);
    bodyPivot.rotation.set(0, 0, 0);
    hp = config.maxHp;
    state = "idle";
    stateTimer = 0;
    attackCooldown = 0;
    hitAppliedThisStrike = false;
    hurtTimer = 0;
    hitFlashTimer = 0;
    deathProgress = 0;
    knockbackVel.setAll(0);
    applyHitFlash(0);
    repathTimer = 0;
    currentPath = [];
    setAggro(false);
    callbacks?.onPathNodesChange?.(0);
  };

  const dispose = () => {
    disposed = true;
    root.dispose();
  };

  return {
    update,
    takeDamage,
    reset,
    dispose,
    getState: () => state,
    getPosition: () => root.position.clone(),
    getHp: () => hp,
    isDead: () => state === "dead",
  };
}
