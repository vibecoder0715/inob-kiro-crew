// Server-side object registry: scans /objects on startup (and on change), keeps each object's
// private config (api_key, base_url, voice reference paths) on the server, and answers the
// browser with sanitized data only. Every file access is confined to the object's own folder.
import { readFile, readdir, stat } from "node:fs/promises";
import { watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { effectiveAi, isPersonaPath, sanitizePublicConfig, type BrainEntryConfig, type Manifest, type ObjectConfig, type VoiceConfig } from "@inob/core";
import { scanObjectsDir, resolveInside, isSafeRelPath, isTextFilePath } from "@inob/scan";
import type { ObjectLoadError, PublicObjectMeta, PublicObjectSummary, VoiceOverrideWire } from "./types.js";
import { resolveSecret } from "./brain-chain.js";
export interface ServerObject {
  id: string;
  dirName: string;
  folder: string;
  config: ObjectConfig;
  manifest: Manifest;
  persona: string;
  /** Relative paths the browser may download: model, sprite image, .vrma clips, sounds. */
  assets: Set<string>;
}
/** Everything the server needs to synthesize this object's voice. Never sent to the browser. */
export interface ServerVoice {
  provider: VoiceConfig["provider"];
  base_url?: string | undefined;
  api_key?: string | undefined;
  /** Verified absolute path inside the object folder. */
  refAudioPath?: string | undefined;
  refText?: string | undefined;
  text_lang?: string | undefined;
  prompt_lang?: string | undefined;
  kokoro_voice?: string | undefined;
  voice_id?: string | undefined;
  model?: string | undefined;
  speed?: number | undefined;
}
export class VoiceRefError extends Error { constructor(message: string) { super(message); } }
export interface ObjectRegistryOptions {
  objectsDir: string;
  /** Optional extra object directories to merge into the same shared registry. */
  objectsDirs?: string[] | undefined;
  /** Write manifest.json into object folders (default true). */
  writeManifest?: boolean;
  /** Rescan when files under objectsDir change (default false). */
  watch?: boolean;
  log?: (line: string) => void;
}
export interface ObjectRegistry {
  readonly objectsDir: string;
  /** Resolves after the first scan. */
  ready(): Promise<void>;
  /** Rescan now. */
  refresh(): Promise<void>;
  listPublicObjects(): PublicObjectSummary[];
  getPublicObject(id: string): PublicObjectMeta | undefined;
  /** Absolute path of a downloadable asset, or null (object.yaml, voice refs, other folders, links out: never). */
  resolveObjectAsset(id: string, rel: string): Promise<string | null>;
  /** Server-only: brain chain with api_key and base_url. */
  getServerBrain(id: string): BrainEntryConfig[] | undefined;
  /** Server-only: voice with keys, URLs, and verified reference file paths. Throws VoiceRefError on a bad override. */
  getServerVoice(id: string, override?: VoiceOverrideWire): Promise<ServerVoice | undefined>;
  get(id: string): ServerObject | undefined;
  errors(): ObjectLoadError[];
  onChange(fn: () => void): () => void;
  close(): void;
}
const AUDIO = /\.(wav|mp3|ogg)$/i;
const MAX_PERSONA_BYTES = 64 * 1024;
async function readInside(folder: string, rel: string, max = MAX_PERSONA_BYTES): Promise<string | null> {
  const abs = await resolveInside(folder, rel);
  if (!abs) return null;
  if ((await stat(abs)).size > max) return null;
  return readFile(abs, "utf8");
}
export function createObjectRegistry(o: ObjectRegistryOptions): ObjectRegistry {
  const dirs = [...new Set([o.objectsDir, ...(o.objectsDirs ?? [])].map((d) => path.resolve(d)))];
  const dir = dirs[0]!;
  const log = o.log ?? (() => {});
  let objects = new Map<string, ServerObject>();
  let loadErrors: ObjectLoadError[] = [];
  const listeners = new Set<() => void>();
  let running: Promise<void> | null = null;
  let again = false;
  let watcher: FSWatcher | null = null;
  let poll: ReturnType<typeof setInterval> | null = null;
  let debounce: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  async function load(): Promise<void> {
    const t0 = Date.now();
    const next = new Map<string, ServerObject>();
    const errs: ObjectLoadError[] = [];
    for (const d of dirs) {
      const scan = await scanObjectsDir(d, { writeManifest: o.writeManifest ?? true, log });
      for (const e of scan.errors) errs.push({ folder: path.basename(e.folder), code: e.code, message: e.message });
      for (const s of scan.objects) {
        let persona = s.config.persona ?? "";
        if (persona && isPersonaPath(persona)) {
          const text = await readInside(s.folder, persona.trim());
          if (text === null) {
            errs.push({ folder: s.dirName, code: "W_PERSONA", message: `persona file ${persona.trim()} is missing, too large, or outside the folder` });
            persona = "";
          } else persona = text;
        }
        const assets = new Set<string>([
          ...Object.keys(s.manifest.source_hashes),
          ...s.manifest.sounds,
          ...Object.values(s.config.sounds ?? {}).filter((p) => isSafeRelPath(p) && AUDIO.test(p)).map((p) => p.replace(/\\/g, "/").replace(/^\.\//, "")),
        ]);
        next.set(s.id, { id: s.id, dirName: s.dirName, folder: s.folder, config: s.config, manifest: s.manifest, persona, assets });
      }
    }
    objects = next;
    loadErrors = errs;
    log(`[inob] ${next.size} object(s) from ${dirs.join(", ")}${errs.length ? `, ${errs.length} problem(s)` : ""} in ${Date.now() - t0} ms`);
    for (const e of errs) log(`[inob]   ${e.folder}: ${e.code} ${e.message}`);
  }
  async function refresh(): Promise<void> {
    if (running) { again = true; return running; }
    running = (async () => {
      try {
        do { again = false; await load(); } while (again && !closed);
      } finally { running = null; }
      for (const fn of [...listeners]) { try { fn(); } catch (e) { log(`[inob] change listener failed: ${String(e)}`); } }
    })();
    return running;
  }
  const first = refresh();
  const schedule = () => {
    if (closed) return;
    if (debounce) clearTimeout(debounce);
    debounce = setTimeout(() => { debounce = null; void refresh(); }, 250);
  };
  if (o.watch) {
    try {
      watcher = watch(dir, { recursive: true }, (_ev, file) => {
        const f = String(file ?? "");
        if (/(^|[\\/])manifest\.json$/.test(f)) return;          // our own writes
        schedule();
      });
      watcher.on("error", () => { watcher?.close(); watcher = null; startPolling(); });
    } catch { startPolling(); }
  }
  function startPolling(): void {
    let sig = "";
    poll = setInterval(async () => {
      try {
        const names = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
        const stamps = await Promise.all(names.map(async (n) => { try { return `${n}:${(await stat(path.join(dir, n, "object.yaml"))).mtimeMs}`; } catch { return n; } }));
        const s = stamps.join("|");
        if (sig && s !== sig) schedule();
        sig = s;
      } catch { /* objectsDir not there yet */ }
    }, 2000);
    poll.unref?.();
  }
  const summary = (s: ServerObject): PublicObjectSummary => ({
    id: s.id, name: s.config.name, tags: s.config.tags ?? [], folder: s.dirName, model_type: s.manifest.model_type,
    has_ai: effectiveAi(s.config).enabled,
    voice_provider: s.config.voice === undefined ? "webspeech" : s.config.voice === "none" ? "none" : s.config.voice.provider,
  });
  return {
    objectsDir: dir,
    ready: () => first,
    refresh,
    listPublicObjects: () => [...objects.values()].map(summary),
    getPublicObject(id) {
      const s = objects.get(id);
      if (!s) return undefined;
      return { id: s.id, folder: s.dirName, config: sanitizePublicConfig(s.config), manifest: s.manifest, persona: s.persona };
    },
    async resolveObjectAsset(id, rel) {
      const s = objects.get(id);
      if (!s || !isSafeRelPath(rel)) return null;
      const norm = rel.replace(/\\/g, "/").replace(/^\.\//, "");
      if (!s.assets.has(norm)) return null;
      return resolveInside(s.folder, norm);
    },
    getServerBrain: (id) => objects.get(id)?.config.brain,
    async getServerVoice(id, override) {
      const s = objects.get(id);
      if (!s) return undefined;
      const v = s.config.voice;
      if (!v || v === "none") return { provider: v === "none" ? "none" : "webspeech" };
      const refRel = override?.refAudio ?? v.ref_audio;
      let refAudioPath: string | undefined;
      if (refRel) {
        const abs = await resolveInside(s.folder, refRel);
        if (!abs) throw new VoiceRefError(`reference audio ${refRel} is missing or outside the object folder`);
        refAudioPath = abs;
      }
      // ref text: explicit override, else the configured one, else a .txt next to an overridden clip.
      let refSrc = override?.refText ?? (override?.refAudio ? undefined : v.ref_text);
      if (refSrc === undefined && override?.refAudio) refSrc = override.refAudio.replace(/\.[^./]+$/, ".txt");
      let refText: string | undefined;
      if (refSrc !== undefined) {
        if (isTextFilePath(refSrc)) {
          const t = await readInside(s.folder, refSrc.trim());
          if (t === null && override?.refText !== undefined) throw new VoiceRefError(`reference text ${refSrc} is missing or outside the object folder`);
          refText = t?.trim() ?? undefined;
        } else refText = refSrc;
      }
      return {
        provider: v.provider, base_url: v.base_url, api_key: resolveSecret(v.api_key) || undefined, refAudioPath, refText,
        text_lang: override?.textLang ?? v.text_lang, prompt_lang: v.prompt_lang, kokoro_voice: v.kokoro_voice,
        voice_id: override?.voiceId ?? v.voice_id, model: v.model, speed: v.speed,
      };
    },
    get: (id) => objects.get(id),
    errors: () => loadErrors.slice(),
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    close() {
      closed = true;
      watcher?.close();
      if (poll) clearInterval(poll);
      if (debounce) clearTimeout(debounce);
      listeners.clear();
    },
  };
}
