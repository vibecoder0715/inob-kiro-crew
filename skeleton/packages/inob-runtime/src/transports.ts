// Injectable transports and sinks. Defaults talk to the inob server and the browser; tests and
// apps pass their own.
import type { PublicVoiceConfig } from "@inob/core";
import type { TtsChain } from "@inob/adapters/tts";
import type { LlmChunk, LlmRequest, ObjectsListResponse, PublicObjectMeta } from "@inob/proxy/client";
/** Same signature as `streamLlm` from `@inob/proxy/client`. */
export type LlmTransport = (serverUrl: string, body: LlmRequest, signal?: AbortSignal) => AsyncIterable<LlmChunk>;
export interface TtsContext { objectId: string; serverUrl: string }
/** Builds one object's voice chain. Default: buildVoiceChain with the server /tts route. */
export type TtsFactory = (voice: PublicVoiceConfig | "none" | undefined, ctx: TtsContext) => TtsChain;
/** Plays sound files (preloaded on add). Pausing it pauses every clip that is playing. */
export interface AudioSink {
  preload(url: string): void;
  play(url: string, opts?: { volume?: number }): void;
  pause?(): void;
  resume?(): void;
  stopAll?(): void;
  dispose?(): void;
}
export interface ObjectSource {
  list(serverUrl: string): Promise<ObjectsListResponse>;
  meta(serverUrl: string, id: string): Promise<PublicObjectMeta>;
}
export interface RuntimeTransports {
  llm?: LlmTransport;
  tts?: TtsFactory;
  audio?: AudioSink;
  objects?: ObjectSource;
}
export const htmlAudioSink = (): AudioSink => {
  const cache = new Map<string, HTMLAudioElement>();
  const playing = new Set<HTMLAudioElement>();
  const paused = new Set<HTMLAudioElement>();
  return {
    preload(url) {
      if (typeof Audio === "undefined" || cache.has(url)) return;
      const a = new Audio(url);
      a.preload = "auto";
      cache.set(url, a);
    },
    play(url, opts = {}) {
      if (typeof Audio === "undefined") return;
      const base = cache.get(url) ?? new Audio(url);
      const a = base.cloneNode(true) as HTMLAudioElement;
      if (opts.volume !== undefined) a.volume = Math.max(0, Math.min(1, opts.volume));
      playing.add(a);
      a.onended = () => playing.delete(a);
      void a.play().catch(() => playing.delete(a));
    },
    pause() { for (const a of playing) if (!a.paused) { a.pause(); paused.add(a); } },
    resume() { for (const a of paused) void a.play().catch(() => {}); paused.clear(); },
    stopAll() { for (const a of playing) a.pause(); playing.clear(); paused.clear(); },
    dispose() { this.stopAll?.(); cache.clear(); },
  };
};
