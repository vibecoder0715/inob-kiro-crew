// OpenAI-compatible chat completions client: OpenAI, NVIDIA, Groq, OpenRouter, Gemini's OpenAI
// endpoint, and local servers (LM Studio, llama.cpp, vLLM, KoboldCpp, oobabooga).
import { LlmError, errorForStatus, errorForNetwork } from "./errors.js";
import { readSse } from "./sse-parse.js";
import { defaultFetch, type FetchLike, type ProviderClient } from "./provider-client.js";
export interface OpenAiClientOptions {
  /**
   * Send the "no reasoning" switches when `think: false`: `reasoning_effort: "none"` and
   * `chat_template_kwargs.enable_thinking: false` (llama.cpp, vLLM, LM Studio). Off for cloud APIs
   * that reject unknown fields.
   */
  thinkSwitch?: boolean;
}
export function openAiClient(baseUrl: string, apiKey: string, fetchFn: FetchLike = defaultFetch, o: OpenAiClientOptions = {}): ProviderClient {
  const url = baseUrl.replace(/\/+$/, "") + "/chat/completions";
  return {
    async *stream(messages, { model, maxTokens, temperature, signal, image, think }) {
      if (image) throw new LlmError("provider_error", undefined, "image input needs a gemini brain entry");
      const headers: Record<string, string> = { "content-type": "application/json", accept: "text/event-stream" };
      if (apiKey) headers["authorization"] = `Bearer ${apiKey}`;
      const body: Record<string, unknown> = { model, messages, max_tokens: maxTokens, temperature, stream: true };
      if (think === false && o.thinkSwitch) {
        body["reasoning_effort"] = "none";
        body["chat_template_kwargs"] = { enable_thinking: false };
      }
      let res: Response;
      try {
        res = await fetchFn(url, { method: "POST", signal: signal ?? null, headers, body: JSON.stringify(body) });
      } catch (e) { throw errorForNetwork(e, signal); }
      if (!res.ok || !res.body) throw errorForStatus(res.status, await res.text().catch(() => ""));
      try {
        for await (const ev of readSse(res.body)) {
          if (ev.data === "[DONE]") return;
          let j: { choices?: { delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null } }[]; error?: { message?: string; code?: string | number } };
          try { j = JSON.parse(ev.data); } catch { continue; }       // keep-alive / partial
          if (j.error) {
            const m = j.error.message ?? "";
            throw String(j.error.code) === "429" || /rate/i.test(m) ? new LlmError("rate_limit", 429, m) : errorForStatus(500, m);
          }
          const d = j.choices?.[0]?.delta;
          const reasoning = d?.reasoning_content ?? d?.reasoning;
          if (reasoning) yield { type: "reasoning", text: reasoning };
          if (d?.content) yield { type: "text", text: d.content };
        }
      } catch (e) {
        if (signal?.aborted) throw new LlmError("aborted");
        throw e instanceof LlmError ? e : new LlmError("provider_error", undefined, String(e));
      }
    },
  };
}
