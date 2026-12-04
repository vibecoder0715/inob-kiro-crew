export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }
export interface StreamArgs {
  model: string;
  maxTokens: number;
  temperature?: number | undefined;
  signal?: AbortSignal | undefined;
  /** false: ask the model not to reason. Each client maps it to its own API. */
  think?: boolean | undefined;
  /** Gemini only: one JPEG image attached to the last user message. */
  image?: { mime: "image/jpeg"; dataB64: string } | undefined;
}
/** A stream piece: spoken text, or reasoning the model reports separately (never spoken). */
export type StreamPart = { type: "text"; text: string } | { type: "reasoning"; text: string };
/** One hand-written protocol client (OpenAI-compatible, Ollama, Anthropic, Gemini). No AI SDK. */
export interface ProviderClient {
  stream(messages: ChatMessage[], args: StreamArgs): AsyncIterable<StreamPart>;
}
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;
export const defaultFetch: FetchLike = (input, init) => globalThis.fetch(input, init);
