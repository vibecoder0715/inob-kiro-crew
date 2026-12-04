// Web Speech API TTS with presets (Requirement 47). Results vary by OS and browser.
import type { SpeakOptions, TtsAdapter } from "./tts-adapter.js";
import { rankVoice, type ResolvedVoice } from "./voice-presets.js";

export const isWebSpeechTtsSupported = (): boolean =>
  typeof globalThis.speechSynthesis !== "undefined" && typeof globalThis.SpeechSynthesisUtterance !== "undefined";

export class WebSpeechTts implements TtsAdapter {
  readonly name = "webspeech";
  constructor(private voice: ResolvedVoice) {}

  isAvailable(): boolean { return isWebSpeechTtsSupported(); }

  speak(text: string, opts: SpeakOptions, signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      const synth = globalThis.speechSynthesis;
      const u = new SpeechSynthesisUtterance(text);
      u.pitch = this.voice.pitch;
      u.rate = this.voice.rate;
      u.lang = this.voice.lang;
      const voices = synth.getVoices();
      const i = rankVoice(voices, this.voice.lang, this.voice.hints);
      if (i >= 0) u.voice = voices[i]!;
      let started = false;
      u.onstart = () => { started = true; opts.onAudioNode?.(null); opts.onStart?.(); };
      u.onboundary = (e) => opts.onBoundary?.(e.charIndex);
      u.onend = () => { opts.onEnd?.(); resolve(); };
      u.onerror = (e) => {
        if (e.error === "interrupted" || e.error === "canceled") { opts.onEnd?.(); resolve(); return; }
        opts.onError?.(e); reject(new Error(`speech synthesis: ${e.error}`));
      };
      signal?.addEventListener("abort", () => { synth.cancel(); resolve(); }, { once: true });
      synth.speak(u);
      // Some engines never fire onstart when no voice exists: fail so the chain moves on.
      setTimeout(() => { if (!started && !synth.speaking) reject(new Error("speech synthesis did not start")); }, 3000);
    });
  }

  stop(): void { if (this.isAvailable()) globalThis.speechSynthesis.cancel(); }
  pause(): void { if (this.isAvailable()) globalThis.speechSynthesis.pause(); }
  resume(): void { if (this.isAvailable()) globalThis.speechSynthesis.resume(); }
}
