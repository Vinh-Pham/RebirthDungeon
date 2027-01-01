import type { Camera } from "@babylonjs/core/Cameras/camera";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { Scene } from "@babylonjs/core/scene";

import { VIEWMODEL_CONFIG } from "@/game/schemas";

export interface ViewmodelPose {
  offsetX: number;
  offsetY: number;
  offsetZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
}

export interface FirstPersonSwordHandle {
  applyPose: (pose: ViewmodelPose) => void;
  setVisible: (visible: boolean) => void;
  dispose: () => void;
}

const VIEWMODEL_RENDERING_GROUP = 1;

/**
 * Loads the Sculta-modeled first-person armored right hand & medieval broadsword
 * (`fp_right_hand_broadsword.glb`) and attaches it to the active camera in a
 * dedicated depth-cleared rendering group so it never clips into walls or doors.
 */
export function createFirstPersonSword(
  scene: Scene,
  camera: Camera,
): FirstPersonSwordHandle {
  // Clear only depth before drawing the FPS viewmodel layer so the sword never clips walls
  scene.setRenderingAutoClearDepthStencil(
    VIEWMODEL_RENDERING_GROUP,
    true,
    false,
    false,
  );

  const anchor = new TransformNode("fpSwordAnchor", scene);
  anchor.parent = camera;
  anchor.position.set(
    VIEWMODEL_CONFIG.basePosition.x,
    VIEWMODEL_CONFIG.basePosition.y,
    VIEWMODEL_CONFIG.basePosition.z,
  );
  anchor.rotation.set(
    VIEWMODEL_CONFIG.baseRotation.x,
    VIEWMODEL_CONFIG.baseRotation.y,
    VIEWMODEL_CONFIG.baseRotation.z,
  );

  const animNode = new TransformNode("fpSwordAnimPivot", scene);
  animNode.parent = anchor;
  animNode.scaling.setAll(VIEWMODEL_CONFIG.scale);

  let disposed = false;
  let visible = true;

  void (async () => {
    try {
      const container = await LoadAssetContainerAsync(
        "/models/fp_right_hand_broadsword.glb",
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

      const inst = container.instantiateModelsToScene(
        (name) => `fp_sword_${name}`,
        false,
      );

      for (const root of inst.rootNodes) {
        root.parent = animNode;
        for (const mesh of root.getChildMeshes()) {
          mesh.renderingGroupId = VIEWMODEL_RENDERING_GROUP;
          mesh.isPickable = false;
          mesh.checkCollisions = false;
          mesh.alwaysSelectAsActiveMesh = true;
        }
      }

      anchor.setEnabled(visible);
    } catch (err) {
      console.error("Failed to load first-person broadsword model:", err);
    }
  })();

  const applyPose = (pose: ViewmodelPose) => {
    if (disposed) {
      return;
    }
    animNode.position.set(pose.offsetX, pose.offsetY, pose.offsetZ);
    animNode.rotation.set(pose.rotX, pose.rotY, pose.rotZ);
  };

  const setVisible = (nextVisible: boolean) => {
    visible = nextVisible;
    if (!disposed) {
      anchor.setEnabled(visible);
    }
  };

  const dispose = () => {
    disposed = true;
    anchor.dispose();
  };

  return { applyPose, setVisible, dispose };
}
