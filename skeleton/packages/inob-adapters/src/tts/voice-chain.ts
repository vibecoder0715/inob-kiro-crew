// Voice chain: the object's voice -> optional extras -> browser fallback voice.
// A sentence that fails, or does not start in time, falls to the next adapter. If every adapter
// fails the sentence is display-only and the next sentence continues.
import type { PublicVoiceConfig, VoiceConfig } from "@inob/core";
import type { SpeakOptions, TtsAdapter, TtsChain, VoiceOverride } from "./tts-adapter.js";
import { WebSpeechTts } from "./webspeech-tts.js";
import { AudioTts } from "./audio-tts.js";
import { resolveVoice } from "./voice-presets.js";
export const START_TIMEOUT_MS = 3000;
/** Providers synthesized by the server (keys, URLs, and reference clips stay there). */
export const SERVER_VOICES = new Set(["gpt-sovits", "alltalk", "elevenlabs", "openai"]);
export interface ServerTtsRequest { text: string; voiceOverride?: VoiceOverride | undefined }
/** POST /tts for this object. Returns encoded audio. */
export type ServerTtsTransport = (req: ServerTtsRequest, signal?: AbortSignal) => Promise<ArrayBuffer>;
export interface VoiceChainOptions {
  /** The server /tts route for this object. Without it, server voices are skipped. */
  serverTts?: ServerTtsTransport;
  /** Extra adapters tried after the configured voice and before the fallback voice. */
  extra?: TtsAdapter[];
  /** Override the Web Speech fallback (tests). */
  webSpeech?: TtsAdapter;
}
/** An ordered chain of adapters; the first that starts within its start timeout wins. */
export function chainOf(adapters: TtsAdapter[], startTimeoutMs = START_TIMEOUT_MS): TtsChain {
  let active: TtsAdapter | null = null;
  return {
    adapters: adapters.map((a) => a.name),
    async speakSentence(text: string, opts: SpeakOptions, signal?: AbortSignal) {
      for (const a of adapters) {
        if (signal?.aborted) return { displayOnly: true };
        if (!a.isAvailable()) continue;
        const ac = new AbortController();
        const onAbort = () => ac.abort();
        signal?.addEventListener("abort", onAbort, { once: true });
        let started = false;
        const limit = a.startTimeoutMs ?? startTimeoutMs;
        try {
          active = a;
          await new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => { if (!started) { ac.abort(); reject(new Error(`${a.name}: no audio within ${limit} ms`)); } }, limit);
            a.speak(text, {
              ...opts,
              onStart: () => { started = true; clearTimeout(timer); opts.onStart?.(); },
              onEnd: () => { clearTimeout(timer); resolve(); },
              onError: (e) => { clearTimeout(timer); reject(e); },
            }, ac.signal).then(() => { clearTimeout(timer); resolve(); }, (e) => { clearTimeout(timer); reject(e); });
          });
          return { displayOnly: false, adapter: a.name };
        } catch (e) {
          a.stop();
          if (signal?.aborted) return { displayOnly: true };
          if (started) { opts.onError?.(e); return { displayOnly: false, adapter: a.name }; } // failed mid-sentence: do not repeat it
          opts.onError?.(e);
        } finally {
          signal?.removeEventListener("abort", onAbort);
          if (active === a) active = null;
        }
      }
      return { displayOnly: true };
    },
    prefetch(text, override) {
      const a = adapters.find((x) => x.isAvailable());
      a?.prefetch?.(text, override);
    },
    stop() { for (const a of adapters) a.stop(); },
    pause() { active?.pause?.(); },
    resume() { active?.resume?.(); },
  };
}
type AnyVoice = VoiceConfig | PublicVoiceConfig;
const hasBaseUrl = (v: AnyVoice) => ("has_base_url" in v ? v.has_base_url : !!(v as VoiceConfig).base_url);
/** Build one object's chain from its `voice` block. `voice: none` gives a silent, text-only chain. */
export function buildVoiceChain(voice: AnyVoice | "none" | undefined, opts: VoiceChainOptions = {}): TtsChain {
  if (voice === "none" || voice?.provider === "none") return chainOf([]);
  const list: TtsAdapter[] = [];
  if (voice && opts.serverTts && (SERVER_VOICES.has(voice.provider) || (voice.provider === "kokoro" && hasBaseUrl(voice)))) {
    const tts = opts.serverTts;
    let serverUnsupported = false;
    list.push(new AudioTts(
      voice.provider,
      async (text, signal, voiceOverride) => {
        try { return await tts({ text, voiceOverride }, signal); }
        catch (e) {
          const code = (e as { code?: string })?.code ?? "";
          if (code === "no_server_voice" || /no_server_voice|cloud mode/i.test(String((e as Error)?.message ?? e))) {
            serverUnsupported = true;
          }
          throw e;
        }
      },
      { available: () => !serverUnsupported },
    ));
  }
  list.push(...(opts.extra ?? []));
  const fb = voice?.fallback;
  if (fb !== false) list.push(opts.webSpeech ?? new WebSpeechTts(resolveVoice(fb)));
  return chainOf(list);
}
