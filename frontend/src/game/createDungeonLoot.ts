import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";
import { uniformInt } from "pure-rand/distribution/uniformInt";
import { xoroshiro128plus } from "pure-rand/generator/xoroshiro128plus";

import type { DungeonEcsWorld, DungeonEntity } from "@/game/ecs/world";
import { DUNGEON_CONFIG, ITEM_CATALOG, LOOT_CONFIG } from "@/game/schemas";

export interface WorldLootPickup {
  id: string;
  itemId: string;
  itemName: string;
  quantity: number;
  position: Vector3;
}

interface ActivePickupRecord {
  id: string;
  itemId: string;
  quantity: number;
  root: TransformNode;
  baseY: number;
  spawnTime: number;
  focused: boolean;
  entity: DungeonEntity;
  materials: Array<{
    mat: { emissiveColor?: Color3 };
    baseEmissive: Color3;
  }>;
  disposeVisuals: () => void;
}

export interface DungeonLootManager {
  spawnSpiderCobwebDrop: (
    spiderPosition: Vector3,
    playerPosition: Vector3,
    elapsed: number,
  ) => WorldLootPickup;
  update: (
    camera: UniversalCamera,
    elapsed: number,
    doorOpen: boolean,
  ) => WorldLootPickup | null;
  collectFocused: () => WorldLootPickup | null;
  clear: () => void;
  dispose: () => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function clampDropPosition(pos: Vector3): Vector3 {
  const doorwayZ = DUNGEON_CONFIG.doorwayZ;
  const clampedZ = clamp(pos.z, -3.1, 18.9);
  const clampedX =
    clampedZ > doorwayZ + 0.65
      ? clamp(pos.x, -5.0, 5.0)
      : clampedZ >= doorwayZ - 0.65
        ? clamp(pos.x, -0.5, 0.5)
        : clamp(pos.x, -1.25, 1.25);
  return new Vector3(clampedX, 0.015, clampedZ);
}

/**
 * Manages 3D Sculta loot pickups dropped by dungeon enemies (such as the
 * Giant Black Spider's Cobweb drop), focus highlighting, and ECS entity sync.
 */
export function createDungeonLootManager(
  scene: Scene,
  ecsWorld: DungeonEcsWorld,
  onEntityCountChange?: (count: number) => void,
): DungeonLootManager {
  let disposed = false;
  let cobwebContainer: AssetContainer | null = null;
  let nextDropSeq = 1;
  let focusedPickup: ActivePickupRecord | null = null;
  const activePickups: ActivePickupRecord[] = [];
  const focusGlowColor = new Color3(0.45, 0.62, 0.82);

  // Seeded pure-rand PRNG for loot quantity rolls (1..5 cobwebs)
  const rng = xoroshiro128plus(
    (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) | 0,
  );

  const rollInt = (min: number, max: number): number => {
    return uniformInt(rng, min, max);
  };

  const attachCobwebMesh = (record: ActivePickupRecord) => {
    if (!cobwebContainer || disposed || scene.isDisposed) {
      return;
    }

    const inst = cobwebContainer.instantiateModelsToScene(
      (name) => `${record.id}_${name}`,
      false,
    );
    const clonedMats: Array<{
      mat: { emissiveColor?: Color3 };
      baseEmissive: Color3;
    }> = [];
    const seenMat = new Map<unknown, unknown>();

    for (const node of inst.rootNodes) {
      node.parent = record.root;
      const childMeshes = node.getChildMeshes(false);
      for (const mesh of childMeshes) {
        if (!mesh.material) {
          continue;
        }
        let uniqueMat = seenMat.get(mesh.material);
        if (!uniqueMat) {
          const cloned = mesh.material.clone(
            `${record.id}_${mesh.material.name}`,
          );
          if (cloned) {
            if ("maxSimultaneousLights" in cloned) {
              (
                cloned as unknown as { maxSimultaneousLights: number }
              ).maxSimultaneousLights = 8;
            }
            const em = cloned as unknown as { emissiveColor?: Color3 };
            if (em.emissiveColor) {
              clonedMats.push({
                mat: em,
                baseEmissive: em.emissiveColor.clone(),
              });
            }
            uniqueMat = cloned;
            seenMat.set(mesh.material, cloned);
          }
        }
        if (uniqueMat) {
          mesh.material = uniqueMat as typeof mesh.material;
        }
      }
    }

    record.materials = clonedMats;
    record.disposeVisuals = () => {
      for (const mat of seenMat.values()) {
        (mat as { dispose?: () => void }).dispose?.();
      }
      inst.dispose();
    };
  };

  // Preload the Sculta cobweb pickup model asynchronously
  void (async () => {
    try {
      const container = await LoadAssetContainerAsync(
        "/models/dungeon_cobweb.glb",
        scene,
      );
      if (disposed || scene.isDisposed) {
        container.dispose();
        return;
      }
      for (const mat of container.materials) {
        if ("maxSimultaneousLights" in mat) {
          (mat as { maxSimultaneousLights: number }).maxSimultaneousLights = 8;
        }
      }
      cobwebContainer = container;

      // Hydrate any pickups that were spawned before the model finished loading
      for (const pickup of activePickups) {
        if (pickup.materials.length === 0) {
          attachCobwebMesh(pickup);
        }
      }
    } catch (err) {
      console.error("Failed to load Sculta cobweb pickup model:", err);
    }
  })();

  const toPublicPickup = (rec: ActivePickupRecord): WorldLootPickup => ({
    id: rec.id,
    itemId: rec.itemId,
    itemName: ITEM_CATALOG[rec.itemId]?.name ?? rec.itemId,
    quantity: rec.quantity,
    position: rec.root.position.clone(),
  });

  const spawnSpiderCobwebDrop = (
    spiderPosition: Vector3,
    playerPosition: Vector3,
    elapsed: number,
  ): WorldLootPickup => {
    const quantity = rollInt(
      LOOT_CONFIG.spiderCobwebMin,
      LOOT_CONFIG.spiderCobwebMax,
    );

    // Offset slightly toward the player/open floor so the cobweb sits clearly visible beside the corpse
    const toPlayerX = playerPosition.x - spiderPosition.x;
    const toPlayerZ = playerPosition.z - spiderPosition.z;
    const dist = Math.hypot(toPlayerX, toPlayerZ);
    const offsetDist = dist > 0.2 ? Math.min(0.68, dist * 0.35) : 0.45;
    const dirX = dist > 0.01 ? toPlayerX / dist : 0;
    const dirZ = dist > 0.01 ? toPlayerZ / dist : -1;

    const dropPos = clampDropPosition(
      new Vector3(
        spiderPosition.x + dirX * offsetDist,
        0.015,
        spiderPosition.z + dirZ * offsetDist,
      ),
    );

    const id = `loot_cobweb_${nextDropSeq++}`;
    const root = new TransformNode(id, scene);
    root.position.copyFrom(dropPos);
    root.scaling.setAll(1.15);

    const entity: DungeonEntity = ecsWorld.add({
      id,
      kind: "pickup",
      transform: {
        x: dropPos.x,
        y: dropPos.y,
        z: dropPos.z,
        yaw: 0,
        pitch: 0,
      },
      loot: {
        itemId: "cobweb",
        quantity,
        focused: false,
      },
    });
    onEntityCountChange?.(ecsWorld.entities.length);

    const record: ActivePickupRecord = {
      id,
      itemId: "cobweb",
      quantity,
      root,
      baseY: dropPos.y,
      spawnTime: elapsed,
      focused: false,
      entity,
      materials: [],
      disposeVisuals: () => {},
    };

    activePickups.push(record);
    if (cobwebContainer) {
      attachCobwebMesh(record);
    }

    return toPublicPickup(record);
  };

  const update = (
    camera: UniversalCamera,
    elapsed: number,
    doorOpen: boolean,
  ): WorldLootPickup | null => {
    if (disposed || activePickups.length === 0) {
      focusedPickup = null;
      return null;
    }

    const camPos = camera.position;
    const camForward = camera.getDirection(Vector3.Forward()).normalize();
    const forwardXZLen = Math.hypot(camForward.x, camForward.z);
    const fwdX = forwardXZLen > 0.001 ? camForward.x / forwardXZLen : 0;
    const fwdZ = forwardXZLen > 0.001 ? camForward.z / forwardXZLen : 1;
    const doorwayZ = DUNGEON_CONFIG.doorwayZ;

    let best: ActivePickupRecord | null = null;
    let bestScore = -Infinity;

    for (const pickup of activePickups) {
      const age = Math.max(0, elapsed - pickup.spawnTime);
      // Smooth spring-in scale pop when dropped, plus gentle idle silk shimmer
      const spawnPop = Math.min(1, age / 0.28);
      const easePop = 1 - Math.pow(1 - spawnPop, 3);
      const baseScale = 1.15 * easePop;
      const targetScale = pickup.focused ? baseScale * 1.09 : baseScale;
      pickup.root.scaling.setAll(targetScale);
      pickup.root.position.y =
        pickup.baseY + Math.sin(elapsed * 2.4 + age) * 0.012 + 0.012;
      pickup.root.rotation.y = age * 0.45;

      // Prevent focusing a cobweb through a closed solid dungeon door
      if (!doorOpen) {
        const playerInRoom = camPos.z >= doorwayZ;
        const lootInRoom = pickup.root.position.z >= doorwayZ;
        if (playerInRoom !== lootInRoom) {
          continue;
        }
      }

      const dx = pickup.root.position.x - camPos.x;
      const dy = pickup.root.position.y + 0.14 - camPos.y;
      const dz = pickup.root.position.z - camPos.z;
      const horizDist = Math.hypot(dx, dz);

      if (horizDist > LOOT_CONFIG.pickupRange) {
        continue;
      }

      const dist3D = Math.hypot(dx, dy, dz);
      const dot3D =
        dist3D > 0.001
          ? (dx * camForward.x + dy * camForward.y + dz * camForward.z) / dist3D
          : 1;
      const dotXZ =
        horizDist > 0.001 ? (dx * fwdX + dz * fwdZ) / horizDist : 1;

      const isAimed3D = dot3D >= LOOT_CONFIG.pickupFocusDot;
      const isCloseAhead = horizDist <= 2.45 && dotXZ >= 0.84;

      if (isAimed3D || isCloseAhead) {
        const score = dot3D * 2.0 - horizDist * 0.15;
        if (score > bestScore) {
          bestScore = score;
          best = pickup;
        }
      }
    }

    focusedPickup = best;

    // Update focus glow emissive + ECS state for each pickup
    for (const pickup of activePickups) {
      const isFocused = pickup === best;
      pickup.focused = isFocused;
      if (pickup.entity.loot) {
        pickup.entity.loot.focused = isFocused;
      }
      if (pickup.entity.transform) {
        pickup.entity.transform.y = pickup.root.position.y;
        pickup.entity.transform.yaw = pickup.root.rotation.y;
      }
      const pulse = isFocused ? 0.65 + Math.sin(elapsed * 5.2) * 0.2 : 0;
      for (const entry of pickup.materials) {
        if (entry.mat.emissiveColor) {
          Color3.LerpToRef(
            entry.baseEmissive,
            focusGlowColor,
            pulse,
            entry.mat.emissiveColor,
          );
        }
      }
    }

    return best ? toPublicPickup(best) : null;
  };

  const removeRecord = (record: ActivePickupRecord) => {
    const idx = activePickups.indexOf(record);
    if (idx !== -1) {
      activePickups.splice(idx, 1);
    }
    if (focusedPickup === record) {
      focusedPickup = null;
    }
    ecsWorld.remove(record.entity);
    onEntityCountChange?.(ecsWorld.entities.length);
    record.disposeVisuals();
    record.root.dispose();
  };

  const collectFocused = (): WorldLootPickup | null => {
    if (!focusedPickup) {
      return null;
    }
    const target = focusedPickup;
    const summary = toPublicPickup(target);
    removeRecord(target);
    return summary;
  };

  const clear = () => {
    while (activePickups.length > 0) {
      removeRecord(activePickups[activePickups.length - 1]);
    }
    focusedPickup = null;
  };

  const dispose = () => {
    disposed = true;
    clear();
    cobwebContainer?.dispose();
    cobwebContainer = null;
  };

  return {
    spawnSpiderCobwebDrop,
    update,
    collectFocused,
    clear,
    dispose,
  };
}
