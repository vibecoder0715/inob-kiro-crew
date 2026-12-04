// Brain fallback chain: try the object's brain entries in order, and seamlessly rotate through
// any configured Gemini key pool (GEMINI_API_KEY*, api_key, api_key_2..api_key_N) when one hits
// quota/rate-limit before its first visible token. <think> blocks and API keys never leak.
import { ThinkFilter, LOCAL_PROVIDERS, type BrainEntryConfig } from "@inob/core";
import { PRESETS, clientFor, isLocalUrl, ollamaRoot, LlmError, type ChatMessage, type FetchLike, type Protocol } from "@inob/adapters/llm";
import type { AiErrorCode, BrainAttempt } from "./types.js";
import { RETRYABLE } from "./types.js";
export type ChainEvent =
  | { kind: "meta"; provider: string; model: string; index: number }
  | { kind: "thinking"; provider: string; model: string }
  /** A local model is being loaded into memory (cold start); the first token will take longer. */
  | { kind: "loading"; provider: string; model: string }
  | { kind: "delta"; text: string }
  | { kind: "skip"; attempt: BrainAttempt }
  | { kind: "error"; code: AiErrorCode; message: string; retryable: boolean; attempts: BrainAttempt[] }
  | { kind: "done"; provider: string; model: string };
export const COOLDOWN_MS = 60_000;
export const QUOTA_COOLDOWN_MS = 15 * 60_000;
export const LOCAL_TIMEOUT_MS = 15_000;
export const CLOUD_TIMEOUT_MS = 8_000;
/** Extra time allowed for a cold Ollama model load (an 8B model can take a minute from disk). */
export const OLLAMA_LOAD_TIMEOUT_MS = 180_000;
export async function ollamaModelLoaded(baseUrl: string, model: string, fetchFn: FetchLike): Promise<boolean | null> {
  try {
    const res = await fetchFn(`${ollamaRoot(baseUrl)}/api/ps`, { signal: AbortSignal.timeout(1500) });
    if (!res.ok) return null;
    const j = (await res.json()) as { models?: { name?: string; model?: string }[] };
    if (!Array.isArray(j.models)) return null;
    const want = model.includes(":") ? model : `${model}:latest`;
    return j.models.some((m) => m.name === want || m.model === want || m.name === model || m.model === model);
  } catch { return null; }
}
export interface ChainDeps {
  fetch: FetchLike;
  now: () => number;
  /** provider:model:url#slot -> timestamp until which a rate-limited / exhausted key is skipped. */
  cooldown: Map<string, number>;
}
export interface ChainOptions {
  maxTokens: number;
  temperature?: number | undefined;
  think?: boolean | undefined;
  /** Skip 127.0.0.1 / local providers (used in cloud/Render deployments). */
  skipLocal?: boolean | undefined;
}
const ENV_REF = /^\$([A-Z_][A-Z0-9_]*)$/;
/**
 * Secret values in object.yaml may name an environment variable ("$GEMINI_API_KEY"), so committed
 * files carry no keys. Resolved on the server only; a missing variable gives "" (entry skipped).
 */
export function resolveSecret(val: string | undefined, env: Record<string, string | undefined> = globalThis.process?.env ?? {}): string {
  const v = val ?? "";
  const m = ENV_REF.exec(v.trim());
  return m ? (env[m[1]!] ?? "").trim() : v;
}
/**
 * Resolve one secret OR an ordered fallback key pool for Gemini (`$GEMINI_API_KEY`, `$GEMINI_API_KEYS`,
 * `$GEMINI_API_KEY_2..N`, plus `.env` `api_key`, `api_key_2..N`). Explicit non-Gemini test env names
 * (`$INOB_TEST_MISSING_KEY`, etc.) keep single-var resolution untouched.
 */
export function resolveSecretPool(
  val: string | undefined,
  env: Record<string, string | undefined> = globalThis.process?.env ?? {},
  provider?: string,
): string[] {
  const raw = (val ?? "").trim();
  const m = ENV_REF.exec(raw);
  const out: string[] = [];
  const push = (candidate: string | undefined) => {
    const trimmed = (candidate ?? "").trim();
    if (trimmed && !out.includes(trimmed)) out.push(trimmed);
  };
  if (!m) {
    push(raw);
    return out;
  }
  const varName = m[1]!;
  push(env[varName]);
  const isGeminiPool = varName === "GEMINI_API_KEY" || (provider === "gemini" && varName.startsWith("GEMINI_API_KEY"));
  if (!isGeminiPool) return out;
  const listRaw = env["GEMINI_API_KEYS"] ?? "";
  if (listRaw) for (const part of listRaw.split(/[\s,;]+/)) push(part);
  for (let i = 1; i <= 20; i++) push(env[`${varName}_${i}`]);
  push(env["api_key"]);
  push(env["API_KEY"]);
  for (let i = 1; i <= 20; i++) {
    push(env[`api_key_${i}`]);
    push(env[`API_KEY_${i}`]);
  }
  return out;
}
/** Where an entry points, and whether it is a local server. */
export function resolveEntry(e: BrainEntryConfig): { protocol: Protocol; baseUrl: string; local: boolean } | null {
  const preset = PRESETS[e.provider];
  if (!preset && !e.base_url) return null;
  const baseUrl = e.base_url ?? preset!.baseUrl;
  const local = (preset?.local ?? false) || LOCAL_PROVIDERS.has(e.provider) || isLocalUrl(baseUrl);
  return { protocol: preset?.protocol ?? "openai", baseUrl, local };
}
const KIND_CODE: Record<string, AiErrorCode> = {
  connection_refused: "connection_refused", timeout: "timeout", rate_limit: "rate_limit", auth_error: "auth_error",
  invalid_model: "invalid_model", provider_error: "provider_error", aborted: "aborted",
};
const QUOTA_MSG = /quota|resource_exhausted|rate[ _-]?limit|billing|limit exceeded/i;
function short(message: string, secrets: string | string[] = []): string {
  let m = message.replace(/\s+/g, " ").trim();
  const list = Array.isArray(secrets) ? secrets : [secrets];
  for (const secret of list) {
    if (secret && secret.length >= 4) m = m.split(secret).join("***");
  }
  return m.slice(0, 160);
}
export async function* runBrainChain(
  brain: BrainEntryConfig[], messages: ChatMessage[], opts: ChainOptions, deps: ChainDeps, signal: AbortSignal,
): AsyncGenerator<ChainEvent> {
  const attempts: BrainAttempt[] = [];
  for (const [index, e] of brain.entries()) {
    if (signal.aborted) return;
    const r = resolveEntry(e);
    const skip = (code: AiErrorCode, message: string, at?: string): ChainEvent => {
      const a: BrainAttempt = { provider: e.provider, model: e.model, code, message, ...(at ? { at } : {}) };
      attempts.push(a);
      return { kind: "skip", attempt: a };
    };
    if (!r) { yield skip("unknown_provider", `unknown provider "${e.provider}": set base_url to use any OpenAI-compatible server`); continue; }
    const at = r.local ? r.baseUrl : undefined;
    if (r.local && opts.skipLocal) { yield skip("connection_refused", "local provider skipped in cloud mode", at); continue; }
    const keys = r.local ? [resolveSecret(e.api_key)].filter(Boolean) : resolveSecretPool(e.api_key, undefined, e.provider);
    if (!keys.length && !r.local && !e.base_url) { yield skip("no_api_key", "no api_key in object.yaml"); continue; }

    const keySlots = keys.length
      ? keys.map((k, slot) => ({ key: k, slot, ckey: keys.length > 1 ? `${e.provider}:${e.model}:${r.baseUrl}#${slot}` : `${e.provider}:${e.model}:${r.baseUrl}` }))
      : [{ key: "", slot: 0, ckey: `${e.provider}:${e.model}:${r.baseUrl}` }];

    for (const ks of keySlots) {
      if (signal.aborted) return;
      if ((deps.cooldown.get(ks.ckey) ?? 0) > deps.now()) {
        yield skip("rate_limit", keySlots.length > 1 ? `key #${ks.slot + 1} cooling down after quota/rate-limit` : "rate limited recently; cooling down", at);
        continue;
      }
      let timeoutMs = e.timeout_ms ?? (r.local ? LOCAL_TIMEOUT_MS : CLOUD_TIMEOUT_MS);
      let loading = false;
      if (r.protocol === "ollama" && (await ollamaModelLoaded(r.baseUrl, e.model, deps.fetch)) === false) {
        loading = true;
        timeoutMs = Math.max(timeoutMs, OLLAMA_LOAD_TIMEOUT_MS);
      }
      if (signal.aborted) return;
      const think = opts.think ?? e.think;
      const client = clientFor(r.protocol, r.baseUrl, ks.key, deps.fetch, { thinkSwitch: r.local || !!e.base_url });
      const ac = new AbortController();
      const onOuter = () => ac.abort();
      signal.addEventListener("abort", onOuter, { once: true });
      let firstToken = false;
      let timedOut = false;
      const timer = setTimeout(() => { if (!firstToken) { timedOut = true; ac.abort(); } }, timeoutMs);
      yield { kind: "meta", provider: e.provider, model: e.model, index };
      if (loading) yield { kind: "loading", provider: e.provider, model: e.model };
      const filter = new ThinkFilter();
      let sent = false;
      let thinkingSent = false;
      const temperature = opts.temperature ?? e.temperature;
      try {
        for await (const part of client.stream(messages, {
          model: e.model, maxTokens: Math.min(opts.maxTokens, e.max_tokens ?? opts.maxTokens), temperature, think, signal: ac.signal,
        })) {
          if (!firstToken) { firstToken = true; clearTimeout(timer); }
          if (part.type === "reasoning") {
            if (!thinkingSent) { thinkingSent = true; yield { kind: "thinking", provider: e.provider, model: e.model }; }
            continue;
          }
          let visible = filter.push(part.text);
          if (filter.isThinking && !thinkingSent) { thinkingSent = true; yield { kind: "thinking", provider: e.provider, model: e.model }; }
          if (visible) {
            if (!sent) visible = visible.replace(/^\s+/, "");
            if (!visible) continue;
            sent = true;
            yield { kind: "delta", text: visible };
          }
        }
        const tail = sent ? filter.end() : filter.end().replace(/^\s+/, "");
        if (tail) { sent = true; yield { kind: "delta", text: tail }; }
        if (!sent) {
          yield skip("empty_reply", thinkingSent ? "the model only reasoned and wrote no reply (set think: false or raise max_tokens)" : "the model sent an empty reply", at);
          break; // try next brain entry (not a key failure)
        }
        yield { kind: "done", provider: e.provider, model: e.model };
        return;
      } catch (err) {
        if (signal.aborted && !timedOut) return;
        const le = err instanceof LlmError ? err : new LlmError("provider_error", undefined, String(err));
        const code: AiErrorCode = timedOut ? "timeout" : (KIND_CODE[le.kind] ?? "provider_error");
        const isQuota = code === "rate_limit" || ((code === "auth_error" || code === "provider_error") && QUOTA_MSG.test(le.message));
        if (isQuota) {
          deps.cooldown.set(ks.ckey, deps.now() + (QUOTA_MSG.test(le.message) && code !== "rate_limit" ? QUOTA_COOLDOWN_MS : COOLDOWN_MS));
        }
        const message = timedOut ? `no first token within ${timeoutMs} ms${loading ? " (the model was still loading)" : ""}` : short(le.message, keys);
        if (sent) {
          const a: BrainAttempt = { provider: e.provider, model: e.model, code, message, ...(at ? { at } : {}) };
          yield { kind: "error", code, message: `${e.provider}/${e.model} stopped mid-reply: ${code}`, retryable: false, attempts: [...attempts, a] };
          return;
        }
        yield skip(code, message, at);
        // Rotate to the next key on quota / rate-limit / invalid-key errors; otherwise move on if entry is down.
        const tryNextKey = keySlots.length > 1 && (isQuota || code === "auth_error" || code === "timeout");
        if (!tryNextKey) break;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", onOuter);
        ac.abort();
      }
    }
  }
  if (!attempts.length) {
    yield { kind: "error", code: "no_brain", message: "this object has no brain entries in object.yaml", retryable: false, attempts };
    return;
  }
  const last = attempts[attempts.length - 1]!;
  const code: AiErrorCode = attempts.every((a) => a.code === "rate_limit") ? "rate_limit" : last.code;
  const message = attempts.map((a) => `${a.provider}/${a.model}: ${a.code}${a.at ? ` at ${a.at}` : ""}${a.message ? ` (${a.message})` : ""}`).join("; ");
  yield { kind: "error", code, message, retryable: attempts.some((a) => RETRYABLE.has(a.code)), attempts };
}
