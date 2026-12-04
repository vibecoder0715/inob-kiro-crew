// @inob/adapters/render
import type { Manifest } from "@inob/core";
import type { RenderAdapter } from "./render-adapter.js";
import { GlbRenderer } from "./glb-renderer.js";
import { VrmRenderer } from "./vrm-renderer.js";
import { SpriteRenderer } from "./sprite-renderer.js";

export * from "./render-adapter.js";
export { GlbRenderer } from "./glb-renderer.js";
export { VrmRenderer } from "./vrm-renderer.js";
export { SpriteRenderer } from "./sprite-renderer.js";
export {
  createStage, LIGHTING_PRESETS, easeFactor,
  type Stage, type StageOptions, type StageClick, type LightingPreset, type Vec3, type StageMoveOptions,
} from "./stage.js";
export * from "./procedural-animator.js";
export * from "./geometry.js";
export * from "./sprite-frames.js";

/** One renderer per model type (Requirement 40). */
export function createRenderer(modelType: Manifest["model_type"]): RenderAdapter {
  switch (modelType) {
    case "vrm": return new VrmRenderer();
    case "sprite": return new SpriteRenderer();
    default: return new GlbRenderer();
  }
}
