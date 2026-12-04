// @inob/adapters/llm: no DOM globals here, so the server runs these clients in Node.
export { LlmError, errorForStatus, errorForNetwork, type LlmErrorKind } from "./errors.js";
export { SseParser, sseEncode, readSse, type SseEvent } from "./sse-parse.js";
export { defaultFetch, type ChatMessage, type StreamArgs, type StreamPart, type ProviderClient, type FetchLike } from "./provider-client.js";
export { openAiClient, type OpenAiClientOptions } from "./openai-client.js";
export { ollamaClient, ollamaRoot } from "./ollama-client.js";
export { anthropicClient, ANTHROPIC_VERSION } from "./anthropic-client.js";
export { geminiClient } from "./gemini-client.js";
export { PRESETS, clientFor, isLocalUrl, type Preset, type Protocol, type ClientOptions } from "./presets.js";
