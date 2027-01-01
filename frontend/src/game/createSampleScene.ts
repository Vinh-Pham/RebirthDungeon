import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import type { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { Scene } from "@babylonjs/core/scene";

/**
 * Creates a subtle tiled grid texture so the player has spatial reference
 * while looking around the otherwise blank scene.
 */
function createGridTexture(scene: Scene): DynamicTexture {
  const size = 512;
  const texture = new DynamicTexture("blankGridTexture", size, scene, true);
  const ctx = texture.getContext();

  ctx.fillStyle = "#141821";
  ctx.fillRect(0, 0, size, size);

  // Subtle sub-grid lines
  ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
  ctx.lineWidth = 1;
  const subStep = size / 4;
  for (let i = 1; i < 4; i++) {
    const pos = i * subStep + 0.5;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  // Primary tile border
  ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, size - 2, size - 2);

  texture.update();
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.uScale = 40;
  texture.vScale = 40;
  texture.anisotropicFilteringLevel = 8;

  return texture;
}

/**
 * Builds the initial blank sample scene with a first-person look-around camera.
 */
export function createSampleScene(
  engine: Engine,
  canvas: HTMLCanvasElement,
): Scene {
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.05, 0.06, 0.09, 1.0);

  // Soft distance fog so the blank floor blends smoothly into the horizon
  scene.fogMode = Scene.FOGMODE_EXP2;
  scene.fogDensity = 0.018;
  scene.fogColor = new Color3(0.05, 0.06, 0.09);

  // First-person camera at eye height for looking around the scene
  const camera = new UniversalCamera(
    "playerCamera",
    new Vector3(0, 1.7, 0),
    scene,
  );
  camera.setTarget(new Vector3(0, 1.7, 5));
  camera.minZ = 0.1;
  camera.speed = 0.25;
  camera.inertia = 0.65;
  camera.angularSensibility = 2000;

  // Support WASD alongside default Arrow keys
  camera.keysUp.push(87); // W
  camera.keysDown.push(83); // S
  camera.keysLeft.push(65); // A
  camera.keysRight.push(68); // D

  camera.attachControl(canvas, true);

  // Ambient fill light
  const light = new HemisphericLight(
    "ambientLight",
    new Vector3(0, 1, 0),
    scene,
  );
  light.intensity = 0.85;
  light.groundColor = new Color3(0.08, 0.09, 0.13);

  // Minimal blank ground plane for spatial orientation
  const ground = CreateGround(
    "ground",
    { width: 120, height: 120, subdivisions: 2 },
    scene,
  );
  const groundMaterial = new StandardMaterial("groundMaterial", scene);
  groundMaterial.diffuseTexture = createGridTexture(scene);
  groundMaterial.specularColor = new Color3(0.04, 0.04, 0.05);
  ground.material = groundMaterial;

  return scene;
}
