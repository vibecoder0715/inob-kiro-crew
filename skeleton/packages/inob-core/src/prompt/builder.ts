// Prompt builder: a closed menu taken from the Manifest, plus persona, memory notes, and history.
import type { ObjectConfig } from "../schema/object-schema.js";
import type { Manifest } from "../manifest/manifest-types.js";
import type { Issue } from "../util/result.js";
import { EVENT_NAME_RE } from "../schema/reserved.js";
export interface Msg { role: "system" | "user" | "assistant"; content: string }
export interface Menu { actions: string[]; expressions: string[]; parts: string[]; events: string[] }
export interface PromptResult { messages: Msg[]; warnings: Issue[] }
export const SYSTEM_MAX_CHARS = 6000;
type MenuCfg = Pick<ObjectConfig, "alias" | "ai">;
const uniq = (a: string[]) => [...new Set(a)];
/**
 * What the AI may use. `ai.actions` / `ai.expressions` / `ai.parts` omitted = everything the
 * model has (alias names replace the clip names they point to; lip-sync frames are hidden).
 * Given = an allow-list intersected with the Manifest. `events` come from the caller (askAI options).
 */
export function buildMenu(cfg: MenuCfg, manifest: Manifest, opts: { events?: string[] } = {}): Menu {
  const manifestActions = new Set(manifest.actions.map((a) => a.name));
  const alias = cfg.alias ?? {};
  const aliasKeys = Object.keys(alias).filter((k) => manifestActions.has(alias[k]!));
  const inActions = (n: string) => manifestActions.has(n) || aliasKeys.includes(n);
  const mouthActions = new Set(manifest.mouth.map((m) => m.action).filter((a): a is string => !!a));
  const aliasTargets = new Set(aliasKeys.map((k) => alias[k]!));
  const allActions = [
    ...aliasKeys,
    ...manifest.actions.map((a) => a.name).filter((n) => !aliasTargets.has(n) && !mouthActions.has(n)),
  ];
  const partNames = manifest.parts.map((p) => p.name);
  // Visemes, blinks, and gaze are driven automatically, so the AI does not see them.
  const mouthShapes = new Set(manifest.mouth.map((m) => m.shape as string));
  const allFaces = manifest.expressions.filter((e) => !mouthShapes.has(e) && !/^(aa|ih|ou|ee|oh|blink.*|look.*)$/i.test(e));
  const ai = cfg.ai ?? {};
  return {
    actions: uniq(ai.actions ? ai.actions.filter(inActions) : allActions),
    expressions: uniq(ai.expressions ? ai.expressions.filter((e) => manifest.expressions.includes(e)) : allFaces),
    parts: uniq(ai.parts ? ai.parts.filter((p) => partNames.includes(p)) : partNames),
    events: uniq((opts.events ?? []).filter((e) => EVENT_NAME_RE.test(e))),
  };
}
export interface PromptInput {
  name?: string | undefined;
  persona: string;
  menu: Menu;
  history: { user: string; assistant: string }[];
  /** Plain-English notes: developer memory (addContext), motion summaries, scene facts. */
  contextLines?: string[] | undefined;
  /** One-off instruction for this reply (system role). */
  instruction?: string | undefined;
  userText: string;
}
function menuText(menu: Menu): string {
  const rows: string[] = [];
  if (menu.actions.length) rows.push(`  [action:<name>] one of: ${menu.actions.join(", ")}`);
  if (menu.expressions.length) rows.push(`  [face:<name>] one of: ${menu.expressions.join(", ")}`);
  if (menu.parts.length) rows.push(`  [part:<name>] one of: ${menu.parts.join(", ")}`);
  if (menu.events.length) rows.push(`  [event:<name>] one of: ${menu.events.join(", ")}`);
  const style = "Reply in at most 3 short sentences unless the persona says otherwise. Plain spoken words: no markdown, no emoji, no stage directions. Stay in character.";
  if (!rows.length) return style;
  return "You may start your reply with tags, then plain sentences.\n" +
    "Valid tags (use ONLY these names, at most one of each):\n" + rows.join("\n") + "\n" + style;
}
/**
 * Build system + history + user messages. Receives no brain entry and no keys, so no secret can
 * reach the prompt. Deterministic. The system message stays within SYSTEM_MAX_CHARS.
 */
export function buildPrompt(input: PromptInput): PromptResult {
  const warnings: Issue[] = [];
  let history = input.history.slice();
  let persona = input.persona;
  const context = (input.contextLines ?? []).map((l) => l.trim()).filter(Boolean);
  const menu = menuText(input.menu);
  const build = () =>
    [
      input.name ? `You are ${input.name}.` : "",
      persona,
      menu,
      context.length ? "Things you know right now:\n" + context.map((l) => `- ${l}`).join("\n") : "",
      input.instruction ? `Instruction: ${input.instruction}` : "",
    ].filter(Boolean).join("\n\n");
  // History counts toward the budget: trim history first, then the persona.
  const total = () => build().length + history.reduce((n, t) => n + t.user.length + t.assistant.length, 0);
  let trimmed = false;
  while (total() > SYSTEM_MAX_CHARS && history.length > 0) { history = history.slice(1); trimmed = true; }
  while (build().length > SYSTEM_MAX_CHARS && persona.length > 0) {
    persona = persona.slice(0, Math.max(0, persona.length - Math.max(200, build().length - SYSTEM_MAX_CHARS)));
    trimmed = true;
  }
  let system = build();
  if (system.length > SYSTEM_MAX_CHARS) { system = system.slice(0, SYSTEM_MAX_CHARS); trimmed = true; }
  if (trimmed) warnings.push({ code: "W_PROMPT_TRIM", message: `prompt trimmed to fit ${SYSTEM_MAX_CHARS} characters`, path: "", severity: "warning" });
  const messages: Msg[] = [{ role: "system", content: system }];
  for (const turn of history) {
    messages.push({ role: "user", content: turn.user });
    messages.push({ role: "assistant", content: turn.assistant });
  }
  messages.push({ role: "user", content: input.userText });   // user text only in the user role
  return { messages, warnings };
}
