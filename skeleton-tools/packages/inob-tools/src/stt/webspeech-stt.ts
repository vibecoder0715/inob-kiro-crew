// Web Speech API speech-to-text: partial + final transcripts, clear errors, and a mute switch so
// a character's own voice coming out of the speakers is not heard as user speech.
import { Listeners, sttError, type SttAdapter, type SttError } from "./stt-adapter.js";
interface RecognitionLike {
  lang: string; continuous: boolean; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}
type RecognitionCtor = new () => RecognitionLike;
function ctor(): RecognitionCtor | undefined {
  const g = globalThis as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return g.SpeechRecognition ?? g.webkitSpeechRecognition;
}
export const isWebSpeechSttSupported = (): boolean => !!ctor();
export class WebSpeechStt implements SttAdapter {
  readonly name = "webspeech";
  private rec: RecognitionLike | null = null;
  private partial = new Listeners<[string]>();
  private final = new Listeners<[string]>();
  private errors = new Listeners<[SttError]>();
  private listening = false;
  private muted = false;
  private restarts = 0;
  constructor(private lang = "en-US", private continuous = true) {}
  isAvailable(): boolean { return isWebSpeechSttSupported(); }
  get isListening(): boolean { return this.listening; }
  get isMuted(): boolean { return this.muted; }
  async start(): Promise<void> {
    const C = ctor();
    if (!C) {
      const e: SttError = { code: "not-supported", message: "Speech recognition is not available in this browser (try Chrome or Edge). Type instead.", fatal: true };
      this.errors.emit(e);
      throw new Error(e.message);
    }
    if (this.listening) return;
    const rec = new C();
    rec.lang = this.lang;
    rec.continuous = this.continuous;
    rec.interimResults = true;
    rec.onresult = (e) => {
      if (this.muted) return;                                    // the character is talking
      this.restarts = 0;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        const t = r[0].transcript.trim();
        if (r.isFinal) { if (t) this.final.emit(t); } else interim += t + " ";
      }
      if (interim.trim()) this.partial.emit(interim.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      const err = sttError(e.error);
      if (err.fatal) this.listening = false;                      // do not loop on a denied mic
      this.errors.emit(err);
    };
    rec.onend = () => {
      if (!this.listening || !this.continuous || this.rec !== rec) return;
      if (++this.restarts > 20) {                                 // the engine keeps dying: stop and say so
        this.listening = false;
        this.errors.emit({ code: "unknown", message: "Speech recognition keeps stopping; press Mic to try again.", fatal: true });
        return;
      }
      try { rec.start(); } catch { this.listening = false; }
    };
    this.rec = rec;
    this.listening = true;
    this.restarts = 0;
    try { rec.start(); } catch (e) {
      this.listening = false;
      const err: SttError = { code: "unknown", message: `could not start speech recognition: ${String((e as Error).message ?? e)}`, fatal: true };
      this.errors.emit(err);
      throw new Error(err.message);
    }
  }
  /** While muted, results are dropped; muting also discards the phrase being heard right now. */
  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    if (muted && this.rec && this.listening) { try { this.rec.abort(); } catch { /* not running */ } }   // onend restarts it
  }
  stop(): void {
    this.listening = false;
    const rec = this.rec;
    this.rec = null;
    try { rec?.stop(); } catch { /* not running */ }
  }
  onPartial(cb: (t: string) => void) { return this.partial.add(cb); }
  onFinal(cb: (t: string) => void) { return this.final.add(cb); }
  onError(cb: (e: SttError) => void) { return this.errors.add(cb); }
}
