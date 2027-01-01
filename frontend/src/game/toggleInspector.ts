import type { Scene } from "@babylonjs/core/scene";

export interface InspectorHandle {
  dispose: () => void;
}

/**
 * Lazily loads Babylon.js 9 Inspector v2 on demand so the main gameplay bundle
 * stays fast and Inspector only loads when toggled via F1 or the Pause Menu.
 * Includes the Vite 8 tree-shaking side-effect guards needed by Inspector v2.
 */
export async function openBabylonInspector(
  scene: Scene,
): Promise<InspectorHandle> {
  await Promise.all([
    import("@babylonjs/core/Meshes/thinInstanceMesh"),
    import("@babylonjs/core/Materials/Textures/baseTexture.polynomial"),
    import("@babylonjs/core/Animations/animatable"),
    import("@babylonjs/core/Debug/debugLayer"),
  ]);

  const inspectorModule = await import("@babylonjs/inspector");
  const token = inspectorModule.ShowInspector(scene, {
    layoutMode: "overlay",
  });

  return {
    dispose: () => {
      token.dispose();
    },
  };
}
