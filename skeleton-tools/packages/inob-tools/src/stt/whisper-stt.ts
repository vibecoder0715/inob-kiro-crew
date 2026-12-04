// Segment STT: a VAD finds speech segments, a transcriber turns each into text. Use
// HttpWhisperStt for a local whisper.cpp / faster-whisper server, or pass any Transcriber
// (for example Transformers.js Whisper in a worker).
import { Listeners, type SttAdapter, type SttError, type VadAdapter } from "./stt-adapter.js";
/** 16 kHz mono PCM in, text out. */
export type Transcriber = (audio: Float32Array) => Promise<string>;
export class VadSegmentStt implements SttAdapter {
  readonly name: string = "whisper";
  private finalL = new Listeners<[string]>();
  private partialL = new Listeners<[string]>();
  private errL = new Listeners<[SttError]>();
  private offs: (() => void)[] = [];
  private muted = false;
  constructor(private vad: VadAdapter, private transcribe: Transcriber) {}
  isAvailable(): boolean { return true; }
  async start(): Promise<void> {
    this.offs.push(this.vad.onSpeechStart(() => { if (!this.muted) this.partialL.emit("…"); }));
    this.offs.push(this.vad.onSpeechEnd(async (audio) => {
      if (this.muted) return;                         // the character was talking: not user speech
      try {
        const text = (await this.transcribe(audio)).trim();
        if (text && !this.muted) this.finalL.emit(text);
      } catch (e) {
        this.errL.emit({ code: "transcribe-failed", message: `transcription failed: ${String((e as Error)?.message ?? e)}`, fatal: false });
      }
    }));
    try { await this.vad.start(); } catch (e) {
      const err: SttError = { code: "audio-capture", message: `could not open the microphone: ${String((e as Error)?.message ?? e)}`, fatal: true };
      this.errL.emit(err);
      throw new Error(err.message);
    }
  }
  setMuted(muted: boolean): void { this.muted = muted; }
  stop(): void { this.vad.stop(); this.offs.forEach((f) => f()); this.offs = []; }
  onPartial(cb: (t: string) => void) { return this.partialL.add(cb); }
  onFinal(cb: (t: string) => void) { return this.finalL.add(cb); }
  onError(cb: (e: SttError) => void) { return this.errL.add(cb); }
}
/** 16-bit PCM WAV bytes from Float32 samples. */
export function encodeWav(samples: Float32Array, sampleRate = 16000): Uint8Array {
  const out = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i); };
  str(0, "RIFF"); v.setUint32(4, 36 + samples.length * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return out;
}
export interface HttpWhisperOptions {
  /**
   * Transcription endpoint. OpenAI-compatible servers (faster-whisper-server, speaches, LocalAI):
   * "http://127.0.0.1:8000/v1/audio/transcriptions". whisper.cpp server: "http://127.0.0.1:8080/inference".
   */
  url: string;
  /** "openai" (default) sends `model`; "whisper.cpp" sends `response_format=json` only. */
  format?: "openai" | "whisper.cpp";
  model?: string;
  language?: string;
  /** Extra headers. Do not put a cloud API key here: the browser would see it. */
  headers?: Record<string, string>;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
}
/** Transcriber that posts each segment as a WAV file to a local Whisper HTTP server. */
export function httpWhisperTranscriber(o: HttpWhisperOptions): Transcriber {
  const f = o.fetch ?? ((u: string, i: RequestInit) => fetch(u, i));
  return async (audio) => {
    const form = new FormData();
    form.append("file", new Blob([encodeWav(audio) as BlobPart], { type: "audio/wav" }), "speech.wav");
    form.append("response_format", "json");
    if ((o.format ?? "openai") === "openai") form.append("model", o.model ?? "whisper-1");
    if (o.language) form.append("language", o.language);
    const res = await f(o.url, { method: "POST", body: form, headers: o.headers ?? {} });
    if (!res.ok) throw new Error(`whisper server HTTP ${res.status}`);
    const j = (await res.json()) as { text?: string };
    return String(j.text ?? "");
  };
}
/**
 * Local Whisper over HTTP in three lines:
 *   const vad = createSileroVad(() => import("@ricky0123/vad-web"));
 *   const stt = new HttpWhisperStt(vad, { url: "http://127.0.0.1:8080/inference", format: "whisper.cpp" });
 *   rt.attachMic(stt, { vad, target: () => selectedId });
 */
export class HttpWhisperStt extends VadSegmentStt {
  override readonly name = "whisper-http";
  constructor(vad: VadAdapter, o: HttpWhisperOptions) { super(vad, httpWhisperTranscriber(o)); }
}
