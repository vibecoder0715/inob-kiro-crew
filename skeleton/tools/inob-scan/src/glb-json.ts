// Pure GLB container reader: returns the glTF JSON chunk. No Node built-ins (browser-safe).
export interface GltfJson {
  asset?: { version?: string };
  extensionsUsed?: string[];
  extensions?: Record<string, unknown>;
  animations?: { name?: string; samplers?: { input: number }[] }[];
  accessors?: { max?: number[] }[];
  nodes?: { name?: string; mesh?: number }[];
  meshes?: { name?: string; extras?: { targetNames?: string[] } }[];
  [k: string]: unknown;
}

const GLB_MAGIC = 0x46546c67; // "glTF"
const CHUNK_JSON = 0x4e4f534a; // "JSON"

export function readGlbJson(bytes: Uint8Array): GltfJson {
  if (bytes.byteLength < 20) throw new Error("file is too small to be a GLB");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== GLB_MAGIC) throw new Error("not a GLB file (bad magic)");
  const version = view.getUint32(4, true);
  if (version !== 2) throw new Error(`unsupported GLB version ${version}`);
  const chunkLen = view.getUint32(12, true);
  const chunkType = view.getUint32(16, true);
  if (chunkType !== CHUNK_JSON) throw new Error("GLB first chunk is not JSON");
  if (20 + chunkLen > bytes.byteLength) throw new Error("GLB JSON chunk is truncated");
  const text = new TextDecoder().decode(bytes.subarray(20, 20 + chunkLen));
  return JSON.parse(text) as GltfJson;
}

/** Longest sampler input (seconds) of each animation, from accessor.max (required by the glTF spec). */
export function animationDurations(json: GltfJson): { name: string; seconds: number }[] {
  return (json.animations ?? []).map((a, i) => {
    let max = 0;
    for (const s of a.samplers ?? []) {
      const m = json.accessors?.[s.input]?.max?.[0];
      if (typeof m === "number" && Number.isFinite(m)) max = Math.max(max, m);
    }
    return { name: a.name || `animation_${i}`, seconds: max };
  });
}
