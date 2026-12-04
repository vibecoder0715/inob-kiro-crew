// Load local Ollama models into memory when the server starts (and when /objects changes), so the
// first question does not wait for a cold model load (often 30-60 s for an 8B model). Ollama loads
// a model when /api/chat gets an empty message list. Fire-and-forget: failures are only logged.
// Re-warming a model that is already loaded returns at once; `inFlight` only prevents duplicates.
import type { BrainEntryConfig } from "@inob/core";
import { ollamaRoot, type FetchLike } from "@inob/adapters/llm";
import { resolveEntry } from "./brain-chain.js";
export const WARMUP_TIMEOUT_MS = 180_000;
/** Distinct (Ollama URL, model) pairs in these brains. */
export function ollamaTargets(brains: BrainEntryConfig[][]): { root: string; model: string }[] {
  const seen = new Map<string, { root: string; model: string }>();
  for (const brain of brains) for (const e of brain) {
    const r = resolveEntry(e);
    if (!r || r.protocol !== "ollama" || !r.local) continue;
    const root = ollamaRoot(r.baseUrl);
    seen.set(`${root} ${e.model}`, { root, model: e.model });
  }
  return [...seen.values()];
}
export async function warmOllama(
  brains: BrainEntryConfig[][], fetchFn: FetchLike, log: (l: string) => void, inFlight = new Set<string>(), keepAlive = "30m",
): Promise<void> {
  await Promise.all(ollamaTargets(brains).map(async ({ root, model }) => {
    const key = `${root} ${model}`;
    if (inFlight.has(key)) return;
    inFlight.add(key);
    const t0 = Date.now();
    try {
      const res = await fetchFn(`${root}/api/chat`, {
        method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(WARMUP_TIMEOUT_MS),
        body: JSON.stringify({ model, messages: [], keep_alive: keepAlive }),
      });
      await res.text().catch(() => "");
      if (res.ok) log(`[inob] ollama/${model} loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      else { log(`[inob] ollama/${model}: HTTP ${res.status} (run \`ollama pull ${model}\`?)`); }
    } catch (e) {
      const code = String((e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name ?? "");
      log(`[inob] ollama/${model}: not reachable at ${root}${code ? ` (${code})` : ""}; start Ollama to use this brain`);
    } finally {
      inFlight.delete(key);
    }
  }));
}
