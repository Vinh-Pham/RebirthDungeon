import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import {
  init as initRecast,
  NavMeshQuery,
  type BoxObstacle,
  type NavMesh,
  type TileCache,
} from "recast-navigation";
import { generateTileCache } from "recast-navigation/generators";

import { DUNGEON_CONFIG } from "@/game/schemas";

let recastInitPromise: Promise<void> | null = null;

function ensureRecastInitialized(): Promise<void> {
  if (!recastInitPromise) {
    recastInitPromise = initRecast();
  }
  return recastInitPromise;
}

/**
 * Extracts world-space positions and CCW (OpenGL) reversed triangle indices
 * from Babylon.js meshes so Recast treats upward floor faces as walkable.
 */
function extractBabylonGeometryForRecast(meshes: AbstractMesh[]): {
  positions: Float32Array;
  indices: Uint32Array;
} {
  const posList: number[] = [];
  const idxList: number[] = [];
  const tmp = new Vector3();
  let vertexOffset = 0;

  for (const mesh of meshes) {
    mesh.computeWorldMatrix(true);
    const worldMatrix = mesh.getWorldMatrix();
    const rawPos = mesh.getVerticesData(VertexBuffer.PositionKind);
    const rawIdx = mesh.getIndices();
    if (!rawPos || !rawIdx) {
      continue;
    }

    const vertCount = rawPos.length / 3;
    for (let i = 0; i < vertCount; i++) {
      Vector3.TransformCoordinatesFromFloatsToRef(
        rawPos[i * 3],
        rawPos[i * 3 + 1],
        rawPos[i * 3 + 2],
        worldMatrix,
        tmp,
      );
      posList.push(tmp.x, tmp.y, tmp.z);
    }

    // Reverse each triangle's winding (i0, i2, i1) from Babylon LH to Recast RH CCW
    for (let i = 0; i < rawIdx.length; i += 3) {
      idxList.push(
        rawIdx[i] + vertexOffset,
        rawIdx[i + 2] + vertexOffset,
        rawIdx[i + 1] + vertexOffset,
      );
    }

    vertexOffset += vertCount;
  }

  return {
    positions: new Float32Array(posList),
    indices: new Uint32Array(idxList),
  };
}

export interface DungeonNavMesh {
  isReady: () => boolean;
  setDoorBlocked: (blocked: boolean) => void;
  computePath: (from: Vector3, to: Vector3) => Vector3[];
  dispose: () => void;
}

/**
 * Builds a Recast TileCache NavMesh from the dungeon floor and static walls,
 * with a dynamic BoxObstacle toggled when the dungeon door opens/closes.
 */
export function createDungeonNavMesh(
  walkableAndObstacleMeshes: AbstractMesh[],
  onReady?: () => void,
): DungeonNavMesh {
  let disposed = false;
  let ready = false;
  let navMesh: NavMesh | null = null;
  let tileCache: TileCache | null = null;
  let navQuery: NavMeshQuery | null = null;
  let doorObstacle: BoxObstacle | null = null;
  let doorBlockedDesired = true;

  const pumpTileCache = () => {
    if (!tileCache || !navMesh) {
      return;
    }
    for (let i = 0; i < 8; i++) {
      const { upToDate } = tileCache.update(navMesh);
      if (upToDate) {
        break;
      }
    }
  };

  const syncDoorObstacle = (blocked: boolean) => {
    if (!tileCache || !navMesh) {
      return;
    }

    if (blocked && !doorObstacle) {
      const res = tileCache.addBoxObstacle(
        { x: 0, y: 1.2, z: DUNGEON_CONFIG.doorwayZ },
        { x: 0.95, y: 1.3, z: 0.36 },
        0,
      );
      if (res.success) {
        doorObstacle = res.obstacle;
        pumpTileCache();
      }
    } else if (!blocked && doorObstacle) {
      tileCache.removeObstacle(doorObstacle);
      doorObstacle = null;
      pumpTileCache();
    }
  };

  void ensureRecastInitialized()
    .then(() => {
      if (disposed) {
        return;
      }

      const { positions, indices } = extractBabylonGeometryForRecast(
        walkableAndObstacleMeshes,
      );

      // Cell size 0.1m, agent radius 0.4m (4 cells) so the spider threads cleanly
      // through the 1.6m doorway while avoiding walls & corners.
      const result = generateTileCache(positions, indices, {
        cs: 0.1,
        ch: 0.1,
        tileSize: 32,
        walkableSlopeAngle: 45,
        walkableHeight: 16,
        walkableClimb: 4,
        walkableRadius: 4,
        maxSimplificationError: 1.1,
        maxVertsPerPoly: 6,
        detailSampleDist: 6,
        detailSampleMaxError: 1,
        expectedLayersPerTile: 4,
        maxObstacles: 32,
      });

      if (!result.success) {
        console.error("Recast TileCache generation failed:", result.error);
        return;
      }

      navMesh = result.navMesh;
      tileCache = result.tileCache;
      navQuery = new NavMeshQuery(navMesh, { maxNodes: 2048 });
      ready = true;

      syncDoorObstacle(doorBlockedDesired);
      onReady?.();
    })
    .catch((err) => {
      console.error("Failed to initialize recast-navigation:", err);
    });

  const computePath = (from: Vector3, to: Vector3): Vector3[] => {
    if (!ready || !navQuery || disposed) {
      return [];
    }

    const result = navQuery.computePath(
      { x: from.x, y: 0, z: from.z },
      { x: to.x, y: 0, z: to.z },
      {
        halfExtents: { x: 2.0, y: 2.0, z: 2.0 },
        maxPathPolys: 128,
        maxStraightPathPoints: 64,
      },
    );

    if (!result.success || result.path.length === 0) {
      return [];
    }

    return result.path.map((pt) => new Vector3(pt.x, pt.y, pt.z));
  };

  const dispose = () => {
    disposed = true;
    ready = false;
    doorObstacle = null;
    navQuery?.destroy();
    navQuery = null;
    tileCache?.destroy();
    tileCache = null;
    navMesh?.destroy();
    navMesh = null;
  };

  return {
    isReady: () => ready,
    setDoorBlocked: (blocked: boolean) => {
      doorBlockedDesired = blocked;
      syncDoorObstacle(blocked);
    },
    computePath,
    dispose,
  };
}
