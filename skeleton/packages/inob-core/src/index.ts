// @inob/core public API. Pure TypeScript: no DOM, no three.js, no Node built-ins, no clock.
export * from "./util/result.js";
export * from "./schema/object-schema.js";
export { effectiveAi, objectId, DEFAULT_HISTORY, DEFAULT_MAX_TOKENS, type EffectiveAi } from "./schema/defaults.js";
export { sanitizePublicConfig, type PublicObjectConfig, type PublicBrainEntry, type PublicVoiceConfig } from "./schema/public-config.js";
export { isPersonaPath } from "./schema/persona.js";
export { objectJsonSchema } from "./schema/json-schema.js";
export { ID_RE, TAG_RE, SOUND_NAME_RE, EVENT_NAME_RE, LOCAL_PROVIDERS, VOICE_PROVIDERS, REMOVED_KEYS, type VoiceProvider } from "./schema/reserved.js";
export * from "./manifest/manifest-types.js";
export { parseManifest, ManifestSchema } from "./manifest/manifest-schema.js";
export { parseObjectYaml, locateYamlPath, utf8ByteLength, lineCol, MAX_OBJECT_YAML_BYTES } from "./parse/parse-object.js";
export { serializeObjectConfig } from "./parse/serialize-object.js";
export { buildMenu, buildPrompt, SYSTEM_MAX_CHARS, type Msg, type Menu, type PromptInput, type PromptResult } from "./prompt/builder.js";
export { ThinkFilter, stripThink } from "./stream/think-filter.js";
export { StreamTagParser, parseTags, coalesce, MAX_TAG_CHARS, type StreamItem } from "./stream/tag-parser.js";
export {
  validateStream, defaultAction, resolveAction, finalizeReply,
  type ValidatedItem, type ValidateResult, type FinalReply,
} from "./stream/validator.js";
export { ReplyStream, type ReplySentence, type ReplyStep } from "./stream/reply-stream.js";
export { sanitize, toSpeech, toDisplaySpans, displayText, type Sanitized, type DisplaySpan } from "./text/sanitizer.js";
export { SentenceChunker, MIN_CHUNK_CHARS, MAX_CHUNK_CHARS } from "./text/chunker.js";
