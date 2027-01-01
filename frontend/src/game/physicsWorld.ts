import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import "@babylonjs/core/Physics/v2/physicsEngineComponent";

import HavokPhysics from "@babylonjs/havok";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import {
  CharacterSupportedState,
  PhysicsCharacterController,
} from "@babylonjs/core/Physics/v2/characterController";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import type { Scene } from "@babylonjs/core/scene";

import { PLAYER_CONFIG } from "@/game/schemas";

const DOWN = new Vector3(0, -1, 0);
const GRAVITY = new Vector3(0, -PLAYER_CONFIG.gravity, 0);
const COLLISION_MASK_ALL = 0xffffffff;

let cachedHavokPromise: Promise<unknown> | null = null;

function getHavokInstance(): Promise<unknown> {
  if (!cachedHavokPromise) {
    cachedHavokPromise = HavokPhysics();
  }
  return cachedHavokPromise;
}

function approachHorizontal(
  current: Vector3,
  targetX: number,
  targetZ: number,
  maxDelta: number,
): void {
  const dx = targetX - current.x;
  const dz = targetZ - current.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= maxDelta || dist === 0) {
    current.x = targetX;
    current.z = targetZ;
  } else {
    const ratio = maxDelta / dist;
    current.x += dx * ratio;
    current.z += dz * ratio;
  }
}

export interface DungeonPhysicsWorld {
  isReady: () => boolean;
  setDoorBlocking: (blocking: boolean) => void;
  stepPlayer: (
    dt: number,
    wishX: number,
    wishZ: number,
    knockback: Vector3,
  ) => Vector3 | null;
  resetPlayerPosition: (worldSpawn: Vector3) => void;
  dispose: () => void;
}

/**
 * Sets up Havok WASM physics on the Babylon.js scene:
 * - Static box colliders for the dungeon floor, walls, and toggleable door barrier
 * - Havok PhysicsCharacterController capsule for smooth wall sliding & knockback
 */
export function createDungeonPhysicsWorld(
  scene: Scene,
  staticMeshes: AbstractMesh[],
  doorColliderMesh: AbstractMesh,
  initialPlayerPos: Vector3,
  onReady?: () => void,
): DungeonPhysicsWorld {
  let disposed = false;
  let ready = false;
  let doorBlockingDesired = true;
  let doorAggregate: PhysicsAggregate | null = null;
  let characterController: PhysicsCharacterController | null = null;
  const staticAggregates: PhysicsAggregate[] = [];
  const velocity = new Vector3(0, 0, 0);
  const eyePos = new Vector3();

  const applyDoorCollisionMask = (blocking: boolean) => {
    if (!doorAggregate) {
      return;
    }
    const mask = blocking ? COLLISION_MASK_ALL : 0;
    doorAggregate.shape.filterCollideMask = mask;
    doorAggregate.shape.filterMembershipMask = mask;
  };

  void getHavokInstance()
    .then((havokInstance) => {
      if (disposed || scene.isDisposed) {
        return;
      }

      const havokPlugin = new HavokPlugin(true, havokInstance);
      scene.enablePhysics(GRAVITY.clone(), havokPlugin);

      for (const mesh of staticMeshes) {
        const agg = new PhysicsAggregate(
          mesh,
          PhysicsShapeType.BOX,
          { mass: 0, friction: 0.25, restitution: 0 },
          scene,
        );
        staticAggregates.push(agg);
      }

      doorAggregate = new PhysicsAggregate(
        doorColliderMesh,
        PhysicsShapeType.BOX,
        { mass: 0, friction: 0.25, restitution: 0 },
        scene,
      );
      applyDoorCollisionMask(doorBlockingDesired);

      const capsuleCenter = new Vector3(
        initialPlayerPos.x,
        PLAYER_CONFIG.capsuleHeight / 2,
        initialPlayerPos.z,
      );

      characterController = new PhysicsCharacterController(
        capsuleCenter,
        {
          capsuleHeight: PLAYER_CONFIG.capsuleHeight,
          capsuleRadius: PLAYER_CONFIG.capsuleRadius,
        },
        scene,
      );

      ready = true;
      onReady?.();
    })
    .catch((err) => {
      console.error("Failed to initialize Havok physics:", err);
    });

  const stepPlayer = (
    dt: number,
    wishX: number,
    wishZ: number,
    knockback: Vector3,
  ): Vector3 | null => {
    if (!ready || !characterController || disposed) {
      return null;
    }

    const safeDt = Math.max(dt, 1 / 240);
    const support = characterController.checkSupport(safeDt, DOWN);
    const currentVel = characterController.getVelocity();
    velocity.copyFrom(currentVel);

    const targetX = wishX + knockback.x;
    const targetZ = wishZ + knockback.z;

    // When knockback is active, apply it immediately so impacts feel crisp;
    // otherwise accelerate smoothly toward wish speed.
    if (knockback.lengthSquared() > 0.25) {
      velocity.x = targetX;
      velocity.z = targetZ;
    } else {
      approachHorizontal(
        velocity,
        targetX,
        targetZ,
        PLAYER_CONFIG.groundAcceleration * safeDt,
      );
    }

    if (support.supportedState === CharacterSupportedState.SUPPORTED) {
      velocity.y = 0;
    } else {
      velocity.y -= PLAYER_CONFIG.gravity * safeDt;
    }

    characterController.setVelocity(velocity);
    characterController.integrate(safeDt, support, GRAVITY);

    const centerPos = characterController.getPosition();
    // Guard against ever sinking below floor
    if (centerPos.y < PLAYER_CONFIG.capsuleHeight / 2 - 0.1) {
      characterController.setPosition(
        new Vector3(centerPos.x, PLAYER_CONFIG.capsuleHeight / 2, centerPos.z),
      );
    }

    const finalCenter = characterController.getPosition();
    eyePos.set(
      finalCenter.x,
      finalCenter.y - PLAYER_CONFIG.capsuleHeight / 2 + PLAYER_CONFIG.eyeHeight,
      finalCenter.z,
    );
    return eyePos;
  };

  const resetPlayerPosition = (worldSpawn: Vector3) => {
    if (!characterController || disposed) {
      return;
    }
    characterController.setPosition(
      new Vector3(worldSpawn.x, PLAYER_CONFIG.capsuleHeight / 2, worldSpawn.z),
    );
    characterController.setVelocity(Vector3.Zero());
  };

  const dispose = () => {
    disposed = true;
    ready = false;
    characterController?.dispose();
    characterController = null;
    doorAggregate?.dispose();
    doorAggregate = null;
    for (const agg of staticAggregates) {
      agg.dispose();
    }
    staticAggregates.length = 0;
  };

  return {
    isReady: () => ready,
    setDoorBlocking: (blocking: boolean) => {
      doorBlockingDesired = blocking;
      applyDoorCollisionMask(blocking);
    },
    stepPlayer,
    resetPlayerPosition,
    dispose,
  };
}
