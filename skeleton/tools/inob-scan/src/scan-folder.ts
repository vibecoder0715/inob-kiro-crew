// Node scanner. One object folder -> Manifest (written as manifest.json next to object.yaml), and
// scanObjectsDir(): every object folder under /objects, rescanned only when its files changed.
import { readFile, writeFile, readdir, stat, lstat } from "node:fs/promises";
import path from "node:path";
import { parseObjectYaml, parseManifest, objectId, type Manifest, type ModelType, type ObjectConfig, type ManifestAction } from "@inob/core";
import { sha256 } from "./hash.js";
import { scanGlb } from "./scan-glb.js";
import { scanVrm, scanVrma } from "./scan-vrm.js";
import { scanSpriteJson } from "./sprite-core.js";
import { addProcedural } from "./procedural.js";
import { buildManifest, serializeManifest, SCANNER_VERSION, type ModelScan } from "./manifest-core.js";
import { resolveInside, isSafeRelPath, toPosix } from "./paths.js";
import type { FileEntry } from "./checks.js";
export { toPosix };
export const SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".kiro", "coverage", ".vite", ".cache", "fixtures"]);
/** Folder names under /objects that are never loaded as objects. */
export const RESERVED_OBJECT_DIRS = new Set(["sample"]);
export function modelTypeOf(model: string): ModelType | null {
  if (/\.glb$/i.test(model)) return "glb";
  if (/\.vrm$/i.test(model)) return "vrm";
  if (/\.json$/i.test(model)) return "sprite";
  return null;
}
/** Every file in a folder (recursive), as posix paths relative to it. Symlinks are listed, not followed. */
export async function listFiles(dir: string, rel = ""): Promise<(FileEntry & { symlink: boolean })[]> {
  const out: (FileEntry & { symlink: boolean })[] = [];
  for (const ent of await readdir(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    const full = path.join(dir, r);
    if (ent.isSymbolicLink()) { out.push({ path: r, size: 0, symlink: true }); continue; }
    if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) out.push(...await listFiles(dir, r)); continue; }
    if (ent.isFile()) out.push({ path: r, size: (await stat(full)).size, symlink: false });
  }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}
/** Every folder below `root` that holds an object.yaml. Object folders are not searched further. */
export async function findObjectFolders(root: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string) => {
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.isFile() && e.name === "object.yaml")) { out.push(dir); return; }
    for (const e of entries) {
      if (e.isDirectory() && !SKIP_DIRS.has(e.name) && !e.name.startsWith(".") && !RESERVED_OBJECT_DIRS.has(e.name)) await walk(path.join(dir, e.name));
    }
  };
  await walk(path.resolve(root));
  return out.sort();
}
export interface ScanResult {
  folder: string;
  config: ObjectConfig;
  manifest: Manifest;
  json: string;
  /** written/unchanged: manifest.json on disk; cached: reused without parsing the model; memory: not written. */
  status: "written" | "unchanged" | "cached" | "memory" | "stale" | "missing" | "ok";
}
export class ScanError extends Error {
  constructor(public folder: string, public file: string, message: string, public code = "E_SCAN") { super(message); }
}
// sha256 per file, memoized by size + mtime so rescans of unchanged folders are cheap.
const hashMemo = new Map<string, { size: number; mtime: number; hash: string }>();
async function hashFile(abs: string): Promise<string> {
  const st = await stat(abs);
  const m = hashMemo.get(abs);
  if (m && m.size === st.size && m.mtime === st.mtimeMs) return m.hash;
  const hash = sha256(new Uint8Array(await readFile(abs)));
  hashMemo.set(abs, { size: st.size, mtime: st.mtimeMs, hash });
  return hash;
}
/** Resolve a file named by object.yaml inside the folder, or throw a ScanError. */
async function inside(folder: string, rel: string, what: string): Promise<string> {
  if (!isSafeRelPath(rel)) throw new ScanError(folder, rel, `${what} ${rel} is outside the object folder; every file must live inside it`, "E_PATH_ESCAPE");
  const abs = await resolveInside(folder, rel);
  if (!abs) throw new ScanError(folder, rel, `cannot read ${what} ${rel}: missing, not a file, or a link that leaves the object folder`, "E_FILE_MISSING");
  return abs;
}
async function listVrma(folder: string): Promise<string[]> {
  const dir = path.join(folder, "animations");
  try {
    if (!(await lstat(dir)).isDirectory()) return [];
  } catch { return []; }
  return (await readdir(dir)).filter((n) => /\.vrma$/i.test(n)).sort().map((n) => `animations/${n}`);
}
/** Source file hashes of a folder: the model, VRM clips, and the sprite image. */
async function sourceHashes(folder: string, cfg: ObjectConfig, type: ModelType): Promise<{ hashes: Record<string, string>; modelAbs: string; vrmas: string[]; spriteImage?: string }> {
  const modelRel = toPosix(path.normalize(cfg.model));
  const modelAbs = await inside(folder, cfg.model, "model");
  const hashes: Record<string, string> = { [modelRel]: await hashFile(modelAbs) };
  const vrmas: string[] = [];
  let spriteImage: string | undefined;
  if (type === "vrm") {
    for (const v of await listVrma(folder)) {
      const abs = await resolveInside(folder, v);
      if (!abs) continue;                         // a link leaving the folder is ignored
      hashes[v] = await hashFile(abs);
      vrmas.push(v);
    }
  } else if (type === "sprite") {
    let s;
    try { s = scanSpriteJson(JSON.parse(await readFile(modelAbs, "utf8"))); } catch (e) {
      throw new ScanError(folder, modelRel, `cannot scan ${modelRel}: ${(e as Error).message}`);
    }
    spriteImage = toPosix(path.normalize(path.join(path.dirname(cfg.model), s.image)));
    hashes[spriteImage] = await hashFile(await inside(folder, spriteImage, "sprite image (meta.image)"));
  }
  return { hashes, modelAbs, vrmas, ...(spriteImage ? { spriteImage } : {}) };
}
async function scanModel(folder: string, cfg: ObjectConfig, type: ModelType, src: Awaited<ReturnType<typeof sourceHashes>>): Promise<ModelScan> {
  const modelRel = toPosix(path.normalize(cfg.model));
  const bytes = new Uint8Array(await readFile(src.modelAbs));
  try {
    if (type === "glb") return await scanGlb(bytes);
    if (type === "vrm") {
      const scan = await scanVrm(bytes);
      const names = new Set(scan.actions.map((a) => a.name));
      const extra: ManifestAction[] = [];
      for (const v of src.vrmas) {
        const abs = await resolveInside(folder, v);
        if (!abs) continue;
        const act = scanVrma(path.basename(v), v, new Uint8Array(await readFile(abs)));
        if (names.has(act.name)) { (scan.warnings ??= []).push(`duplicate clip "${act.name}" ignored`); continue; }
        names.add(act.name);
        extra.push(act);
      }
      return { ...scan, actions: [...scan.actions, ...extra] };
    }
    const s = scanSpriteJson(JSON.parse(new TextDecoder().decode(bytes)));
    return { actions: s.actions, mouth: s.mouth, warnings: s.warnings };
  } catch (e) {
    throw new ScanError(folder, modelRel, `cannot scan ${modelRel}: ${(e as Error).message}`);
  }
}
const sameHashes = (a: Record<string, string>, b: Record<string, string>) => {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
};
/**
 * Reuse a stored manifest when its source hashes, scanner version, and id still match. The
 * config-dependent parts (procedural actions, sounds, voice ref) are rebuilt, so the result is
 * byte-identical to a fresh scan without parsing the model again.
 */
function reuse(existing: string | null, id: string, cfg: ObjectConfig, hashes: Record<string, string>, extras: { sounds: string[]; has_voice_ref: boolean }): Manifest | null {
  if (!existing) return null;
  const parsed = parseManifest(existing);
  if (!parsed.ok) return null;
  const m = parsed.value;
  if (m.scanner_version !== SCANNER_VERSION || m.object_id !== id || !sameHashes(m.source_hashes, hashes)) return null;
  const real = m.actions.filter((a) => a.source !== "procedural");
  return { ...m, actions: addProcedural(real, cfg.procedural), sounds: [...new Set(extras.sounds)], has_voice_ref: extras.has_voice_ref };
}
export interface ScanFolderOptions {
  /** Compare with the stored manifest.json and write nothing. */
  check?: boolean;
  /** Write manifest.json when it changed (default true). false = keep the manifest in memory only. */
  write?: boolean;
  /** Parsed config (skips reading object.yaml again). */
  config?: ObjectConfig;
}
/** Scan one object folder. */
export async function scanFolder(folder: string, opts: ScanFolderOptions = {}): Promise<ScanResult> {
  let cfg = opts.config;
  if (!cfg) {
    const parsed = parseObjectYaml(await readFile(path.join(folder, "object.yaml"), "utf8"));
    if (!parsed.ok) throw new ScanError(folder, "object.yaml", parsed.errors.map((e) => `${e.path || "-"}${e.line ? ` (line ${e.line})` : ""} ${e.message}`).join("; "), "E_SCHEMA");
    cfg = parsed.value;
  }
  const type = modelTypeOf(cfg.model);
  if (!type) throw new ScanError(folder, "object.yaml", `model must end in .glb, .vrm, or .json (got ${cfg.model})`, "E_MODEL_EXT");
  const id = objectId(cfg, path.basename(folder));
  const src = await sourceHashes(folder, cfg, type);
  const files = await listFiles(folder);
  const sounds = files.filter((f) => !f.symlink && f.path.startsWith("sounds/") && /\.(ogg|mp3|wav)$/i.test(f.path)).map((f) => f.path);
  const has_voice_ref = !!(cfg.voice && cfg.voice !== "none" && cfg.voice.ref_audio) || files.some((f) => f.path === "voice/ref.wav");
  const target = path.join(folder, "manifest.json");
  let existing: string | null = null;
  try { existing = (await readFile(target, "utf8")).replace(/\r\n/g, "\n"); } catch { /* missing */ }
  const cached = reuse(existing, id, cfg, src.hashes, { sounds, has_voice_ref });
  const manifest = cached ?? buildManifest(id, type, await scanModel(folder, cfg, type, src), src.hashes, cfg, { sounds, has_voice_ref });
  const json = serializeManifest(manifest);
  if (opts.check) return { folder, config: cfg, manifest, json, status: existing === null ? "missing" : existing === json ? "ok" : "stale" };
  if (opts.write === false) return { folder, config: cfg, manifest, json, status: "memory" };
  if (existing === json) return { folder, config: cfg, manifest, json, status: cached ? "cached" : "unchanged" };
  await writeFile(target, json, "utf8");
  return { folder, config: cfg, manifest, json, status: "written" };
}
export interface ScannedObject extends ScanResult { id: string; dirName: string }
export interface ObjectsDirScan {
  dir: string;
  objects: ScannedObject[];
  errors: ScanError[];
  /** Folders skipped because they have no object.yaml (for example /objects/sample). */
  skipped: string[];
}
export interface ScanObjectsDirOptions {
  /** Write manifest.json into each folder when it changed (default true). */
  writeManifest?: boolean;
  log?: (line: string) => void;
}
/**
 * Scan every immediate subfolder of `objectsDir` that holds an object.yaml. `sample/` and folders
 * starting with "." or "_" are skipped. A missing `objectsDir` gives an empty result, not an error.
 * One broken folder never stops the others.
 */
export async function scanObjectsDir(objectsDir: string, opts: ScanObjectsDirOptions = {}): Promise<ObjectsDirScan> {
  const dir = path.resolve(objectsDir);
  const log = opts.log ?? (() => {});
  const out: ObjectsDirScan = { dir, objects: [], errors: [], skipped: [] };
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  const ids = new Map<string, string>();
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!e.isDirectory() || e.name.startsWith(".") || e.name.startsWith("_") || SKIP_DIRS.has(e.name)) continue;
    const folder = path.join(dir, e.name);
    if (RESERVED_OBJECT_DIRS.has(e.name)) { out.skipped.push(e.name); continue; }
    try {
      if (!(await stat(path.join(folder, "object.yaml"))).isFile()) throw new Error("not a file");
    } catch { out.skipped.push(e.name); continue; }
    try {
      const r = await scanFolder(folder, { write: opts.writeManifest ?? true });
      const id = r.manifest.object_id;
      const prev = ids.get(id);
      if (prev) throw new ScanError(folder, "object.yaml", `id "${id}" is already used by objects/${prev}; give one of them a different id`, "E_DUPLICATE_ID");
      ids.set(id, e.name);
      out.objects.push({ ...r, id, dirName: e.name });
      log(`${r.status.padEnd(9)} objects/${e.name} (${id}, ${r.manifest.model_type}, ${r.manifest.actions.length} actions)`);
    } catch (err) {
      const se = err instanceof ScanError ? err : new ScanError(folder, "", String((err as Error)?.message ?? err));
      out.errors.push(se);
      log(`error     objects/${e.name}${se.file ? `/${se.file}` : ""}: ${se.message}`);
    }
  }
  return out;
}
