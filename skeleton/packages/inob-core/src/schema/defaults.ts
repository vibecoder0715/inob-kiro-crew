import type { AiConfig, ObjectConfig } from "./object-schema.js";
export interface EffectiveAi {
  enabled: boolean;
  max_tokens: number;
  history: number;
  temperature?: number;
  /** undefined = every action / expression / part the model has. */
  actions?: string[];
  expressions?: string[];
  parts?: string[];
}
export const DEFAULT_MAX_TOKENS = 150;
export const DEFAULT_HISTORY = 8;
/** The `ai` block with defaults. AI is on when there is a brain, unless `ai.enabled: false`. */
export function effectiveAi(cfg: { ai?: AiConfig | undefined; brain?: readonly unknown[] | undefined }): EffectiveAi {
  const ai = cfg.ai ?? {};
  const out: EffectiveAi = {
    enabled: (ai.enabled ?? true) && (cfg.brain?.length ?? 0) > 0,
    max_tokens: ai.max_tokens ?? DEFAULT_MAX_TOKENS,
    history: ai.history ?? DEFAULT_HISTORY,
  };
  if (ai.temperature !== undefined) out.temperature = ai.temperature;
  if (ai.actions) out.actions = ai.actions;
  if (ai.expressions) out.expressions = ai.expressions;
  if (ai.parts) out.parts = ai.parts;
  return out;
}
/** Object id: explicit `id`, else the folder name made id-safe. */
export function objectId(cfg: Pick<ObjectConfig, "id">, folderName: string): string {
  return cfg.id ?? (folderName.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^-+/, "").slice(0, 64) || "object");
}
