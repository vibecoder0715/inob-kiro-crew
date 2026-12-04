import { z } from "zod";
import type { Manifest } from "./manifest-types.js";
import { ok, err, issue, type Result } from "../util/result.js";

const Action = z.object({
  name: z.string().min(1),
  source: z.enum(["clip", "vrma", "sprite-tag", "procedural"]),
  duration_ms: z.number().nonnegative(),
  loop: z.boolean().optional(),
  from: z.number().int().nonnegative().optional(),
  to: z.number().int().nonnegative().optional(),
  direction: z.enum(["forward", "reverse", "pingpong"]).optional(),
  file: z.string().optional(),
}).strict();

const Mouth = z.object({
  shape: z.enum(["aa", "ih", "ou", "open"]),
  meshes: z.array(z.string()),
  action: z.string().optional(),
}).strict();

export const ManifestSchema = z.object({
  manifest_version: z.literal(1),
  scanner_version: z.string(),
  object_id: z.string().min(1),
  model_type: z.enum(["glb", "vrm", "sprite"]),
  source_hashes: z.record(z.string(), z.string()),
  actions: z.array(Action).min(1, "manifest needs at least one action"),
  expressions: z.array(z.string()),
  parts: z.array(z.object({ name: z.string().min(1), kind: z.enum(["mesh", "node"]) }).strict()),
  bones: z.array(z.string()),
  mouth: z.array(Mouth),
  sounds: z.array(z.string()),
  has_voice_ref: z.boolean(),
  warnings: z.array(z.string()),
}).strict();

/** Parse manifest JSON (string or already-parsed value). Rejects any manifest_version other than 1. */
export function parseManifest(json: unknown): Result<Manifest> {
  let value = json;
  if (typeof json === "string") {
    try { value = JSON.parse(json); } catch (e) {
      return err([issue("E_MANIFEST_JSON", `manifest.json is not valid JSON: ${(e as Error).message}`)]);
    }
  }
  const parsed = ManifestSchema.safeParse(value);
  if (!parsed.success) {
    return err(parsed.error.issues.map((zi) => issue("E_MANIFEST", zi.message, zi.path.join("."))));
  }
  return ok(parsed.data as Manifest);
}
