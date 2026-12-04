// Silero VAD plug via @ricky0123/vad-web (injected module; see skeleton/recipes/stt-vad.md).
// The microphone is opened only inside start() (Requirements 45.7, 62.1).
import { Listeners, type VadAdapter } from "./stt-adapter.js";

export interface VadWebModule {
  MicVAD: { new: (opts: Record<string, unknown>) => Promise<{ start(): void; pause(): void; destroy?(): void }> };
}

export function createSileroVad(load: () => Promise<VadWebModule>, opts: Record<string, unknown> = {}): VadAdapter {
  const startL = new Listeners<[]>();
  const endL = new Listeners<[Float32Array]>();
  let vad: Awaited<ReturnType<VadWebModule["MicVAD"]["new"]>> | null = null;
  return {
    async start() {
      if (!vad) {
        const mod = await load();
        vad = await mod.MicVAD.new({
          positiveSpeechThreshold: 0.6, minSpeechFrames: 3, redemptionFrames: 8, ...opts,
          onSpeechStart: () => startL.emit(),
          onSpeechEnd: (audio: Float32Array) => endL.emit(audio),
        });
      }
      vad.start();
    },
    stop() { vad?.pause(); },
    onSpeechStart: (cb) => startL.add(cb),
    onSpeechEnd: (cb) => endL.add(cb),
  };
}
