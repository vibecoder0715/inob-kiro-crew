import type { ManifestAction } from "@inob/core";

/** Built-in motions for models with no clips (Requirement 17.4: fixed durations). */
export const PROCEDURAL_ACTIONS: readonly ManifestAction[] = [
  { name: "lunge", source: "procedural", duration_ms: 400 },
  { name: "shake", source: "procedural", duration_ms: 350 },
  { name: "hop", source: "procedural", duration_ms: 450 },
  { name: "spin", source: "procedural", duration_ms: 600 },
  { name: "squash", source: "procedural", duration_ms: 300 },
  { name: "idle-bob", source: "procedural", duration_ms: 2000, loop: true },
];

/** Add procedural actions when there are no real actions, or always when `force` (17.1–17.3). */
export function addProcedural(actions: ManifestAction[], force: boolean): ManifestAction[] {
  const hasReal = actions.some((a) => a.source !== "procedural");
  if (hasReal && !force) return actions;
  const existing = new Set(actions.map((a) => a.name));
  return [...actions, ...PROCEDURAL_ACTIONS.filter((p) => !existing.has(p.name)).map((p) => ({ ...p }))];
}
