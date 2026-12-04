export type ModelType = "glb" | "vrm" | "sprite";
export type ActionSource = "clip" | "vrma" | "sprite-tag" | "procedural";

export interface ManifestAction {
  name: string;
  source: ActionSource;
  duration_ms: number;
  loop?: boolean;
  from?: number;        // sprite-tag first frame
  to?: number;          // sprite-tag last frame
  direction?: "forward" | "reverse" | "pingpong";
  file?: string;        // vrma: relative path of the clip file
}
export interface ManifestPart { name: string; kind: "mesh" | "node"; }

export type MouthShape = "aa" | "ih" | "ou";
/**
 * One Lip_Sync source per shape.
 *  - GLB (13.7): shape = morph target name, meshes = every mesh that holds it.
 *  - VRM (14.4): shape = VRM expression name, meshes = [] (driven by the expression manager).
 *  - Sprite (15.3): shape = "open", meshes = [], action = "mouth_open" | "talk".
 */
export interface ManifestMouth {
  shape: MouthShape | "open";
  meshes: string[];   // sorted
  action?: string;
}

export interface Manifest {
  manifest_version: 1;
  scanner_version: string;
  object_id: string;
  model_type: ModelType;
  source_hashes: Record<string, string>; // relative path -> sha256
  actions: ManifestAction[];
  expressions: string[];
  parts: ManifestPart[];
  bones: string[];
  mouth: ManifestMouth[];
  sounds: string[];       // sound file relative paths found
  has_voice_ref: boolean;
  warnings: string[];
}

export const mouthShapes = (m: Manifest): string[] => m.mouth.map((e) => e.shape);
export const MANIFEST_VERSION = 1 as const;
