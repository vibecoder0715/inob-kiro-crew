// Pure manifest assembly + canonical serialization. No Node built-ins (shared by Node and browser).
import { MANIFEST_VERSION, type Manifest, type ManifestAction, type ManifestMouth, type ManifestPart, type ModelType, type ObjectConfig } from "@inob/core";
import { addProcedural } from "./procedural.js";

export const SCANNER_VERSION = "0.1.0";

export interface ModelScan {
  actions: ManifestAction[];
  parts?: ManifestPart[];
  expressions?: string[];
  bones?: string[];
  mouth?: ManifestMouth[];
  warnings?: string[];
}

export interface FolderExtras {
  sounds?: string[];
  has_voice_ref?: boolean;
}

export function buildManifest(
  objectId: string, modelType: ModelType, scan: ModelScan, hashes: Record<string, string>,
  config?: ObjectConfig, extras: FolderExtras = {},
): Manifest {
  return {
    manifest_version: MANIFEST_VERSION,
    scanner_version: SCANNER_VERSION,
    object_id: objectId,
    model_type: modelType,
    source_hashes: { ...hashes },
    actions: addProcedural(scan.actions, config?.procedural ?? false),
    expressions: [...new Set(scan.expressions ?? [])],
    parts: scan.parts ?? [],
    bones: [...new Set(scan.bones ?? [])],
    mouth: scan.mouth ?? [],
    sounds: [...new Set(extras.sounds ?? [])],
    has_voice_ref: extras.has_voice_ref ?? false,
    warnings: [...(scan.warnings ?? [])],
  };
}

/** Canonical JSON: sorted keys, sorted lists, 2-space indent, trailing newline (16.2). */
export function serializeManifest(m: Manifest): string {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const sorted = sortDeep({
    ...m,
    actions: [...m.actions].sort((a, b) => cmp(a.name, b.name)),
    expressions: [...m.expressions].sort(cmp),
    parts: [...m.parts].sort((a, b) => cmp(a.name, b.name)),
    bones: [...m.bones].sort(cmp),
    mouth: m.mouth.map((e) => ({ ...e, meshes: [...e.meshes].sort(cmp) })).sort((a, b) => cmp(a.shape, b.shape)),
    sounds: [...m.sounds].sort(cmp),
    warnings: [...m.warnings].sort(cmp),
  });
  return JSON.stringify(sorted, null, 2) + "\n";
}

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => [k, sortDeep(o[k])]));
  }
  return v;
}
