// Provider presets. A new OpenAI-compatible provider is one row, zero client code.
import { openAiClient } from "./openai-client.js";
import { ollamaClient } from "./ollama-client.js";
import { anthropicClient } from "./anthropic-client.js";
import { geminiClient } from "./gemini-client.js";
import { defaultFetch, type FetchLike, type ProviderClient } from "./provider-client.js";
export type Protocol = "openai" | "ollama" | "anthropic" | "gemini";
export interface Preset { protocol: Protocol; baseUrl: string; local: boolean }
export const PRESETS: Record<string, Preset> = {
  openai: { protocol: "openai", baseUrl: "https://api.openai.com/v1", local: false },
  gemini: { protocol: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", local: false },
  "gemini-openai": { protocol: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", local: false },
  nvidia: { protocol: "openai", baseUrl: "https://integrate.api.nvidia.com/v1", local: false },
  groq: { protocol: "openai", baseUrl: "https://api.groq.com/openai/v1", local: false },
  openrouter: { protocol: "openai", baseUrl: "https://openrouter.ai/api/v1", local: false },
  deepseek: { protocol: "openai", baseUrl: "https://api.deepseek.com/v1", local: false },
  mistral: { protocol: "openai", baseUrl: "https://api.mistral.ai/v1", local: false },
  anthropic: { protocol: "anthropic", baseUrl: "https://api.anthropic.com", local: false },
  ollama: { protocol: "ollama", baseUrl: "http://127.0.0.1:11434", local: true },
  lmstudio: { protocol: "openai", baseUrl: "http://127.0.0.1:1234/v1", local: true },
  llamacpp: { protocol: "openai", baseUrl: "http://127.0.0.1:8080/v1", local: true },
  vllm: { protocol: "openai", baseUrl: "http://127.0.0.1:8000/v1", local: true },
  koboldcpp: { protocol: "openai", baseUrl: "http://127.0.0.1:5001/v1", local: true },
  oobabooga: { protocol: "openai", baseUrl: "http://127.0.0.1:5000/v1", local: true },
};
/** True for loopback and private-network URLs (localhost, 127.x, ::1, 10.x, 192.168.x, 172.16-31.x, *.local). */
export function isLocalUrl(url: string): boolean {
  let host: string;
  try { host = new URL(url).hostname.replace(/^\[|\]$/g, ""); } catch { return false; }
  return host === "localhost" || host === "::1" || host.endsWith(".local") || host.endsWith(".lan")
    || /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    || host === "0.0.0.0" || host === "host.docker.internal";
}
export interface ClientOptions {
  /** Send OpenAI-compatible "no reasoning" fields when think is false (local / custom servers). */
  thinkSwitch?: boolean;
}
export function clientFor(protocol: Protocol, baseUrl: string, apiKey: string, fetchFn: FetchLike = defaultFetch, o: ClientOptions = {}): ProviderClient {
  switch (protocol) {
    case "anthropic": return anthropicClient(baseUrl, apiKey, fetchFn);
    case "gemini": return geminiClient(baseUrl, apiKey, fetchFn);
    case "ollama": return ollamaClient(baseUrl, fetchFn);
    default: return openAiClient(baseUrl, apiKey, fetchFn, { thinkSwitch: o.thinkSwitch ?? false });
  }
}
