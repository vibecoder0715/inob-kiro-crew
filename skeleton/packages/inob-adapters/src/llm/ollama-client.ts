// Ollama native /api/chat client (NDJSON stream). Used instead of Ollama's OpenAI-compatible /v1
// endpoint because /v1 ignores `think: false`; the native API honors it, so Qwen3 / DeepSeek-R1
// answer at once instead of reasoning first. `keep_alive` keeps the model loaded between replies.
import { LlmError, errorForStatus, errorForNetwork } from "./errors.js";
import { defaultFetch, type FetchLike, type ProviderClient } from "./provider-client.js";
/** "http://127.0.0.1:11434/v1" -> "http://127.0.0.1:11434" (the native API lives at the root). */
export function ollamaRoot(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "").replace(/\/api$/, "");
}
export function ollamaClient(baseUrl: string, fetchFn: FetchLike = defaultFetch, keepAlive = "30m"): ProviderClient {
  const url = ollamaRoot(baseUrl) + "/api/chat";
  return {
    async *stream(messages, { model, maxTokens, temperature, signal, think }) {
      const body: Record<string, unknown> = {
        model, messages, stream: true, keep_alive: keepAlive,
        options: { num_predict: maxTokens, ...(temperature !== undefined ? { temperature } : {}) },
      };
      if (think !== undefined) body["think"] = think;
      let res: Response;
      try {
        res = await fetchFn(url, { method: "POST", signal: signal ?? null, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      } catch (e) { throw errorForNetwork(e, signal); }
      if (!res.ok || !res.body) {
        const text = await res.text().catch(() => "");
        // Older Ollama builds reject `think` for models without reasoning support: retry once without it.
        if (res.status === 400 && /think/i.test(text) && body["think"] !== undefined) {
          delete body["think"];
          try {
            res = await fetchFn(url, { method: "POST", signal: signal ?? null, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
          } catch (e) { throw errorForNetwork(e, signal); }
          if (!res.ok || !res.body) throw errorForStatus(res.status, await res.text().catch(() => ""));
        } else throw errorForStatus(res.status, text);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      const parse = function* (line: string) {
        if (!line.trim()) return;
        let j: { message?: { content?: string; thinking?: string }; error?: string; done?: boolean };
        try { j = JSON.parse(line); } catch { return; }
        if (j.error) throw /not found/i.test(j.error) ? new LlmError("invalid_model", 404, j.error) : new LlmError("provider_error", undefined, j.error);
        if (j.message?.thinking) yield { type: "reasoning" as const, text: j.message.thinking };
        if (j.message?.content) yield { type: "text" as const, text: j.message.content };
      };
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i);
            buf = buf.slice(i + 1);
            yield* parse(line);
          }
        }
        yield* parse(buf + dec.decode());
      } catch (e) {
        if (signal?.aborted) throw new LlmError("aborted");
        throw e instanceof LlmError ? e : new LlmError("provider_error", undefined, String(e));
      } finally {
        reader.cancel().catch(() => {});
      }
    },
  };
}
