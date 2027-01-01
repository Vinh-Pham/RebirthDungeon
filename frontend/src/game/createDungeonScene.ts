import "@babylonjs/core/Collisions/collisionCoordinator";
import "@babylonjs/loaders/glTF";

import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { RawCubeTexture } from "@babylonjs/core/Materials/Textures/rawCubeTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";

import { CursorService } from "../../bindings/changeme";
import {
  computeDerivedCharacterStats,
  computeIncomingPhysicalDamage,
  rollPlayerMeleeDamage,
} from "@/game/characterStats";
import {
  createDungeonLootManager,
  type WorldLootPickup,
} from "@/game/createDungeonLoot";
import { createDungeonSpider } from "@/game/createDungeonSpider";
import { createDungeonTorches } from "@/game/createDungeonTorches";
import { createFirstPersonSword } from "@/game/createFirstPersonSword";
import { createDungeonNavMesh } from "@/game/dungeonNavMesh";
import {
  isPlayerDefending,
  requestPlayerAttack,
  resetPlayerEcsState,
  setPlayerDefending,
  stepDungeonEcs,
  triggerPlayerBlockImpact,
  triggerPlayerStagger,
} from "@/game/ecs/systems";
import { createDungeonEcsWorld, type DungeonEntity } from "@/game/ecs/world";
import { createInputManager } from "@/game/inputManager";
import { createDungeonPhysicsWorld } from "@/game/physicsWorld";
import {
  DEFEND_CONFIG,
  DUNGEON_CONFIG,
  formatKeyCode,
  GIANT_SPIDER_CONFIG,
  MELEE_CONFIG,
  PLAYER_CONFIG,
  SPIDER_DEFENSE,
  SPIDER_PROTECTION,
  SPIDER_REWARD_XP,
} from "@/game/schemas";
import {
  openBabylonInspector,
  type InspectorHandle,
} from "@/game/toggleInspector";
import { useGameStore } from "@/store/gameStore";

declare global {
  interface Window {
    __rebirthNativeMouseDelta?: (dx: number, dy: number) => void;
    __rebirthNativeLockChanged?: (locked: boolean) => void;
    __rebirthRequestPause?: () => void;
  }
}

let cursorLockEpoch = 0;

export interface DungeonSceneController {
  pause: () => void;
  resume: () => void;
  setInventoryOpen: (open: boolean) => void;
  toggleInventory: () => void;
  setCharacterOpen: (open: boolean) => void;
  toggleCharacter: () => void;
  toggleInspector: () => Promise<void>;
  resetRun: () => void;
}

export interface DungeonSceneCallbacks {
  onControllerReady?: (controller: DungeonSceneController | null) => void;
}

const HIT_SHAKE_DURATION = 0.24; // seconds
const MAX_CAMERA_PITCH = Math.PI * 0.47;
const MAX_POINTER_DELTA = 240;
const PAUSE_DEBOUNCE_MS = 150;

interface WallPlacement {
  x: number;
  z: number;
  rotY: number;
}

function createDungeonEnvironmentTexture(scene: Scene): RawCubeTexture {
  const size = 16;
  const faces: ArrayBufferView[] = [];
  const faceColors: [number, number, number][] = [
    [68, 52, 42],
    [68, 52, 42],
    [36, 40, 52],
    [30, 26, 24],
    [88, 62, 42],
    [54, 46, 48],
  ];

  for (const [r, g, b] of faceColors) {
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i++) {
      data[i * 4] = r;
      data[i * 4 + 1] = g;
      data[i * 4 + 2] = b;
      data[i * 4 + 3] = 255;
    }
    faces.push(data);
  }

  const cubeTex = new RawCubeTexture(
    scene,
    faces,
    size,
    Engine.TEXTUREFORMAT_RGBA,
    Engine.TEXTURETYPE_UNSIGNED_INT,
    false,
    false,
    Texture.BILINEAR_SAMPLINGMODE,
  );
  cubeTex.name = "dungeonEnvCube";
  return cubeTex;
}

function createStoneFloorTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const texture = new DynamicTexture("dungeonFloorTexture", size, scene, true);
  const ctx = texture.getContext();

  ctx.fillStyle = "#12141a";
  ctx.fillRect(0, 0, size, size);

  const rows = 4;
  const rowH = size / rows;
  const palette = ["#2a2e38", "#252932", "#313641", "#22262f", "#2d313b"];

  for (let r = 0; r < rows; r++) {
    const cols = r % 2 === 0 ? 4 : 3;
    const offset = r % 2 === 0 ? 0 : size / 6;
    const colW = size / cols;

    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset;
      const y = r * rowH;
      const pad = 4;
      const shade = palette[Math.abs(r * 7 + c * 3) % palette.length];

      ctx.fillStyle = shade;
      ctx.fillRect(x + pad, y + pad, colW - pad * 2, rowH - pad * 2);

      ctx.strokeStyle = "rgba(180, 190, 210, 0.08)";
      ctx.lineWidth = 2;
      ctx.strokeRect(
        x + pad + 1,
        y + pad + 1,
        colW - pad * 2 - 2,
        rowH - pad * 2 - 2,
      );
    }
  }

  for (let i = 0; i < 600; i++) {
    const gx = (i * 97) % size;
    const gy = (i * 193) % size;
    ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.06)";
    ctx.fillRect(gx, gy, 3, 3);
  }

  texture.update();
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = 7;
  texture.vScale = 12;
  texture.anisotropicFilteringLevel = 8;

  return texture;
}

function createCeilingTexture(scene: Scene): DynamicTexture {
  const size = 256;
  const texture = new DynamicTexture("dungeonCeilingTexture", size, scene, true);
  const ctx = texture.getContext();

  ctx.fillStyle = "#111318";
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = "#191c24";
  const step = size / 2;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillRect(c * step + 4, r * step + 4, step - 8, step - 8);
    }
  }

  texture.update();
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = 6;
  texture.vScale = 10;
  return texture;
}

function addColliderBox(
  scene: Scene,
  name: string,
  width: number,
  height: number,
  depth: number,
  x: number,
  y: number,
  z: number,
) {
  const box = CreateBox(name, { width, height, depth }, scene);
  box.position.set(x, y, z);
  box.isVisible = false;
  box.checkCollisions = true;
  box.isPickable = false;
  return box;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Builds the starting dungeon scene backed by:
 * - Zod v4 validated dungeon, player & enemy schemas
 * - Zustand v5 (+ Immer) store bridging Babylon's 60 FPS loop and React HUD
 * - Havok WASM physics + PhysicsCharacterController for smooth wall sliding & knockback
 * - Recast Navigation TileCache NavMesh with dynamic door obstacle for spider pathfinding
 * - Lazy-loaded Babylon.js 9 Inspector toggled via F1 or the Pause Menu
 */
export function createDungeonScene(
  engine: Engine,
  canvas: HTMLCanvasElement,
  callbacks?: DungeonSceneCallbacks,
): Scene {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.03, 0.035, 0.05, 1.0);
  scene.collisionsEnabled = true;

  const store = useGameStore.getState();
  store.resetCombatStats();
  store.setPaused(false);
  store.setInspectorOpen(false);
  store.setPhysicsReady(false);
  store.setNavMeshReady(false);

  const wallLength = DUNGEON_CONFIG.wallLength;
  const wallHeight = DUNGEON_CONFIG.wallHeight;
  const doorwayZ = DUNGEON_CONFIG.doorwayZ;
  const playerSpawn = new Vector3(
    PLAYER_CONFIG.spawn.x,
    PLAYER_CONFIG.spawn.y,
    PLAYER_CONFIG.spawn.z,
  );

  // Atmospheric crypt fog & local procedural IBL
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.022;
  scene.fogColor = new Color3(0.03, 0.035, 0.05);
  scene.environmentTexture = createDungeonEnvironmentTexture(scene);
  scene.environmentIntensity = 0.65;

  // First-person camera starting in the dungeon hallway, looking toward the dungeon door
  const camera = new UniversalCamera(
    "playerCamera",
    new Vector3(playerSpawn.x, PLAYER_CONFIG.eyeHeight, playerSpawn.z),
    scene,
  );
  camera.setTarget(
    new Vector3(0, PLAYER_CONFIG.eyeHeight - 0.05, doorwayZ),
  );
  camera.minZ = 0.15;
  camera.maxZ = 120;
  camera.speed = 0.24;
  camera.inertia = 0.55;
  camera.angularSensibility = 2000;
  camera.checkCollisions = true;
  camera.ellipsoid = new Vector3(
    PLAYER_CONFIG.capsuleRadius,
    PLAYER_CONFIG.capsuleHeight / 2,
    PLAYER_CONFIG.capsuleRadius,
  );
  camera.ellipsoidOffset = new Vector3(0, 0, 0);
  camera.inputs.clear();

  // Ambient crypt fill + warm flickering torchlights
  const hemiLight = new HemisphericLight(
    "ambientLight",
    new Vector3(0, 1, 0),
    scene,
  );
  hemiLight.intensity = 0.52;
  hemiLight.diffuse = new Color3(0.68, 0.74, 0.88);
  hemiLight.groundColor = new Color3(0.14, 0.13, 0.16);

  const flickers: Array<{ light: PointLight; base: number; phase: number }> = [];

  const startFill = new PointLight(
    "hallwayStartLight",
    new Vector3(0, 2.7, -0.5),
    scene,
  );
  startFill.diffuse = new Color3(1.0, 0.72, 0.42);
  startFill.intensity = 1.1;
  startFill.range = 10;
  flickers.push({ light: startFill, base: 1.1, phase: 0.4 });

  const midHallLight = new PointLight(
    "hallwayMidLight",
    new Vector3(0, 2.7, 3.8),
    scene,
  );
  midHallLight.diffuse = new Color3(1.0, 0.68, 0.36);
  midHallLight.intensity = 1.15;
  midHallLight.range = 10;
  flickers.push({ light: midHallLight, base: 1.15, phase: 2.1 });

  const roomLightCenter = new PointLight(
    "roomCenterLight",
    new Vector3(0, 2.9, 13.8),
    scene,
  );
  roomLightCenter.diffuse = new Color3(1.0, 0.68, 0.34);
  roomLightCenter.intensity = 1.9;
  roomLightCenter.range = 18;
  flickers.push({ light: roomLightCenter, base: 1.9, phase: 0.9 });

  // Sculta wooden stick wall torches with animated sculpted fire & rising ember sparks
  const dungeonTorches = createDungeonTorches(scene, [
    {
      name: "doorLeft",
      position: new Vector3(-1.32, 1.88, doorwayZ - 0.23),
      rotY: Math.PI,
      lightIntensity: 1.45,
      lightRange: 10,
      phase: 1.2,
    },
    {
      name: "doorRight",
      position: new Vector3(1.32, 1.88, doorwayZ - 0.23),
      rotY: Math.PI,
      lightIntensity: 1.45,
      lightRange: 10,
      phase: 3.7,
    },
    {
      name: "roomLeft",
      position: new Vector3(-5.77, 1.95, 14.0),
      rotY: Math.PI / 2,
      lightIntensity: 1.35,
      lightRange: 12,
      phase: 4.5,
    },
    {
      name: "roomRight",
      position: new Vector3(5.77, 1.95, 14.0),
      rotY: -Math.PI / 2,
      lightIntensity: 1.35,
      lightRange: 12,
      phase: 5.8,
    },
  ]);

  // Stone flagstone floor covering hallway + dungeon room
  const floor = CreateGround(
    "dungeonFloor",
    { width: 14, height: 26, subdivisions: 2 },
    scene,
  );
  floor.position.set(0, 0, 8);
  const floorMat = new StandardMaterial("dungeonFloorMat", scene);
  floorMat.diffuseTexture = createStoneFloorTexture(scene);
  floorMat.specularColor = new Color3(0.08, 0.08, 0.1);
  floorMat.roughness = 0.9;
  floorMat.maxSimultaneousLights = 8;
  floor.material = floorMat;

  // Invisible solid floor box for Havok static support (ground planes have zero thickness)
  const floorCollider = addColliderBox(
    scene,
    "col_dungeon_floor",
    14,
    0.4,
    26,
    0,
    -0.2,
    8,
  );

  // Enclosed dark stone ceiling
  const ceilingMat = new StandardMaterial("dungeonCeilingMat", scene);
  ceilingMat.diffuseTexture = createCeilingTexture(scene);
  ceilingMat.specularColor = new Color3(0.03, 0.03, 0.04);
  ceilingMat.maxSimultaneousLights = 8;

  const hallwayCeiling = CreateBox(
    "hallwayCeiling",
    { width: 4.6, height: 0.25, depth: 12.6 },
    scene,
  );
  hallwayCeiling.position.set(0, wallHeight + 0.1, 2.0);
  hallwayCeiling.material = ceilingMat;

  const roomCeiling = CreateBox(
    "roomCeiling",
    { width: 12.6, height: 0.25, depth: 12.6 },
    scene,
  );
  roomCeiling.position.set(0, wallHeight + 0.1, 14.0);
  roomCeiling.material = ceilingMat;

  // Static wall collision volumes (shared by Havok physics & Recast navmesh)
  const wallT = DUNGEON_CONFIG.wallThickness;
  const halfH = wallHeight / 2;
  const wallColliders = [
    addColliderBox(scene, "col_hall_back", 4.6, wallHeight, wallT, 0, halfH, -4.0),
    addColliderBox(scene, "col_hall_left", wallT, wallHeight, 12.4, -2.0, halfH, 2.0),
    addColliderBox(scene, "col_hall_right", wallT, wallHeight, 12.4, 2.0, halfH, 2.0),
    addColliderBox(scene, "col_trans_left", 5.2, wallHeight, wallT, -3.4, halfH, doorwayZ),
    addColliderBox(scene, "col_trans_right", 5.2, wallHeight, wallT, 3.4, halfH, doorwayZ),
    addColliderBox(scene, "col_room_left", wallT, wallHeight, 12.6, -6.0, halfH, 14.0),
    addColliderBox(scene, "col_room_right", wallT, wallHeight, 12.6, 6.0, halfH, 14.0),
    addColliderBox(scene, "col_room_back", 12.6, wallHeight, wallT, 0, halfH, 20.0),
  ];

  // Toggleable door collider (blocks passage while closed; disabled when door swings open)
  const doorCollider = addColliderBox(
    scene,
    "col_dungeon_door",
    1.6,
    2.5,
    0.26,
    0,
    1.25,
    doorwayZ,
  );

  // Initialize Havok WASM physics + PhysicsCharacterController
  const physicsWorld = createDungeonPhysicsWorld(
    scene,
    [floorCollider, ...wallColliders],
    doorCollider,
    playerSpawn,
    () => {
      if (!disposed) {
        useGameStore.getState().setPhysicsReady(true);
      }
    },
  );

  // Initialize Recast Navigation TileCache NavMesh with dynamic door BoxObstacle
  const navMesh = createDungeonNavMesh([floor, ...wallColliders], () => {
    if (!disposed) {
      useGameStore.getState().setNavMeshReady(true);
    }
  });

  // Door pivot positioned at the left stone jamb (4mm above floor to avoid bottom-edge z-fighting)
  const doorPivot = new TransformNode("dungeonDoorPivot", scene);
  doorPivot.position.set(DUNGEON_CONFIG.doorHingeX, 0.004, doorwayZ);

  const doorAlign = new TransformNode("dungeonDoorAlign", scene);
  doorAlign.parent = doorPivot;
  doorAlign.rotation.y = Math.PI;

  // Scene runtime state
  const doorCenter = new Vector3(0, 1.25, doorwayZ);
  let doorTargetOpen = false;
  let doorAnimProgress = 0;
  let doorIsAnimating = false;
  let lastDoorBlockedState = true;
  let disposed = false;

  const knockbackVelocity = new Vector3(0, 0, 0);
  let hitShakeTimer = 0;
  let appliedRecoilPitch = 0;
  let hitFlashIntensity = 0;
  let blockFlashIntensity = 0;
  let hitMarkerIntensity = 0;
  let inspectorHandle: InspectorHandle | null = null;
  let inspectorLoading = false;

  // Create first-person armored right hand + broadsword attached to camera
  const firstPersonSword = createFirstPersonSword(scene, camera);

  // Create Miniplex ECS world & register core gameplay entities (player, spider, door)
  const ecsWorld = createDungeonEcsWorld();
  const playerEntity: DungeonEntity = ecsWorld.add({
    id: "player",
    kind: "player",
    transform: {
      x: playerSpawn.x,
      y: PLAYER_CONFIG.eyeHeight,
      z: playerSpawn.z,
      yaw: 0,
      pitch: 0,
    },
    velocity: {
      x: 0,
      y: 0,
      z: 0,
      speed: 0,
      strafeInput: 0,
      forwardInput: 0,
      lookDeltaX: 0,
      lookDeltaY: 0,
    },
    playerState: {
      state: "idle",
      stateTime: 0,
      stillnessTime: 0,
      inspectProgress: 0,
      inspectCooldown: 0,
      inspectBlend: 0,
      defending: false,
      defendBlend: 0,
      blockImpactTimer: 0,
      staggerTimer: 0,
      walkCycle: 0,
      walkBlend: 0,
      swayX: 0,
      swayY: 0,
      strafeBank: 0,
    },
    health: {
      hp: PLAYER_CONFIG.maxHp,
      maxHp: PLAYER_CONFIG.maxHp,
    },
    viewmodel: {
      rig: firstPersonSword,
    },
    meleeAttack: {
      active: false,
      variantIndex: 0,
      variant: MELEE_CONFIG.moves[0].variant,
      progress: 0,
      hitChecked: false,
      queuedNext: false,
      comboResetTimer: 0,
      nextComboIndex: 0,
    },
  });

  const doorEntity: DungeonEntity = ecsWorld.add({
    id: "dungeon_door_main",
    kind: "door",
    transform: { x: 0, y: 0, z: doorwayZ, yaw: 0, pitch: 0 },
    interactable: { kind: "door", open: false, animating: false },
  });

  const spiderEntity: DungeonEntity = ecsWorld.add({
    id: GIANT_SPIDER_CONFIG.id,
    kind: "enemy",
    transform: {
      x: GIANT_SPIDER_CONFIG.spawn.x,
      y: GIANT_SPIDER_CONFIG.spawn.y,
      z: GIANT_SPIDER_CONFIG.spawn.z,
      yaw: Math.PI,
      pitch: 0,
    },
    health: {
      hp: GIANT_SPIDER_CONFIG.maxHp,
      maxHp: GIANT_SPIDER_CONFIG.maxHp,
    },
    enemyAI: {
      enemyId: GIANT_SPIDER_CONFIG.id,
      aiState: "idle",
      aggroed: false,
    },
  });

  useGameStore.getState().setEcsEntities(ecsWorld.entities.length);

  const lootManager = createDungeonLootManager(scene, ecsWorld, (count) => {
    useGameStore.getState().setEcsEntities(count);
  });
  let spiderDroppedLoot = false;
  let focusedLoot: WorldLootPickup | null = null;

  const dungeonSpider = createDungeonSpider(
    scene,
    {
      onAggroChange: (aggro) => {
        if (spiderEntity.enemyAI) {
          spiderEntity.enemyAI.aggroed = aggro;
        }
        useGameStore.getState().setSpiderAggro(aggro);
      },
      onPathNodesChange: (count) => {
        useGameStore.getState().setNavMeshPathNodes(count);
      },
      onPlayerHit: (knockbackDir, damage) => {
        const blocked = isPlayerDefending(playerEntity);
        const store = useGameStore.getState();
        const derived = computeDerivedCharacterStats(
          store.characterBase,
          store.equipmentSlots,
        );
        const effectiveDamage = computeIncomingPhysicalDamage(
          damage,
          derived,
          blocked,
          DEFEND_CONFIG.damageMultiplier,
        );
        const knockbackScale = blocked ? DEFEND_CONFIG.knockbackMultiplier : 1;

        knockbackVelocity.set(
          knockbackDir.x * GIANT_SPIDER_CONFIG.knockbackImpulse * knockbackScale,
          0,
          knockbackDir.z * GIANT_SPIDER_CONFIG.knockbackImpulse * knockbackScale,
        );
        if (playerEntity.health) {
          playerEntity.health.hp = Math.max(
            0,
            playerEntity.health.hp - effectiveDamage,
          );
        }

        if (blocked) {
          hitShakeTimer = HIT_SHAKE_DURATION * 0.55;
          blockFlashIntensity = 1.0;
          triggerPlayerBlockImpact(playerEntity);
          store.consumeStamina(8);
          store.recordPlayerBlockedHit(effectiveDamage, damage);
        } else {
          hitShakeTimer = HIT_SHAKE_DURATION;
          hitFlashIntensity = 1.0;
          triggerPlayerStagger(playerEntity);
          store.recordPlayerHit(effectiveDamage);
        }
      },
    },
    GIANT_SPIDER_CONFIG,
  );

  let isPaused = false;
  let isInventoryOpen = false;
  let isCharacterOpen = false;
  let pauseOpenedAt = 0;
  let wasBrowserPointerLocked = false;
  let nativeCursorLocked = false;
  let lastMouseX: number | null = null;
  let lastMouseY: number | null = null;
  const sceneLockEpoch = ++cursorLockEpoch;
  const input = createInputManager("gameplay");

  const isOverlayActive = () =>
    isPaused || isInventoryOpen || isCharacterOpen || inspectorHandle !== null;

  const syncInputContext = () => {
    if (inspectorHandle !== null) {
      input.setContext("inspector");
    } else if (isPaused) {
      input.setContext("paused");
    } else if (isInventoryOpen) {
      input.setContext("inventory");
    } else if (isCharacterOpen) {
      input.setContext("character");
    } else {
      input.setContext("gameplay");
    }
  };

  const clearMovementInput = () => {
    input.clearHeld();
    setPlayerDefending(playerEntity, false);
    camera.cameraDirection.setAll(0);
    camera.cameraRotation.setAll(0);
  };

  const applyLookDelta = (dx: number, dy: number) => {
    if (disposed || isOverlayActive()) {
      return;
    }
    if (
      Math.abs(dx) > MAX_POINTER_DELTA ||
      Math.abs(dy) > MAX_POINTER_DELTA
    ) {
      return;
    }
    const sens = useGameStore.getState().mouseSensitivity;
    camera.rotation.y += dx * sens;
    camera.rotation.x = Math.max(
      -MAX_CAMERA_PITCH,
      Math.min(MAX_CAMERA_PITCH, camera.rotation.x + dy * sens),
    );
    if (playerEntity.velocity) {
      playerEntity.velocity.lookDeltaX += dx;
      playerEntity.velocity.lookDeltaY += dy;
    }
  };

  const tryRequestBrowserPointerLock = () => {
    if (
      disposed ||
      isOverlayActive() ||
      nativeCursorLocked ||
      document.pointerLockElement === canvas
    ) {
      return;
    }
    try {
      const result = canvas.requestPointerLock?.() as
        | Promise<void>
        | undefined;
      if (result && typeof result.catch === "function") {
        result.catch(() => {
          // Pointer lock may require a user gesture in browsers; free mousemove still works
        });
      }
    } catch {
      // Ignore environments where pointer lock is unavailable
    }
  };

  const tryExitBrowserPointerLock = () => {
    try {
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore exitPointerLock errors
    }
  };

  const requestCursorLock = () => {
    if (disposed || isOverlayActive()) {
      return;
    }
    void CursorService.SetLocked(true)
      .then((locked) => {
        if (disposed || sceneLockEpoch !== cursorLockEpoch) {
          return;
        }
        if (isOverlayActive()) {
          if (locked) {
            void CursorService.SetLocked(false).catch(() => {});
          }
          nativeCursorLocked = false;
          return;
        }
        nativeCursorLocked = Boolean(locked);
        if (!nativeCursorLocked) {
          tryRequestBrowserPointerLock();
        }
      })
      .catch(() => {
        if (
          disposed ||
          isOverlayActive() ||
          sceneLockEpoch !== cursorLockEpoch
        ) {
          return;
        }
        nativeCursorLocked = false;
        tryRequestBrowserPointerLock();
      });
  };

  const releaseCursorLock = () => {
    nativeCursorLocked = false;
    tryExitBrowserPointerLock();
    if (sceneLockEpoch === cursorLockEpoch) {
      void CursorService.SetLocked(false).catch(() => {});
    }
  };

  const setPausedState = (nextPaused: boolean, acquireLock: boolean) => {
    if (isPaused === nextPaused || disposed) {
      return;
    }
    isPaused = nextPaused;
    lastMouseX = null;
    lastMouseY = null;
    clearMovementInput();

    if (isPaused) {
      pauseOpenedAt = performance.now();
      wasBrowserPointerLocked = false;
      if (isInventoryOpen) {
        isInventoryOpen = false;
        useGameStore.getState().setInventoryOpen(false);
      }
      if (isCharacterOpen) {
        isCharacterOpen = false;
        useGameStore.getState().setCharacterOpen(false);
      }
      releaseCursorLock();
      useGameStore.getState().setPrompt({
        visible: false,
        kind: "door",
        key: formatKeyCode(useGameStore.getState().keybindings.interact[0] ?? "KeyE"),
        label: "",
        description: "",
        doorOpen: doorTargetOpen,
        isAnimating: doorIsAnimating,
        blocked: false,
      });
    } else {
      canvas.focus({ preventScroll: true });
      if (
        acquireLock &&
        !isInventoryOpen &&
        !isCharacterOpen &&
        inspectorHandle === null
      ) {
        requestCursorLock();
      }
    }

    syncInputContext();
    useGameStore.getState().setPaused(isPaused);
  };

  const setInventoryOpenState = (nextOpen: boolean, acquireLock: boolean) => {
    if (isInventoryOpen === nextOpen || disposed) {
      return;
    }
    isInventoryOpen = nextOpen;
    lastMouseX = null;
    lastMouseY = null;
    clearMovementInput();

    if (isInventoryOpen) {
      wasBrowserPointerLocked = false;
      if (isPaused) {
        isPaused = false;
        useGameStore.getState().setPaused(false);
      }
      releaseCursorLock();
      useGameStore.getState().setPrompt({
        visible: false,
        kind: "door",
        key: formatKeyCode(useGameStore.getState().keybindings.interact[0] ?? "KeyE"),
        label: "",
        description: "",
        doorOpen: doorTargetOpen,
        isAnimating: doorIsAnimating,
        blocked: false,
      });
    } else {
      canvas.focus({ preventScroll: true });
      if (
        acquireLock &&
        !isPaused &&
        !isCharacterOpen &&
        inspectorHandle === null
      ) {
        requestCursorLock();
      }
    }

    syncInputContext();
    useGameStore.getState().setInventoryOpen(isInventoryOpen);
  };

  const setCharacterOpenState = (nextOpen: boolean, acquireLock: boolean) => {
    if (isCharacterOpen === nextOpen || disposed) {
      return;
    }
    isCharacterOpen = nextOpen;
    lastMouseX = null;
    lastMouseY = null;
    clearMovementInput();

    if (isCharacterOpen) {
      wasBrowserPointerLocked = false;
      if (isPaused) {
        isPaused = false;
        useGameStore.getState().setPaused(false);
      }
      releaseCursorLock();
      useGameStore.getState().setPrompt({
        visible: false,
        kind: "door",
        key: formatKeyCode(useGameStore.getState().keybindings.interact[0] ?? "KeyE"),
        label: "",
        description: "",
        doorOpen: doorTargetOpen,
        isAnimating: doorIsAnimating,
        blocked: false,
      });
    } else {
      canvas.focus({ preventScroll: true });
      if (
        acquireLock &&
        !isPaused &&
        !isInventoryOpen &&
        inspectorHandle === null
      ) {
        requestCursorLock();
      }
    }

    syncInputContext();
    useGameStore.getState().setCharacterOpen(isCharacterOpen);
  };

  const toggleInspector = async () => {
    if (disposed || inspectorLoading) {
      return;
    }

    if (inspectorHandle) {
      inspectorHandle.dispose();
      inspectorHandle = null;
      syncInputContext();
      useGameStore.getState().setInspectorOpen(false);
      if (!isPaused) {
        canvas.focus({ preventScroll: true });
        requestCursorLock();
      }
      return;
    }

    inspectorLoading = true;
    try {
      // Unlock cursor & close overlay dialogs so the Inspector is freely interactive
      releaseCursorLock();
      if (isPaused) {
        setPausedState(false, false);
      }
      if (isInventoryOpen) {
        setInventoryOpenState(false, false);
      }
      if (isCharacterOpen) {
        setCharacterOpenState(false, false);
      }
      inspectorHandle = await openBabylonInspector(scene);
      if (disposed) {
        inspectorHandle.dispose();
        inspectorHandle = null;
        return;
      }
      syncInputContext();
      useGameStore.getState().setInspectorOpen(true);
    } catch (err) {
      console.error("Failed to open Babylon Inspector:", err);
    } finally {
      inspectorLoading = false;
    }
  };

  const resetRun = () => {
    knockbackVelocity.setAll(0);
    hitShakeTimer = 0;
    hitFlashIntensity = 0;
    blockFlashIntensity = 0;
    hitMarkerIntensity = 0;
    appliedRecoilPitch = 0;
    doorTargetOpen = false;
    doorAnimProgress = 0;
    doorIsAnimating = false;
    doorPivot.rotation.y = 0;
    doorCollider.checkCollisions = true;
    lastDoorBlockedState = true;
    physicsWorld.setDoorBlocking(true);
    navMesh.setDoorBlocked(true);

    camera.position.set(
      playerSpawn.x,
      PLAYER_CONFIG.eyeHeight,
      playerSpawn.z,
    );
    camera.setTarget(
      new Vector3(0, PLAYER_CONFIG.eyeHeight - 0.05, doorwayZ),
    );
    camera.rotation.z = 0;
    physicsWorld.resetPlayerPosition(playerSpawn);
    dungeonSpider.reset();
    spiderDroppedLoot = false;
    focusedLoot = null;
    lootManager.clear();
    if (isInventoryOpen) {
      setInventoryOpenState(false, false);
    }
    if (isCharacterOpen) {
      setCharacterOpenState(false, false);
    }
    if (playerEntity.health) {
      playerEntity.health.hp = PLAYER_CONFIG.maxHp;
    }
    if (spiderEntity.health) {
      spiderEntity.health.hp = GIANT_SPIDER_CONFIG.maxHp;
    }
    if (spiderEntity.enemyAI) {
      spiderEntity.enemyAI.aiState = "idle";
      spiderEntity.enemyAI.aggroed = false;
    }
    resetPlayerEcsState(playerEntity);
    useGameStore.getState().resetCombatStats();
    setPausedState(false, true);
  };

  window.__rebirthNativeMouseDelta = (dx: number, dy: number) => {
    applyLookDelta(dx, dy);
  };
  window.__rebirthNativeLockChanged = (locked: boolean) => {
    nativeCursorLocked = locked;
    lastMouseX = null;
    lastMouseY = null;
  };
  window.__rebirthRequestPause = () => {
    if (isInventoryOpen || isCharacterOpen) {
      if (isInventoryOpen) {
        setInventoryOpenState(false, false);
      }
      if (isCharacterOpen) {
        setCharacterOpenState(false, false);
      }
      canvas.focus({ preventScroll: true });
      requestCursorLock();
      return;
    }
    if (!isPaused && inspectorHandle === null) {
      setPausedState(true, false);
    }
  };

  const controller: DungeonSceneController = {
    pause: () => setPausedState(true, false),
    resume: () => {
      if (performance.now() - pauseOpenedAt < PAUSE_DEBOUNCE_MS) {
        return;
      }
      setPausedState(false, true);
    },
    setInventoryOpen: (open: boolean) => setInventoryOpenState(open, true),
    toggleInventory: () => {
      if (!isPaused && inspectorHandle === null) {
        setInventoryOpenState(!isInventoryOpen, true);
      }
    },
    setCharacterOpen: (open: boolean) => setCharacterOpenState(open, true),
    toggleCharacter: () => {
      if (!isPaused && inspectorHandle === null) {
        setCharacterOpenState(!isCharacterOpen, true);
      }
    },
    toggleInspector,
    resetRun,
  };
  callbacks?.onControllerReady?.(controller);

  canvas.focus({ preventScroll: true });
  requestCursorLock();

  const isPlayerInDoorRange = (): boolean => {
    const dx = camera.position.x - doorCenter.x;
    const dz = camera.position.z - doorCenter.z;
    return Math.hypot(dx, dz) <= DUNGEON_CONFIG.doorInteractRange;
  };

  const isPlayerStandingInsideDoorway = (): boolean => {
    return (
      Math.abs(camera.position.x) < 1.05 &&
      Math.abs(camera.position.z - doorwayZ) < 0.72
    );
  };

  const handleMouseMove = (event: MouseEvent) => {
    if (disposed || nativeCursorLocked || isOverlayActive()) {
      return;
    }

    let dx = 0;
    let dy = 0;

    if (document.pointerLockElement === canvas) {
      dx = event.movementX;
      dy = event.movementY;
    } else {
      if (lastMouseX !== null && lastMouseY !== null) {
        dx = event.clientX - lastMouseX;
        dy = event.clientY - lastMouseY;
      }
      lastMouseX = event.clientX;
      lastMouseY = event.clientY;
    }

    applyLookDelta(dx, dy);
  };

  const handleCanvasPointerDown = (event: PointerEvent) => {
    if (disposed || isOverlayActive()) {
      return;
    }
    canvas.focus({ preventScroll: true });
    if (!nativeCursorLocked && document.pointerLockElement !== canvas) {
      requestCursorLock();
    }
    if (event.button === 0 && event.isPrimary) {
      if (requestPlayerAttack(playerEntity)) {
        useGameStore.getState().consumeStamina(6);
      }
    } else if (event.button === 2) {
      setPlayerDefending(playerEntity, true);
    }
  };

  const handleWindowPointerUp = (event: PointerEvent) => {
    if (event.button === 2) {
      setPlayerDefending(playerEntity, false);
    }
  };

  const handleWindowPointerCancel = () => {
    setPlayerDefending(playerEntity, false);
  };

  const handleCanvasContextMenu = (event: MouseEvent) => {
    if (!isOverlayActive()) {
      event.preventDefault();
    }
  };

  const handlePointerLockChange = () => {
    const locked = document.pointerLockElement === canvas;
    if (locked) {
      wasBrowserPointerLocked = true;
      lastMouseX = null;
      lastMouseY = null;
    } else if (wasBrowserPointerLocked) {
      wasBrowserPointerLocked = false;
      if (!nativeCursorLocked && !isOverlayActive()) {
        setPausedState(true, false);
      }
    }
  };

  const handleWindowBlur = () => {
    lastMouseX = null;
    lastMouseY = null;
    clearMovementInput();
  };

  const handlePageHide = () => {
    releaseCursorLock();
  };

  // Register discrete shortcut actions through the centralized InputManager
  input.onAction("toggleInspector", () => {
    void toggleInspector();
  });

  input.onAction("toggleInventory", () => {
    if (inspectorHandle !== null || isPaused) {
      return;
    }
    setInventoryOpenState(!isInventoryOpen, true);
  });

  input.onAction("toggleCharacter", () => {
    if (inspectorHandle !== null || isPaused) {
      return;
    }
    setCharacterOpenState(!isCharacterOpen, true);
  });

  input.onAction("pause", () => {
    if (inspectorHandle !== null) {
      void toggleInspector();
      return;
    }
    if (isInventoryOpen || isCharacterOpen) {
      if (isInventoryOpen) {
        setInventoryOpenState(false, false);
      }
      if (isCharacterOpen) {
        setCharacterOpenState(false, false);
      }
      canvas.focus({ preventScroll: true });
      requestCursorLock();
      return;
    }
    if (!isPaused) {
      setPausedState(true, false);
    } else if (performance.now() - pauseOpenedAt >= PAUSE_DEBOUNCE_MS) {
      setPausedState(false, true);
    }
  });

  input.onAction("interact", () => {
    // Prioritize picking up a focused world loot item (e.g., Cobweb)
    const collected = lootManager.collectFocused();
    if (collected) {
      useGameStore
        .getState()
        .addItemToInventory(collected.itemId, collected.quantity);
      focusedLoot = null;
      return;
    }

    if (!isPlayerInDoorRange()) {
      return;
    }
    if (doorTargetOpen && isPlayerStandingInsideDoorway()) {
      return;
    }
    doorTargetOpen = !doorTargetOpen;
    doorIsAnimating = true;
  });

  window.addEventListener("mousemove", handleMouseMove);
  window.addEventListener("pointerup", handleWindowPointerUp);
  window.addEventListener("pointercancel", handleWindowPointerCancel);
  window.addEventListener("blur", handleWindowBlur);
  window.addEventListener("pagehide", handlePageHide);
  document.addEventListener("pointerlockchange", handlePointerLockChange);
  canvas.addEventListener("pointerdown", handleCanvasPointerDown, {
    capture: true,
  });
  canvas.addEventListener("contextmenu", handleCanvasContextMenu);

  // Per-frame loop: Havok PhysicsCharacterController + knockback + Recast spider AI + door animation
  let elapsed = 0;
  let vitalRegenAccum = 0;
  scene.onBeforeRenderObservable.add(() => {
    const dt = Math.min(engine.getDeltaTime() / 1000, 0.1);
    elapsed += dt;

    // Compute desired horizontal walking velocity via InputManager axes
    let wishX = 0;
    let wishZ = 0;
    const { forward: forwardInput, strafe: strafeInput } = input.getMoveAxes();
    if (forwardInput !== 0 || strafeInput !== 0) {
      const yaw = camera.rotation.y;
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      const rawX = sinY * forwardInput + cosY * strafeInput;
      const rawZ = cosY * forwardInput - sinY * strafeInput;
      const len = Math.hypot(rawX, rawZ);
      if (len > 0) {
        const speedMult = isPlayerDefending(playerEntity)
          ? DEFEND_CONFIG.moveSpeedMultiplier
          : 1;
        wishX = (rawX / len) * PLAYER_CONFIG.moveSpeed * speedMult;
        wishZ = (rawZ / len) * PLAYER_CONFIG.moveSpeed * speedMult;
      }
    }

    // Step player movement + spider knockback via Havok PhysicsCharacterController
    const isFrozen = isPaused || isInventoryOpen || isCharacterOpen;
    const prevCamX = camera.position.x;
    const prevCamZ = camera.position.z;
    if (!isFrozen) {
      vitalRegenAccum += dt;
      if (vitalRegenAccum >= 0.16) {
        useGameStore
          .getState()
          .regenerateVitals(vitalRegenAccum, isPlayerDefending(playerEntity));
        vitalRegenAccum = 0;
      }
      if (physicsWorld.isReady()) {
        const nextEyePos = physicsWorld.stepPlayer(
          dt,
          wishX,
          wishZ,
          knockbackVelocity,
        );
        if (nextEyePos) {
          camera.position.copyFrom(nextEyePos);
        }
      } else {
        // Brief fallback during initial ~50ms Havok WASM boot
        const step = dt * (1 - camera.inertia);
        camera.cameraDirection.x += (wishX + knockbackVelocity.x) * step;
        camera.cameraDirection.z += (wishZ + knockbackVelocity.z) * step;
        camera.position.y = PLAYER_CONFIG.eyeHeight;
      }

      if (knockbackVelocity.lengthSquared() > 0.001) {
        knockbackVelocity.scaleInPlace(
          Math.exp(-GIANT_SPIDER_CONFIG.knockbackDecay * dt),
        );
        if (knockbackVelocity.lengthSquared() < 0.01) {
          knockbackVelocity.setAll(0);
        }
      }
    }

    // Sync equipped primary weapon visibility with the first-person broadsword viewmodel
    firstPersonSword.setVisible(
      useGameStore.getState().equipmentSlots.primaryWeapon !== null,
    );

    // Sync player, door, and spider components into Miniplex ECS and run ECS systems
    if (!isFrozen && inspectorHandle === null) {
      const actualVx = dt > 0 ? (camera.position.x - prevCamX) / dt : 0;
      const actualVz = dt > 0 ? (camera.position.z - prevCamZ) / dt : 0;
      if (playerEntity.transform) {
        playerEntity.transform.x = camera.position.x;
        playerEntity.transform.y = camera.position.y;
        playerEntity.transform.z = camera.position.z;
        playerEntity.transform.yaw = camera.rotation.y;
        playerEntity.transform.pitch = camera.rotation.x;
      }
      if (playerEntity.velocity) {
        playerEntity.velocity.x = actualVx;
        playerEntity.velocity.z = actualVz;
        playerEntity.velocity.speed = Math.hypot(actualVx, actualVz);
        playerEntity.velocity.forwardInput = forwardInput;
        playerEntity.velocity.strafeInput = strafeInput;
      }
      if (doorEntity.interactable) {
        doorEntity.interactable.open = doorTargetOpen;
        doorEntity.interactable.animating = doorIsAnimating;
      }
      if (spiderEntity.enemyAI && spiderEntity.transform) {
        const sp = dungeonSpider.getPosition();
        spiderEntity.transform.x = sp.x;
        spiderEntity.transform.y = sp.y;
        spiderEntity.transform.z = sp.z;
        spiderEntity.enemyAI.aiState = dungeonSpider.getState();
        if (spiderEntity.health) {
          spiderEntity.health.hp = dungeonSpider.getHp();
        }
      }
      stepDungeonEcs(ecsWorld, dt, elapsed, {
        doorOpen: doorAnimProgress > 0.35,
        onEnemyMeleeHit: ({
          enemyEntity,
          move,
          knockbackDirX,
          knockbackDirZ,
        }) => {
          if (enemyEntity.id === GIANT_SPIDER_CONFIG.id) {
            const store = useGameStore.getState();
            const derived = computeDerivedCharacterStats(
              store.characterBase,
              store.equipmentSlots,
            );
            const moveMultiplier =
              move.variant === "overhead_chop"
                ? 1.45
                : move.variant === "slash_left"
                  ? 1.15
                  : 1.0;
            const roll = rollPlayerMeleeDamage(
              derived,
              moveMultiplier,
              SPIDER_DEFENSE,
              SPIDER_PROTECTION,
              Math.random,
            );
            const result = dungeonSpider.takeDamage(
              roll.damage,
              new Vector3(knockbackDirX, 0, knockbackDirZ),
              move.knockback,
            );
            if (result.dealt > 0) {
              hitMarkerIntensity = 1.0;
              if (spiderEntity.health) {
                spiderEntity.health.hp = result.hp;
              }
              if (spiderEntity.enemyAI) {
                spiderEntity.enemyAI.aiState = dungeonSpider.getState();
              }
              store.recordEnemyHit(
                result.dealt,
                result.hp,
                result.dead,
                roll.isCrit,
              );
              if (result.dead && !spiderDroppedLoot) {
                spiderDroppedLoot = true;
                store.gainXp(SPIDER_REWARD_XP);
                lootManager.spawnSpiderCobwebDrop(
                  dungeonSpider.getPosition(),
                  camera.position,
                  elapsed,
                );
              }
            }
          }
        },
      });
    }

    // Brief camera impact roll shake + spring-back pitch recoil when struck by the spider
    if (!isFrozen && hitShakeTimer > 0) {
      hitShakeTimer = Math.max(0, hitShakeTimer - dt);
      const trauma = hitShakeTimer / HIT_SHAKE_DURATION;
      camera.rotation.z = Math.sin(hitShakeTimer * 58) * 0.055 * trauma;

      const targetRecoilPitch = -0.085 * Math.sin(trauma * Math.PI);
      const deltaPitch = targetRecoilPitch - appliedRecoilPitch;
      camera.rotation.x = Math.max(
        -MAX_CAMERA_PITCH,
        Math.min(MAX_CAMERA_PITCH, camera.rotation.x + deltaPitch),
      );
      appliedRecoilPitch = targetRecoilPitch;
    } else {
      if (camera.rotation.z !== 0) {
        camera.rotation.z = 0;
      }
      if (appliedRecoilPitch !== 0) {
        camera.rotation.x = Math.max(
          -MAX_CAMERA_PITCH,
          Math.min(MAX_CAMERA_PITCH, camera.rotation.x - appliedRecoilPitch),
        );
        appliedRecoilPitch = 0;
      }
    }

    if (!isFrozen && hitFlashIntensity > 0) {
      hitFlashIntensity = Math.max(0, hitFlashIntensity - dt * 2.4);
      useGameStore.getState().setHitFlashIntensity(hitFlashIntensity);
    }

    if (!isFrozen && blockFlashIntensity > 0) {
      blockFlashIntensity = Math.max(
        0,
        blockFlashIntensity - dt / DEFEND_CONFIG.blockFlashDurationSec,
      );
      useGameStore.getState().setBlockFlashIntensity(blockFlashIntensity);
    }

    if (!isFrozen && hitMarkerIntensity > 0) {
      hitMarkerIntensity = Math.max(
        0,
        hitMarkerIntensity - dt / MELEE_CONFIG.hitMarkerDurationSec,
      );
      useGameStore.getState().setHitMarkerIntensity(hitMarkerIntensity);
    }

    // Animate door swing smoothly with cubic ease-in-out (frozen while paused/inventory open)
    if (!isFrozen && doorIsAnimating) {
      const step = dt / DUNGEON_CONFIG.doorAnimDuration;
      if (doorTargetOpen) {
        doorAnimProgress = Math.min(1, doorAnimProgress + step);
        if (doorAnimProgress >= 1) {
          doorIsAnimating = false;
        }
      } else {
        doorAnimProgress = Math.max(0, doorAnimProgress - step);
        if (doorAnimProgress <= 0) {
          doorIsAnimating = false;
        }
      }

      const eased = easeInOutCubic(doorAnimProgress);
      doorPivot.rotation.y = DUNGEON_CONFIG.doorOpenAngleRad * eased;
    }

    // Sync doorway barrier across Havok physics, legacy collider, and Recast TileCache obstacle
    const doorBlocked = doorAnimProgress < 0.35;
    if (doorBlocked !== lastDoorBlockedState) {
      lastDoorBlockedState = doorBlocked;
      doorCollider.checkCollisions = doorBlocked;
      physicsWorld.setDoorBlocking(doorBlocked);
      navMesh.setDoorBlocked(doorBlocked);
    }

    // Update giant black dungeon spider AI with Recast navmesh pathfinding
    dungeonSpider.update({
      dt,
      elapsed,
      playerPosition: camera.position,
      doorOpen: !doorBlocked,
      isPaused: isFrozen,
      navMesh,
    });

    // Animate Sculta wooden wall torches (sculpted flames + light flicker)
    dungeonTorches.update(elapsed);

    // Gentle organic ambient fill flicker
    for (const f of flickers) {
      const wave =
        Math.sin(elapsed * 6.5 + f.phase) * 0.05 +
        Math.sin(elapsed * 13.7 + f.phase * 1.9) * 0.03;
      f.light.intensity = f.base * (1 + wave);
    }

    if (isOverlayActive()) {
      return;
    }

    // Update world loot pickups & focus targeting (Cobweb drops)
    focusedLoot = lootManager.update(camera, elapsed, !doorBlocked);

    // Update proximity interaction prompt in Zustand store
    const interactKeyLabel = formatKeyCode(
      useGameStore.getState().keybindings.interact[0] ?? "KeyE",
    );
    if (focusedLoot) {
      const qtySuffix =
        focusedLoot.quantity > 1 ? ` (×${focusedLoot.quantity})` : "";
      useGameStore.getState().setPrompt({
        visible: true,
        kind: "pickup",
        key: interactKeyLabel,
        label: `Pick Up ${focusedLoot.itemName}${qtySuffix}`,
        description: "Store in your dungeon inventory",
        doorOpen: doorTargetOpen,
        isAnimating: false,
        blocked: false,
      });
    } else if (isPlayerInDoorRange()) {
      const blockedClosing = doorTargetOpen && isPlayerStandingInsideDoorway();
      const label = doorIsAnimating
        ? doorTargetOpen
          ? "Opening Door..."
          : "Closing Door..."
        : blockedClosing
          ? "Step Clear to Close Door"
          : doorTargetOpen
            ? "Close Dungeon Door"
            : "Open Dungeon Door";
      const description = doorIsAnimating
        ? "Heavy iron-bound oak door"
        : blockedClosing
          ? "Move past the threshold first"
          : doorTargetOpen
            ? "Seal the dungeon chamber"
            : "Enter the dungeon chamber";

      useGameStore.getState().setPrompt({
        visible: true,
        kind: "door",
        key: interactKeyLabel,
        label,
        description,
        doorOpen: doorTargetOpen,
        isAnimating: doorIsAnimating,
        blocked: blockedClosing,
      });
    } else {
      useGameStore.getState().setPrompt({
        visible: false,
        kind: "door",
        key: interactKeyLabel,
        label: "",
        description: "",
        doorOpen: doorTargetOpen,
        isAnimating: doorIsAnimating,
        blocked: false,
      });
    }
  });

  scene.onDisposeObservable.add(() => {
    disposed = true;
    input.dispose();
    inspectorHandle?.dispose();
    inspectorHandle = null;
    lootManager.dispose();
    ecsWorld.clear();
    firstPersonSword.dispose();
    dungeonTorches.dispose();
    dungeonSpider.dispose();
    navMesh.dispose();
    physicsWorld.dispose();
    callbacks?.onControllerReady?.(null);
    clearMovementInput();
    if (sceneLockEpoch === cursorLockEpoch) {
      delete window.__rebirthNativeMouseDelta;
      delete window.__rebirthNativeLockChanged;
      delete window.__rebirthRequestPause;
    }
    window.removeEventListener("mousemove", handleMouseMove);
    window.removeEventListener("pointerup", handleWindowPointerUp);
    window.removeEventListener("pointercancel", handleWindowPointerCancel);
    window.removeEventListener("blur", handleWindowBlur);
    window.removeEventListener("pagehide", handlePageHide);
    document.removeEventListener("pointerlockchange", handlePointerLockChange);
    canvas.removeEventListener("pointerdown", handleCanvasPointerDown, {
      capture: true,
    });
    canvas.removeEventListener("contextmenu", handleCanvasContextMenu);
    releaseCursorLock();
  });

  // Load Sculta-generated architectural GLB models asynchronously
  const wallPlacements: WallPlacement[] = [
    { x: 0, z: -4.0, rotY: 0 },
    { x: -2.0, z: -2.0, rotY: Math.PI / 2 },
    { x: -2.0, z: 2.0, rotY: Math.PI / 2 },
    { x: -2.0, z: 6.0, rotY: Math.PI / 2 },
    { x: 2.0, z: -2.0, rotY: -Math.PI / 2 },
    { x: 2.0, z: 2.0, rotY: -Math.PI / 2 },
    { x: 2.0, z: 6.0, rotY: -Math.PI / 2 },
    { x: -wallLength, z: doorwayZ, rotY: 0 },
    { x: wallLength, z: doorwayZ, rotY: 0 },
    { x: -6.0, z: 10.0, rotY: Math.PI / 2 },
    { x: -6.0, z: 14.0, rotY: Math.PI / 2 },
    { x: -6.0, z: 18.0, rotY: Math.PI / 2 },
    { x: 6.0, z: 10.0, rotY: -Math.PI / 2 },
    { x: 6.0, z: 14.0, rotY: -Math.PI / 2 },
    { x: 6.0, z: 18.0, rotY: -Math.PI / 2 },
    { x: -wallLength, z: 20.0, rotY: Math.PI },
    { x: 0, z: 20.0, rotY: Math.PI },
    { x: wallLength, z: 20.0, rotY: Math.PI },
  ];

  void (async () => {
    try {
      const [wallContainer, doorwayContainer, doorContainer] = await Promise.all([
        LoadAssetContainerAsync("/models/dungeon_wall.glb", scene),
        LoadAssetContainerAsync("/models/dungeon_doorway_wall.glb", scene),
        LoadAssetContainerAsync("/models/dungeon_door.glb", scene),
      ]);

      if (disposed || scene.isDisposed) {
        wallContainer.dispose();
        doorwayContainer.dispose();
        doorContainer.dispose();
        return;
      }

      for (const container of [wallContainer, doorwayContainer, doorContainer]) {
        for (const mat of container.materials) {
          if ("maxSimultaneousLights" in mat) {
            (mat as { maxSimultaneousLights: number }).maxSimultaneousLights = 8;
          }
        }
      }

      const wallsRoot = new TransformNode("dungeonWallsRoot", scene);
      wallPlacements.forEach((wp, idx) => {
        const instance = wallContainer.instantiateModelsToScene(
          (name) => `wall_${idx}_${name}`,
          false,
        );
        const holder = new TransformNode(`wallSegment_${idx}`, scene);
        holder.parent = wallsRoot;
        holder.position.set(wp.x, 0, wp.z);
        holder.rotation.y = wp.rotY;
        for (const root of instance.rootNodes) {
          root.parent = holder;
        }
      });

      const doorwayInstance = doorwayContainer.instantiateModelsToScene(
        (name) => `doorway_${name}`,
        false,
      );
      const doorwayHolder = new TransformNode("dungeonDoorwayHolder", scene);
      doorwayHolder.position.set(0, 0, doorwayZ);
      doorwayHolder.rotation.y = Math.PI;
      for (const root of doorwayInstance.rootNodes) {
        root.parent = doorwayHolder;
      }

      const doorInstance = doorContainer.instantiateModelsToScene(
        (name) => `door_${name}`,
        false,
      );
      for (const root of doorInstance.rootNodes) {
        root.parent = doorAlign;
      }
    } catch (err) {
      console.error("Failed to load Sculta dungeon models:", err);
    }
  })();

  return scene;
}
