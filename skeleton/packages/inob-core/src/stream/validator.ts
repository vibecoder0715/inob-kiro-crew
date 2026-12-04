// Response validator: the character never plays something its model does not have.
import { parseTags, type StreamItem } from "./tag-parser.js";
import { stripThink } from "./think-filter.js";
import type { ObjectConfig } from "../schema/object-schema.js";
import type { Manifest } from "../manifest/manifest-types.js";
import type { Menu } from "../prompt/builder.js";
import { sanitize, type DisplaySpan } from "../text/sanitizer.js";
type ActionCfg = Pick<ObjectConfig, "alias" | "idle_action">;
export interface ValidatedItem {
  type: "action" | "face" | "part" | "event" | "text";
  value: string;
}
export interface ValidateResult { items: ValidatedItem[]; warnings: string[] }
/** Resolve a logical action name through `alias`, then check it against the Manifest. */
export function resolveAction(cfg: ActionCfg, manifest: Manifest, name: string | undefined): string | undefined {
  if (!name) return undefined;
  const names = new Set(manifest.actions.map((a) => a.name));
  const alias = cfg.alias ?? {};
  const aliased = Object.prototype.hasOwnProperty.call(alias, name) ? alias[name] : undefined;
  if (aliased && names.has(aliased)) return aliased;
  return names.has(name) ? name : undefined;
}
/** Always returns a Manifest action: idle_action -> Idle -> idle -> idle-bob -> first action. */
export function defaultAction(cfg: ActionCfg, manifest: Manifest): string {
  for (const cand of [cfg.idle_action, "Idle", "idle", "idle-bob"]) {
    const r = resolveAction(cfg, manifest, cand);
    if (r) return r;
  }
  return manifest.actions[0]?.name ?? "idle-bob";
}
export function validateStream(items: StreamItem[], cfg: ActionCfg, manifest: Manifest, menu: Menu): ValidateResult {
  const warnings: string[] = [];
  const out: ValidatedItem[] = [];
  const menuActions = new Map(menu.actions.map((a) => [a.toLowerCase(), a]));
  const faces = new Map(menu.expressions.map((a) => [a.toLowerCase(), a]));
  const parts = new Map(menu.parts.map((a) => [a.toLowerCase(), a]));
  const events = new Set(menu.events);
  for (const it of items) {
    if (it.type === "text") { out.push({ type: "text", value: it.text }); continue; }
    const { key, value } = it;
    const lower = value.toLowerCase();
    if (key === "action") {
      const resolved = resolveAction(cfg, manifest, menuActions.get(lower));
      if (resolved) out.push({ type: "action", value: resolved });
      else warnings.push(`invalid action "${value}" dropped`);
    } else if (key === "face") {
      const f = faces.get(lower);
      if (f) out.push({ type: "face", value: f });
      else warnings.push(`invalid face "${value}" dropped`);
    } else if (key === "part") {
      const p = parts.get(lower);
      if (p) out.push({ type: "part", value: p });
      else warnings.push(`invalid part "${value}" dropped`);
    } else if (key === "event") {
      if (events.has(value)) out.push({ type: "event", value });
      else warnings.push(`invalid event "${value}" dropped`);
    } else {
      warnings.push(`unknown tag "${key}" dropped`);
    }
  }
  return { items: out, warnings };
}
export interface FinalReply {
  /** Last valid action tag, if any. */
  action?: string;
  face?: string;
  part?: string;
  events: string[];
  speech: string;
  display: DisplaySpan[];
  warnings: string[];
}
/** think strip -> parse -> validate -> sanitize for a complete LLM text. Never throws. */
export function finalizeReply(llmText: string, cfg: ActionCfg, manifest: Manifest, menu: Menu): FinalReply {
  try {
    const { items, warnings } = validateStream(parseTags(stripThink(String(llmText ?? ""))), cfg, manifest, menu);
    const out: FinalReply = { events: [], speech: "", display: [], warnings };
    let text = "";
    for (const it of items) {
      if (it.type === "action") out.action = it.value;
      else if (it.type === "face") out.face = it.value;
      else if (it.type === "part") out.part = it.value;
      else if (it.type === "event") out.events.push(it.value);
      else text += it.value;
    }
    const s = sanitize(text);
    out.speech = s.speech;
    out.display = s.display;
    return out;
  } catch (e) {
    return { events: [], speech: "", display: [], warnings: [`finalize failed: ${String(e)}`] };
  }
}
