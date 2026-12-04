// Wire types shared by the server and the browser client. No Node imports here.
import type { Manifest, PublicObjectConfig } from "@inob/core";
export interface PublicObjectSummary {
  id: string;
  name: string;
  tags: string[];
  /** Folder name under /objects. */
  folder: string;
  model_type: Manifest["model_type"];
  has_ai: boolean;
  voice_provider: string;
}
export interface PublicObjectMeta {
  id: string;
  folder: string;
  /** object.yaml without api_key / base_url values. */
  config: PublicObjectConfig;
  manifest: Manifest;
  /** Resolved persona text (inline, or read from persona.md in the folder). */
  persona: string;
}
export interface ObjectLoadError { folder: string; code: string; message: string }
export interface ObjectsListResponse { objects: PublicObjectSummary[]; errors: ObjectLoadError[] }
export type AiErrorCode =
  | "connection_refused" | "timeout" | "rate_limit" | "auth_error" | "invalid_model" | "provider_error"
  | "no_api_key" | "unknown_provider" | "empty_reply" | "no_brain" | "ai_disabled" | "unknown_object"
  | "bad_request" | "too_large" | "network" | "aborted" | "forbidden_origin" | "rate_limit_ip" | "daily_cap";
export const RETRYABLE: ReadonlySet<string> = new Set(["connection_refused", "timeout", "rate_limit", "provider_error", "empty_reply", "network", "rate_limit_ip"]);
export interface ChatMessageWire { role: "system" | "user" | "assistant"; content: string }
export interface LlmRequest {
  objectId: string;
  messages: ChatMessageWire[];
  max_tokens?: number | undefined;
  /** Narrow or tune the object's own brain chain. Providers, keys, and URLs always come from object.yaml. */
  brainOverride?: { entries?: number[] | undefined; temperature?: number | undefined; think?: boolean | undefined } | undefined;
}
/** One brain entry that was tried and failed. `at` is shown only for local URLs. */
export interface BrainAttempt { provider: string; model: string; code: AiErrorCode; message: string; at?: string }
export interface VoiceOverrideWire { refAudio?: string | undefined; refText?: string | undefined; voiceId?: string | undefined; textLang?: string | undefined }
export interface TtsRequest { objectId: string; text: string; voiceOverride?: VoiceOverrideWire | undefined }
export type TtsErrorCode =
  | "tts_unreachable" | "auth_error" | "no_api_key" | "ref_audio_missing" | "bad_request" | "no_server_voice"
  | "timeout" | "provider_error" | "unknown_object" | "too_large" | "forbidden_origin" | "rate_limit_ip" | "daily_cap";
