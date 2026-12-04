// "Bytes in, audio out" TTS adapter: GPT-SoVITS, AllTalk, Kokoro, ElevenLabs, OpenAI through the
// server, or Kokoro in the browser. Playback goes through an AudioContext so lip sync gets an
// AudioNode. prefetch() synthesizes the next sentence while the current one plays. pause() and
// resume() affect only this adapter's sound, never other objects or sound effects.
import type { SpeakOptions, TtsAdapter, VoiceOverride } from "./tts-adapter.js";
/** Returns encoded audio (mp3/wav/ogg) for one sentence. */
export type AudioSource = (text: string, signal?: AbortSignal, override?: VoiceOverride) => Promise<ArrayBuffer>;
/** The AudioContext subset used here (a fake one works in tests). */
export interface AudioCtxLike {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: AudioNode;
  resume(): Promise<void>;
  decodeAudioData(b: ArrayBuffer): Promise<AudioBuffer>;
  createBufferSource(): AudioBufferSourceNode;
  createGain(): GainNode;
}
let sharedCtx: AudioCtxLike | null = null;
export function audioContext(): AudioCtxLike {
  sharedCtx ??= new AudioContext();
  return sharedCtx;
}
/** Tests: use a fake context. */
export function setAudioContext(ctx: AudioCtxLike | null): void { sharedCtx = ctx; }
const MAX_PREFETCH = 6;
const keyOf = (text: string, o?: VoiceOverride) => (o ? `${text}\u0000${JSON.stringify(o)}` : text);
interface Playing {
  buffer: AudioBuffer;
  gain: GainNode;
  src: AudioBufferSourceNode | null;
  startedAt: number;
  offset: number;
  paused: boolean;
  finish: () => void;
}
export interface AudioTtsOptions {
  available?: () => boolean;
  startTimeoutMs?: number;
  ctx?: () => AudioCtxLike;
}
export class AudioTts implements TtsAdapter {
  readonly startTimeoutMs: number;
  private cache = new Map<string, { buffer: Promise<AudioBuffer>; ac: AbortController }>();
  private playing: Playing | null = null;
  private ctxFn: () => AudioCtxLike;
  private available: () => boolean;
  constructor(readonly name: string, private source: AudioSource, o: AudioTtsOptions = {}) {
    this.available = o.available ?? (() => true);
    // Server voices synthesize a whole sentence before the first sample: allow time for that.
    this.startTimeoutMs = o.startTimeoutMs ?? 15_000;
    this.ctxFn = o.ctx ?? audioContext;
  }
  isAvailable(): boolean { return (this.ctxFn !== audioContext || typeof AudioContext !== "undefined") && this.available(); }
  /** Number of sentences synthesized ahead (tests, debugging). */
  get prefetched(): number { return this.cache.size; }
  prefetch(text: string, override?: VoiceOverride): void {
    const key = keyOf(text, override);
    if (this.cache.has(key) || !this.isAvailable()) return;
    if (this.cache.size >= MAX_PREFETCH) {
      const oldest = this.cache.keys().next().value as string;
      this.cache.get(oldest)?.ac.abort();
      this.cache.delete(oldest);
    }
    const ac = new AbortController();
    const buffer = this.load(text, ac.signal, override);
    buffer.catch(() => {});                       // a failed prefetch surfaces in speak()
    this.cache.set(key, { buffer, ac });
  }
  private async load(text: string, signal: AbortSignal, override?: VoiceOverride): Promise<AudioBuffer> {
    const bytes = await this.source(text, signal, override);
    if (!bytes.byteLength) throw new Error(`${this.name}: empty audio`);
    return this.ctxFn().decodeAudioData(bytes.slice(0));
  }
  async speak(text: string, opts: SpeakOptions, signal?: AbortSignal): Promise<void> {
    const ctx = this.ctxFn();
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const key = keyOf(text, opts.voiceOverride);
    const hit = this.cache.get(key);
    this.cache.delete(key);
    let buffer: AudioBuffer;
    if (hit) {
      const onAbort = () => hit.ac.abort();
      signal?.addEventListener("abort", onAbort, { once: true });
      try { buffer = await hit.buffer; } finally { signal?.removeEventListener("abort", onAbort); }
    } else {
      const ac = new AbortController();
      signal?.addEventListener("abort", () => ac.abort(), { once: true });
      buffer = await this.load(text, ac.signal, opts.voiceOverride);
    }
    if (signal?.aborted) return;
    await new Promise<void>((resolve) => {
      const gain = ctx.createGain();
      gain.connect(ctx.destination);
      const p: Playing = {
        buffer, gain, src: null, startedAt: 0, offset: 0, paused: false,
        finish: () => {
          if (this.playing === p) this.playing = null;
          try { gain.disconnect(); } catch { /* gone */ }
          opts.onEnd?.();
          resolve();
        },
      };
      this.playing = p;
      signal?.addEventListener("abort", () => this.stopPlaying(p), { once: true });
      opts.onAudioNode?.(gain);
      opts.onStart?.();
      this.startSource(p);
    });
  }
  private startSource(p: Playing): void {
    const ctx = this.ctxFn();
    const src = ctx.createBufferSource();
    src.buffer = p.buffer;
    src.connect(p.gain);
    src.onended = () => { if (p.src === src && !p.paused) p.finish(); };
    p.src = src;
    p.startedAt = ctx.currentTime;
    src.start(0, p.offset);
  }
  private stopPlaying(p: Playing): void {
    const src = p.src;
    p.src = null;
    p.paused = false;
    try { src?.stop(); } catch { /* not started */ }
    p.finish();
  }
  stop(): void {
    for (const e of this.cache.values()) e.ac.abort();
    this.cache.clear();
    if (this.playing) this.stopPlaying(this.playing);
  }
  pause(): void {
    const p = this.playing;
    if (!p || p.paused || !p.src) return;
    p.paused = true;
    p.offset += this.ctxFn().currentTime - p.startedAt;
    const src = p.src;
    p.src = null;
    try { src.stop(); } catch { /* not started */ }
  }
  resume(): void {
    const p = this.playing;
    if (!p || !p.paused) return;
    p.paused = false;
    if (p.offset >= p.buffer.duration) { p.finish(); return; }
    this.startSource(p);
  }
}
