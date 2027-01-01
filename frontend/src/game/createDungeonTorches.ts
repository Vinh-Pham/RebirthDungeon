import "@babylonjs/core/Particles/particleSystemComponent";

import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { ParticleSystem } from "@babylonjs/core/Particles/particleSystem";
import type { Scene } from "@babylonjs/core/scene";

export interface TorchPlacement {
  name: string;
  position: Vector3;
  rotY: number;
  lightIntensity: number;
  lightRange: number;
  phase: number;
}

export interface DungeonTorchesHandle {
  update: (elapsed: number) => void;
  dispose: () => void;
}

interface TorchRuntime {
  flamePivot: TransformNode;
  light: PointLight;
  baseIntensity: number;
  phase: number;
  particles: ParticleSystem;
}

// Local coordinates of the glowing ember crown in dungeon_torch.glb (Babylon space)
const FLAME_LOCAL_OFFSET = new Vector3(0, 0.325, 0.268);
const LIGHT_LOCAL_OFFSET = new Vector3(0, 0.44, 0.30);

function createEmberSparkTexture(scene: Scene): DynamicTexture {
  const size = 64;
  const tex = new DynamicTexture("torchEmberSparkTex", size, scene, true);
  const ctx = tex.getContext();

  ctx.clearRect(0, 0, size, size);
  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    2,
    size / 2,
    size / 2,
    size / 2,
  );
  grad.addColorStop(0, "rgba(255, 250, 210, 1)");
  grad.addColorStop(0.35, "rgba(255, 165, 45, 0.85)");
  grad.addColorStop(0.7, "rgba(235, 70, 15, 0.35)");
  grad.addColorStop(1, "rgba(180, 30, 0, 0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  tex.hasAlpha = true;
  tex.update();
  return tex;
}

/**
 * Loads the Sculta-modeled wooden wall torch (`dungeon_torch.glb`) and sculpted
 * multi-tongue flame (`dungeon_torch_flame.glb`), mounts instances across the
 * dungeon, and animates flickering fire + rising ember particles.
 */
export function createDungeonTorches(
  scene: Scene,
  placements: TorchPlacement[],
): DungeonTorchesHandle {
  const torchesRoot = new TransformNode("dungeonTorchesRoot", scene);
  const sparkTex = createEmberSparkTexture(scene);
  const runtimes: TorchRuntime[] = [];
  let disposed = false;

  // Create lights immediately so the dungeon is warmly lit from frame 1
  const holders = placements.map((cfg) => {
    const holder = new TransformNode(`torchHolder_${cfg.name}`, scene);
    holder.parent = torchesRoot;
    holder.position.copyFrom(cfg.position);
    holder.rotation.y = cfg.rotY;

    const flamePivot = new TransformNode(`torchFlamePivot_${cfg.name}`, scene);
    flamePivot.parent = holder;
    flamePivot.position.copyFrom(FLAME_LOCAL_OFFSET);

    const lightAnchor = new TransformNode(`torchLightAnchor_${cfg.name}`, scene);
    lightAnchor.parent = holder;
    lightAnchor.position.copyFrom(LIGHT_LOCAL_OFFSET);

    // Compute world position for PointLight (PointLight inherits parent transform)
    const light = new PointLight(
      `${cfg.name}_light`,
      Vector3.Zero(),
      scene,
    );
    light.parent = lightAnchor;
    light.diffuse = new Color3(1.0, 0.62, 0.26);
    light.specular = new Color3(1.0, 0.74, 0.42);
    light.intensity = cfg.lightIntensity;
    light.range = cfg.lightRange;

    // Compute exact world position of the burning torch crown for the particle emitter
    holder.computeWorldMatrix(true);
    const flameWorldPos = Vector3.TransformCoordinates(
      FLAME_LOCAL_OFFSET,
      holder.getWorldMatrix(),
    );

    // Lightweight rising fire wisps & ember sparks from the burning stick tip
    const ps = new ParticleSystem(`${cfg.name}_embers`, 36, scene);
    ps.particleTexture = sparkTex;
    ps.emitter = flameWorldPos;
    ps.minEmitBox = new Vector3(-0.035, 0.03, -0.035);
    ps.maxEmitBox = new Vector3(0.035, 0.14, 0.035);

    ps.color1 = new Color4(1.0, 0.85, 0.35, 0.95);
    ps.color2 = new Color4(1.0, 0.45, 0.08, 0.85);
    ps.colorDead = new Color4(0.65, 0.12, 0.02, 0.0);

    ps.minSize = 0.025;
    ps.maxSize = 0.075;
    ps.minLifeTime = 0.35;
    ps.maxLifeTime = 0.85;
    ps.emitRate = 24;
    ps.blendMode = ParticleSystem.BLENDMODE_ADD;

    ps.gravity = new Vector3(0, 0.65, 0);
    ps.direction1 = new Vector3(-0.18, 0.55, -0.18);
    ps.direction2 = new Vector3(0.18, 1.05, 0.18);
    ps.minEmitPower = 0.25;
    ps.maxEmitPower = 0.55;
    ps.updateSpeed = 0.016;
    ps.start();

    runtimes.push({
      flamePivot,
      light,
      baseIntensity: cfg.lightIntensity,
      phase: cfg.phase,
      particles: ps,
    });

    return { cfg, holder, flamePivot };
  });

  void (async () => {
    try {
      const [torchContainer, flameContainer] = await Promise.all([
        LoadAssetContainerAsync("/models/dungeon_torch.glb", scene),
        LoadAssetContainerAsync("/models/dungeon_torch_flame.glb", scene),
      ]);

      if (disposed || scene.isDisposed) {
        torchContainer.dispose();
        flameContainer.dispose();
        return;
      }

      for (const container of [torchContainer, flameContainer]) {
        for (const mat of container.materials) {
          if ("maxSimultaneousLights" in mat) {
            (mat as { maxSimultaneousLights: number }).maxSimultaneousLights = 8;
          }
        }
      }

      // Make flame materials self-lit so the sculpted fire glows vividly regardless of shadows
      for (const mat of flameContainer.materials) {
        if ("unlit" in mat) {
          (mat as { unlit: boolean }).unlit = true;
        }
      }

      holders.forEach(({ cfg, holder, flamePivot }) => {
        const torchInst = torchContainer.instantiateModelsToScene(
          (n) => `torch_${cfg.name}_${n}`,
          false,
        );
        for (const root of torchInst.rootNodes) {
          root.parent = holder;
        }

        const flameInst = flameContainer.instantiateModelsToScene(
          (n) => `flame_${cfg.name}_${n}`,
          false,
        );
        for (const root of flameInst.rootNodes) {
          root.parent = flamePivot;
        }
      });
    } catch (err) {
      console.error("Failed to load Sculta torch models:", err);
    }
  })();

  const update = (elapsed: number) => {
    if (disposed) {
      return;
    }

    for (const t of runtimes) {
      const p = t.phase;
      const flickerFast = Math.sin(elapsed * 12.5 + p * 2.1);
      const flickerMed = Math.sin(elapsed * 7.2 + p);
      const flickerSlow = Math.sin(elapsed * 3.8 + p * 1.4);

      // Lively organic flame height, width breath, draft sway, and twist
      const scaleY = 1.0 + flickerFast * 0.10 + flickerMed * 0.08;
      const scaleXZ = 1.0 - flickerFast * 0.05 + flickerSlow * 0.06;
      t.flamePivot.scaling.set(scaleXZ, scaleY, scaleXZ);
      t.flamePivot.rotation.z = flickerMed * 0.09 + flickerFast * 0.04;
      t.flamePivot.rotation.x = flickerSlow * 0.07;
      t.flamePivot.rotation.y = elapsed * 1.15 + p;

      // Sync PointLight intensity to the flame pulse
      const lightWave = flickerMed * 0.06 + flickerFast * 0.035;
      t.light.intensity = t.baseIntensity * (1 + lightWave);
    }
  };

  const dispose = () => {
    disposed = true;
    for (const t of runtimes) {
      t.particles.stop();
      t.particles.dispose();
      t.light.dispose();
    }
    runtimes.length = 0;
    sparkTex.dispose();
    torchesRoot.dispose();
  };

  return { update, dispose };
}
