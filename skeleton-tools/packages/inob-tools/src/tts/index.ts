// @inob/tools/tts: re-exports core TTS adapters and adds browser Kokoro ONNX + ClipCache helpers.
import type { PublicVoiceConfig, VoiceConfig } from "@inob/core";
import { buildVoiceChain, type TtsChain, type VoiceChainOptions } from "@inob/adapters/tts";
import { kokoroTts, type KokoroModule } from "./local-tts.js";

export * from "@inob/adapters/tts";
export { kokoroTts, type KokoroModule } from "./local-tts.js";
export { ClipCache } from "./clip-cache.js";

export interface ToolsVoiceChainOptions extends VoiceChainOptions {
  /** Opt-in Kokoro in the browser (~100 MB download) for `provider: kokoro` without a base_url. */
  kokoro?: () => Promise<KokoroModule>;
}

const hasBaseUrl = (v: VoiceConfig | PublicVoiceConfig) =>
  "has_base_url" in v ? v.has_base_url : !!(v as VoiceConfig).base_url;

/** Extended buildVoiceChain supporting in-browser Kokoro ONNX fallback in addition to server + Web Speech voices. */
export function buildToolsVoiceChain(
  voice: VoiceConfig | PublicVoiceConfig | "none" | undefined,
  opts: ToolsVoiceChainOptions = {},
): TtsChain {
  if (voice !== "none" && voice?.provider === "kokoro" && !hasBaseUrl(voice) && opts.kokoro) {
    const extra = [kokoroTts(opts.kokoro, voice.kokoro_voice ?? "af_heart"), ...(opts.extra ?? [])];
    return buildVoiceChain(voice, { ...opts, extra });
  }
  return buildVoiceChain(voice, opts);
}
