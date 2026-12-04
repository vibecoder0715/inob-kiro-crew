// VRM 0.x / 1.0 scanning and .vrma clips (Requirement 14).
import type { ManifestAction, ManifestMouth, MouthShape } from "@inob/core";
import { readGlbJson, animationDurations, type GltfJson } from "./glb-json.js";
import { readGltfDocument, scanDocument } from "./scan-glb.js";
import type { ModelScan } from "./manifest-core.js";

/** VRM 0.x preset names -> VRM 1.0 expression names (14.2). */
export const VRM0_TO_VRM1: Record<string, string> = {
  a: "aa", i: "ih", u: "ou", e: "ee", o: "oh",
  joy: "happy", angry: "angry", sorrow: "sad", fun: "relaxed", surprised: "surprised",
  blink: "blink", blink_l: "blinkLeft", blink_r: "blinkRight",
  lookup: "lookUp", lookdown: "lookDown", lookleft: "lookLeft", lookright: "lookRight",
  neutral: "neutral",
};

interface Vrm1 { expressions?: { preset?: Record<string, unknown>; custom?: Record<string, unknown> }; humanoid?: { humanBones?: Record<string, unknown> } }
interface Vrm0 {
  blendShapeMaster?: { blendShapeGroups?: { name?: string; presetName?: string }[] };
  humanoid?: { humanBones?: { bone?: string }[] };
}

export function vrmInfo(json: GltfJson): { version: "1.0" | "0.x" | null; expressions: string[]; bones: string[] } {
  const ext = json.extensions ?? {};
  const v1 = ext["VRMC_vrm"] as Vrm1 | undefined;
  if (v1) {
    const expressions = [...Object.keys(v1.expressions?.preset ?? {}), ...Object.keys(v1.expressions?.custom ?? {})];
    const bones = Object.keys(v1.humanoid?.humanBones ?? {});
    return { version: "1.0", expressions, bones };
  }
  const v0 = ext["VRM"] as Vrm0 | undefined;
  if (v0) {
    const expressions: string[] = [];
    for (const g of v0.blendShapeMaster?.blendShapeGroups ?? []) {
      const preset = (g.presetName ?? "").toLowerCase();
      if (preset && preset !== "unknown" && VRM0_TO_VRM1[preset]) expressions.push(VRM0_TO_VRM1[preset]!);
      else if (g.name) expressions.push(g.name);
    }
    const bones = (v0.humanoid?.humanBones ?? []).map((b) => b.bone).filter((b): b is string => typeof b === "string");
    return { version: "0.x", expressions, bones };
  }
  return { version: null, expressions: [], bones: [] };
}

export async function scanVrm(bytes: Uint8Array): Promise<ModelScan> {
  const json = readGlbJson(bytes);
  const info = vrmInfo(json);
  const base = scanDocument(await readGltfDocument(bytes));   // 14.7: same Part rules as GLB
  if (!info.version) {
    return { ...base, warnings: [...base.warnings, "no VRMC_vrm or VRM extension: scanned as GLB, VRM features missing"] }; // 14.6
  }
  const expressions = [...new Set([...info.expressions])];
  const mouth: ManifestMouth[] = (["aa", "ih", "ou"] as MouthShape[]).filter((s) => expressions.includes(s)).map((s) => ({ shape: s, meshes: [] }));
  return { actions: base.actions, parts: base.parts, expressions, bones: info.bones, mouth, warnings: base.warnings };
}

/** One .vrma file -> one Action named after the file (14.5). */
export function scanVrma(fileName: string, relPath: string, bytes: Uint8Array): ManifestAction {
  const json = readGlbJson(bytes);
  const seconds = Math.max(0, ...animationDurations(json).map((a) => a.seconds));
  const name = fileName.replace(/\.vrma$/i, "");
  return { name, source: "vrma", duration_ms: Math.round(seconds * 1000), file: relPath };
}
