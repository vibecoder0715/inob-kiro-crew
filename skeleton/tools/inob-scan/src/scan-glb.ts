// GLB scanning with @gltf-transform/core (Requirement 13). No three.js, no browser.
import { WebIO, Logger, type Document } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { MeshoptDecoder } from "meshoptimizer";
import type { ManifestAction, ManifestMouth, ManifestPart, MouthShape } from "@inob/core";
import type { ModelScan } from "./manifest-core.js";

const MOUTH: readonly MouthShape[] = ["aa", "ih", "ou"];

export async function readGltfDocument(bytes: Uint8Array): Promise<Document> {
  // Standard extensions (WebP textures, quantized and meshopt-compressed geometry) read like any GLB.
  await MeshoptDecoder.ready;
  const io = new WebIO().setLogger(new Logger(Logger.Verbosity.ERROR))
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  return io.readBinary(bytes);
}

export async function scanGlb(bytes: Uint8Array): Promise<ModelScan> {
  const doc = await readGltfDocument(bytes);
  return scanDocument(doc);
}

export function scanDocument(doc: Document): ModelScan & { parts: ManifestPart[]; expressions: string[]; mouth: ManifestMouth[]; warnings: string[] } {
  const root = doc.getRoot();
  const warnings: string[] = [];

  // 13.2 / 13.5: clips, first wins on duplicate names
  const actions: ManifestAction[] = [];
  const seenAction = new Set<string>();
  root.listAnimations().forEach((anim, i) => {
    const name = anim.getName() || `animation_${i}`;
    if (seenAction.has(name)) { warnings.push(`duplicate clip "${name}" ignored`); return; }
    seenAction.add(name);
    let dur = 0;
    for (const s of anim.listSamplers()) {
      const input = s.getInput();
      if (input) dur = Math.max(dur, input.getMax([])[0] ?? 0);
    }
    actions.push({ name, source: "clip", duration_ms: Math.round(dur * 1000) });
  });

  // 13.3 / 13.5: named meshes, then named nodes holding a mesh
  const parts: ManifestPart[] = [];
  const seenPart = new Set<string>();
  const addPart = (name: string, kind: "mesh" | "node") => {
    if (!name) return;
    if (seenPart.has(name)) {
      if (kind === "mesh") warnings.push(`duplicate part "${name}" ignored`);
      return;
    }
    seenPart.add(name);
    parts.push({ name, kind });
  };
  for (const mesh of root.listMeshes()) addPart(mesh.getName(), "mesh");
  for (const node of root.listNodes()) if (node.getMesh()) addPart(node.getName(), "node");

  // 13.4 / 13.7: morph target names from extras.targetNames; mouth shapes with their meshes
  const expressions = new Set<string>();
  const mouthMeshes: Record<MouthShape, Set<string>> = { aa: new Set(), ih: new Set(), ou: new Set() };
  for (const mesh of root.listMeshes()) {
    // glTF stores names in mesh.extras.targetNames; gltf-transform also exposes them as target names.
    const extras = (mesh.getExtras() as { targetNames?: unknown })?.targetNames;
    const names = new Set<string>(Array.isArray(extras) ? extras.filter((x): x is string => typeof x === "string") : []);
    for (const prim of mesh.listPrimitives()) for (const t of prim.listTargets()) if (t.getName()) names.add(t.getName());
    if (names.size === 0) continue;
    const holder = root.listNodes().find((n) => n.getMesh() === mesh)?.getName() || mesh.getName();
    for (const n of names) {
      if (typeof n !== "string" || !n) continue;
      expressions.add(n);
      if ((MOUTH as readonly string[]).includes(n) && holder) mouthMeshes[n as MouthShape].add(holder);
    }
  }
  const mouth: ManifestMouth[] = MOUTH.filter((s) => mouthMeshes[s].size > 0).map((s) => ({ shape: s, meshes: [...mouthMeshes[s]].sort() }));
  return { actions, parts, expressions: [...expressions], mouth, warnings };
}
