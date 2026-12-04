// Render adapter interface (Requirement 40). One adapter instance per object.
import type { Manifest } from "@inob/core";
import type * as THREE from "three";
import type { Container } from "pixi.js";

export interface PlayOptions { loop?: boolean | undefined; hold?: boolean | undefined }

/** Rectangle in Stage_Pixels: CSS pixels, origin at the top-left of the stage element. */
export interface StageRect { x: number; y: number; w: number; h: number }

/** What the stage gives each renderer. */
export interface StageContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Shared PixiJS layer for 2D objects (null until the 2D layer is ready, or when PixiJS is not used). */
  layer2d: Container | null;
  size(): { w: number; h: number };
  reducedMotion(): boolean;
}

export interface LoadOptions {
  stage?: StageContext;
  /** Maps a path relative to the object folder to a fetchable URL. */
  resolve?: (rel: string) => string;
}

export interface DetachOptions { slot?: number; instant?: boolean }
export interface PickResult {
  hit: boolean;
  part: string | null;
  /** 3D: distance from the camera to the nearest hit point (world units). */
  distance?: number;
}

export interface RenderAdapter {
  load(folderUrl: string, manifest: Manifest, opts?: LoadOptions): Promise<void>;
  /** Unknown names fall back to the idle action with a warning (40.3). */
  play(action: string, opts?: PlayOptions): void;
  setExpression(name: string, weight: number): void;
  /** shape: "aa" | "ih" | "ou" (VRM expressions / GLB morphs) or "open" (sprite). */
  setMouth(shape: string, weight: number): void;
  highlight(part: string, on: boolean): void;
  clearHighlights(): void;
  getParts(): string[];
  /** x, y in Stage_Pixels for every renderer type. */
  pick(x: number, y: number): PickResult;
  setOpacity(value: number): void;
  getScreenBounds(): StageRect | null;
  /** Place the object in its stage slot: center in Stage_Pixels and a size hint. */
  place(slot: StageRect): void;
  update(dt: number): void;
  dispose(): void;
  /** "2d" renderers draw over the 3D scene (default "3d"). */
  readonly layer?: "2d" | "3d";
  /** 2D draw order (higher = in front). */
  zOrder?(): number;

  // optional Part methods
  detach?(part: string, opts?: DetachOptions): void;
  attach?(part: string): void;
  isDetached?(part: string): boolean;
  setPartOpacity?(part: string, value: number): void;
  /** One part's on-screen rectangle in Stage_Pixels, or null when unknown or off-screen. */
  getPartScreenBounds?(part: string): StageRect | null;
  /** Turn the whole object around its vertical axis (radians). */
  setRotationY?(radians: number): void;
}

export type PartMotion = Required<Pick<RenderAdapter, "detach" | "attach" | "isDetached">>;
export const hasPartMotion = (r: RenderAdapter): r is RenderAdapter & PartMotion =>
  typeof r.detach === "function" && typeof r.attach === "function" && typeof r.isDetached === "function";

export const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

/** The model file key in source_hashes (.glb / .vrm / .json). */
export function manifestModelPath(m: Manifest): string {
  const keys = Object.keys(m.source_hashes);
  const ext = m.model_type === "sprite" ? /\.json$/i : m.model_type === "vrm" ? /\.vrm$/i : /\.glb$/i;
  return keys.find((k) => ext.test(k)) ?? keys[0] ?? (m.model_type === "sprite" ? "model.json" : `model.${m.model_type}`);
}
