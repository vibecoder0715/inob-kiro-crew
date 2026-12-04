// @inob/scan/browser: no Node built-ins in this import graph (Requirements 2.11, 96).
import { parseObjectYaml, type Manifest, type ObjectConfig } from "@inob/core";
import { scanSpriteJson } from "./sprite-core.js";
import { buildManifest, serializeManifest } from "./manifest-core.js";
import { runChecks, type FileEntry } from "./checks.js";
import { sha256Hex } from "./hash-web.js";
import type { Finding } from "./findings.js";

export { serializeManifest, buildManifest };
export { scanSpriteJson, UNSUPPORTED_SPRITE } from "./sprite-core.js";
export { runChecks, escapesFolder, isTextFilePath, type FileEntry } from "./checks.js";
export { formatLine, type Finding } from "./findings.js";
export { sha256Hex } from "./hash-web.js";

/** Scan an in-memory sprite sheet (e.g. a drawing turned into a 2D object). Same bytes as the Node scanner. */
export async function scanSpriteSheet(
  json: string | object, imageBytes: Uint8Array,
  o: { objectId: string; config?: ObjectConfig; jsonPath?: string },
): Promise<Manifest> {
  const text = typeof json === "string" ? json : JSON.stringify(json);
  const parsed: unknown = typeof json === "string" ? JSON.parse(json) : json;
  const scan = scanSpriteJson(parsed);
  const enc = new TextEncoder();
  const jsonPath = o.jsonPath ?? "model.json";
  const dir = jsonPath.includes("/") ? jsonPath.slice(0, jsonPath.lastIndexOf("/") + 1) : "";
  const hashes: Record<string, string> = {
    [jsonPath]: await sha256Hex(enc.encode(text)),
    [dir + scan.image]: await sha256Hex(imageBytes),
  };
  return buildManifest(o.objectId, "sprite", { actions: scan.actions, mouth: scan.mouth, warnings: scan.warnings }, hashes, o.config);
}

/** Same checks as the Asset_Validator, findings in the --json format (96.4–96.6). */
export function validateObject(config: ObjectConfig | string, manifest: Manifest, fileList: FileEntry[]): Finding[] {
  if (typeof config === "string") {
    const r = parseObjectYaml(config);
    if (!r.ok) {
      return r.errors.map((e): Finding => ({ severity: "error", file: "object.yaml", line: e.line ?? 0, column: e.column ?? 0, path: e.path, code: e.code, message: e.message }));
    }
    config = r.value;
  }
  return runChecks(config, manifest, fileList);
}
