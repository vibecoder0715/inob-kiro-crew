// Shared, pure checks (no Node built-ins). Used by the Node validator and @inob/scan/browser.
// Findings never contain api_key or base_url values.
import { isPersonaPath, LOCAL_PROVIDERS, type Manifest, type ObjectConfig } from "@inob/core";
import { CODES, type Finding, type Severity } from "./findings.js";
export interface FileEntry { path: string; size: number }
export const MB = 1024 * 1024;
export const ERROR_BYTES = 95 * MB;
export const WARN_BYTES = 25 * MB;
type Ctx = { cfg: ObjectConfig; man: Manifest; f: Finding[] };
const push = (c: Ctx, severity: Severity, path: string, code: string, message: string) =>
  c.f.push({ severity, file: "object.yaml", line: 0, column: 0, path, code, message });
export function runChecks(cfg: ObjectConfig, man: Manifest, files: FileEntry[]): Finding[] {
  const c: Ctx = { cfg, man, f: [] };
  checkFiles(c, files);
  checkActionRefs(c);
  checkFaceAndPartRefs(c);
  checkBrain(c);
  checkVoice(c);
  checkSizes(c, files);
  return c.f.sort((a, b) => a.path.localeCompare(b.path) || a.code.localeCompare(b.code));
}
/** True when a relative path is absolute or climbs above its folder. */
export function escapesFolder(rel: string): boolean {
  const p = rel.replace(/\\/g, "/");
  if (p.startsWith("/") || /^[A-Za-z]:/.test(p)) return true;
  let depth = 0;
  for (const seg of p.split("/")) {
    if (seg === "..") { if (--depth < 0) return true; } else if (seg && seg !== ".") depth++;
  }
  return false;
}
/** `ref_text` is a file when it is one line ending in .txt; otherwise it is the transcript itself. */
export const isTextFilePath = (s: string): boolean => /\.txt$/i.test(s.trim()) && !/[\r\n]/.test(s);
const norm = (p: string) => p.replace(/\\/g, "/").replace(/^\.\//, "");
function checkFiles(c: Ctx, files: FileEntry[]): void {
  const have = new Set(files.map((x) => norm(x.path)));
  const fileRef = (path: string, rel: string) => {
    if (escapesFolder(rel)) { push(c, "error", path, CODES.OUTSIDE_FOLDER, `${rel} is outside the object folder; every file must live inside it`); return; }
    if (!have.has(norm(rel))) push(c, "error", path, CODES.FILE_MISSING, `file ${rel} not found in the object folder`);
  };
  if (!/\.(glb|vrm|json)$/i.test(c.cfg.model)) {
    push(c, "error", "model", CODES.BAD_MODEL_EXT, `model must end in .glb, .vrm, or .json (got ${c.cfg.model})`);
  } else fileRef("model", c.cfg.model);
  if (c.cfg.persona && isPersonaPath(c.cfg.persona)) fileRef("persona", c.cfg.persona.trim());
  for (const [name, rel] of Object.entries(c.cfg.sounds ?? {})) fileRef(`sounds.${name}`, rel);
  const v = c.cfg.voice;
  if (v && v !== "none") {
    if (v.ref_audio) fileRef("voice.ref_audio", v.ref_audio);
    if (v.ref_text && isTextFilePath(v.ref_text)) fileRef("voice.ref_text", v.ref_text.trim());
  }
}
function checkActionRefs(c: Ctx): void {
  const actions = new Set(c.man.actions.map((a) => a.name));
  const alias = c.cfg.alias ?? {};
  const have = [...actions].sort().join(", ");
  const ok = (n: string) => actions.has(n) || Object.prototype.hasOwnProperty.call(alias, n);
  const check = (path: string, n: string | undefined) => {
    if (n !== undefined && !ok(n)) push(c, "error", path, CODES.MISSING_ACTION, `action "${n}" is not in the model (have: ${have}) or alias`);
  };
  (c.cfg.ai?.actions ?? []).forEach((a, i) => check(`ai.actions.${i}`, a));
  check("idle_action", c.cfg.idle_action);
  for (const [k, v] of Object.entries(alias)) {
    if (!actions.has(v)) push(c, "error", `alias.${k}`, CODES.BAD_ALIAS, `alias target "${v}" is not a clip in the model (have: ${have})`);
  }
}
function checkFaceAndPartRefs(c: Ctx): void {
  const faces = new Set(c.man.expressions);
  const parts = new Set(c.man.parts.map((p) => p.name));
  (c.cfg.ai?.expressions ?? []).forEach((x, i) => {
    if (!faces.has(x)) push(c, "error", `ai.expressions.${i}`, CODES.MISSING_FACE, `expression "${x}" is not in the model`);
  });
  (c.cfg.ai?.parts ?? []).forEach((x, i) => {
    if (!parts.has(x)) push(c, "error", `ai.parts.${i}`, CODES.MISSING_PART, `part "${x}" is not in the model`);
  });
}
function checkBrain(c: Ctx): void {
  (c.cfg.brain ?? []).forEach((b, i) => {
    const local = LOCAL_PROVIDERS.has(b.provider) || !!b.base_url;
    if (!local && !b.api_key) {
      push(c, "warning", `brain.${i}.api_key`, CODES.NO_KEY, `brain entry ${i} (${b.provider}/${b.model}) has no api_key, so it is skipped`);
    }
  });
}
function checkVoice(c: Ctx): void {
  const v = c.cfg.voice;
  if (!v || v === "none") return;
  if (v.provider === "gpt-sovits" && !v.ref_audio) push(c, "warning", "voice.ref_audio", CODES.VOICE_REF, "gpt-sovits needs voice.ref_audio (a short clip in this folder) and voice.ref_text");
  if (v.provider === "gpt-sovits" && v.ref_audio && !v.ref_text) push(c, "warning", "voice.ref_text", CODES.VOICE_REF, "gpt-sovits needs voice.ref_text: the words spoken in ref_audio");
  if ((v.provider === "elevenlabs" || (v.provider === "openai" && !v.base_url)) && !v.api_key) {
    push(c, "warning", "voice.api_key", CODES.VOICE_KEY, `${v.provider} voice has no api_key, so the browser fallback voice is used`);
  }
}
function checkSizes(c: Ctx, files: FileEntry[]): void {
  for (const file of files) {
    const mb = (file.size / MB).toFixed(1);
    if (file.size > ERROR_BYTES) push(c, "error", "", CODES.TOO_BIG, `${file.path} is ${mb} MB: over 95 MB (GitHub rejects files over 100 MB)`);
    else if (file.size > WARN_BYTES) push(c, "warning", "", CODES.BIG_FILE, `${file.path} is ${mb} MB (over 25 MB): slow to load in the browser`);
  }
}
