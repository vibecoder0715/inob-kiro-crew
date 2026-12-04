// Kokoro in the browser (Apache-2.0, ~100 MB one-time download). Injected module, so the tools
// package does not depend on kokoro-js. Nothing downloads until the first sentence: call only after opt-in.
//   buildToolsVoiceChain(voice, { kokoro: () => import("kokoro-js") })
// For a Kokoro server (Kokoro-FastAPI) set voice.base_url instead; the server route handles it.
import { AudioTts, type TtsAdapter } from "@inob/adapters/tts";

/** The subset of kokoro-js used here. */
export interface KokoroModule {
  KokoroTTS: {
    from_pretrained(
      id: string,
      opts: Record<string, unknown>,
    ): Promise<{ generate(text: string, o: { voice: string }): Promise<{ toWav(): ArrayBuffer }> }>;
  };
}

export function kokoroTts(
  load: () => Promise<KokoroModule>,
  voice = "af_heart",
  modelId = "onnx-community/Kokoro-82M-v1.0-ONNX",
): TtsAdapter {
  let model: Promise<Awaited<ReturnType<KokoroModule["KokoroTTS"]["from_pretrained"]>>> | null = null;
  return new AudioTts(
    "kokoro",
    async (text) => {
      model ??= load().then((m) => m.KokoroTTS.from_pretrained(modelId, { dtype: "q8", device: "wasm" }));
      const audio = await (await model).generate(text, { voice });
      return audio.toWav();
    },
    { startTimeoutMs: 60_000 },
  );
}
