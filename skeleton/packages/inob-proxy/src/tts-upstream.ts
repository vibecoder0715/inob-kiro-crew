// Server-side voice synthesis: GPT-SoVITS (with the real reference clip path on disk), AllTalk,
// Kokoro-FastAPI (OpenAI-compatible), OpenAI, and ElevenLabs. Keys and URLs come from object.yaml.
import { isLocalUrl, type FetchLike } from "@inob/adapters/llm";
import type { ServerVoice } from "./object-registry.js";
import type { TtsErrorCode } from "./types.js";
export class TtsError extends Error {
  constructor(public code: TtsErrorCode, message: string) { super(message); this.name = "TtsError"; }
}
export const TTS_TIMEOUT_MS = 30_000;
export const DEFAULT_URLS = { "gpt-sovits": "http://127.0.0.1:9880", alltalk: "http://127.0.0.1:7851", kokoro: "http://127.0.0.1:8880/v1" } as const;
const trim = (u: string) => u.replace(/\/+$/, "");
export interface Synthesized { bytes: Uint8Array; contentType: string }
async function call(fetchFn: FetchLike, url: string, init: RequestInit, label: string, secret?: string): Promise<Response> {
  let res: Response;
  try { res = await fetchFn(url, init); } catch (e) {
    if ((init.signal as AbortSignal | undefined)?.aborted) throw new TtsError("timeout", `${label}: no audio within ${TTS_TIMEOUT_MS / 1000} s`);
    const at = isLocalUrl(url) ? ` at ${new URL(url).origin}` : "";
    const code = String((e as { cause?: { code?: string } })?.cause?.code ?? "");
    throw new TtsError("tts_unreachable", `${label} is not reachable${at}${code ? ` (${code})` : ""}: is the voice server running?`);
  }
  if (res.ok) return res;
  let detail = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 160);
  if (secret) detail = detail.split(secret).join("***");
  if (res.status === 401 || res.status === 403) throw new TtsError("auth_error", `${label} rejected the api_key (HTTP ${res.status})`);
  throw new TtsError("provider_error", `${label} HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
}
async function bytesOf(res: Response, fallbackType: string): Promise<Synthesized> {
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!bytes.byteLength) throw new TtsError("provider_error", "the voice server returned empty audio");
  return { bytes, contentType: res.headers.get("content-type")?.split(";")[0] || fallbackType };
}
export async function synthesize(v: ServerVoice, text: string, fetchFn: FetchLike, outer?: AbortSignal): Promise<Synthesized> {
  const signal = outer ? AbortSignal.any([outer, AbortSignal.timeout(TTS_TIMEOUT_MS)]) : AbortSignal.timeout(TTS_TIMEOUT_MS);
  const json = (body: unknown, headers: Record<string, string> = {}): RequestInit =>
    ({ method: "POST", signal, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  switch (v.provider) {
    case "gpt-sovits": {
      if (!v.refAudioPath) throw new TtsError("ref_audio_missing", "gpt-sovits needs voice.ref_audio (a 3–10 s clip in the object folder) and voice.ref_text");
      const base = trim(v.base_url ?? DEFAULT_URLS["gpt-sovits"]);
      const lang = v.text_lang ?? "en";
      const res = await call(fetchFn, `${base}/tts`, json({
        text, text_lang: lang, ref_audio_path: v.refAudioPath, prompt_text: v.refText ?? "", prompt_lang: v.prompt_lang ?? lang,
        media_type: "wav", streaming_mode: false, text_split_method: "cut5", batch_size: 1, speed_factor: v.speed ?? 1,
      }), "GPT-SoVITS");
      return bytesOf(res, "audio/wav");
    }
    case "alltalk": {
      const base = trim(v.base_url ?? DEFAULT_URLS.alltalk);
      const form = new URLSearchParams({
        text_input: text, text_filtering: "standard", character_voice_gen: v.voice_id ?? "female_01.wav", narrator_enabled: "false",
        language: v.text_lang ?? "en", output_file_name: "inob", output_file_timestamp: "true", autoplay: "false",
      });
      const res = await call(fetchFn, `${base}/api/tts-generate`, { method: "POST", signal, body: form }, "AllTalk");
      const j = (await res.json().catch(() => ({}))) as { output_file_url?: string };
      if (!j.output_file_url) throw new TtsError("provider_error", "AllTalk returned no output_file_url");
      return bytesOf(await call(fetchFn, new URL(j.output_file_url, base + "/").href, { signal }, "AllTalk"), "audio/wav");
    }
    case "kokoro": {
      const base = trim(v.base_url ?? DEFAULT_URLS.kokoro);
      const url = /\/v1$/.test(base) ? `${base}/audio/speech` : `${base}/v1/audio/speech`;
      const res = await call(fetchFn, url, json({ model: v.model ?? "kokoro", input: text, voice: v.kokoro_voice ?? "af_heart", response_format: "mp3", speed: v.speed ?? 1 },
        v.api_key ? { authorization: `Bearer ${v.api_key}` } : {}), "Kokoro", v.api_key);
      return bytesOf(res, "audio/mpeg");
    }
    case "openai": {
      if (!v.api_key && !v.base_url) throw new TtsError("no_api_key", "openai voice needs voice.api_key in object.yaml");
      const base = trim(v.base_url ?? "https://api.openai.com/v1");
      const res = await call(fetchFn, `${base}/audio/speech`, json({ model: v.model ?? "gpt-4o-mini-tts", voice: v.voice_id ?? "alloy", input: text, response_format: "mp3", ...(v.speed ? { speed: v.speed } : {}) },
        v.api_key ? { authorization: `Bearer ${v.api_key}` } : {}), "OpenAI TTS", v.api_key);
      return bytesOf(res, "audio/mpeg");
    }
    case "elevenlabs": {
      if (!v.api_key) throw new TtsError("no_api_key", "elevenlabs voice needs voice.api_key in object.yaml");
      const base = trim(v.base_url ?? "https://api.elevenlabs.io");
      const id = encodeURIComponent(v.voice_id ?? "21m00Tcm4TlvDq8ikWAM");
      const res = await call(fetchFn, `${base}/v1/text-to-speech/${id}?output_format=mp3_44100_128`, json({ text, model_id: v.model ?? "eleven_flash_v2_5" },
        { "xi-api-key": v.api_key, accept: "audio/mpeg" }), "ElevenLabs", v.api_key);
      return bytesOf(res, "audio/mpeg");
    }
    default:
      throw new TtsError("no_server_voice", `voice provider "${v.provider}" runs in the browser, not on the server`);
  }
}
