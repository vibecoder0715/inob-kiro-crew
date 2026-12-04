# Microphone and speech-to-text

```ts
import { WebSpeechStt } from "@inob/tools/stt";

micButton.onclick = async () => {
  const stop = await rt.attachMic(new WebSpeechStt("en-US"), { target: () => selectedId });
};
rt.on("user_voice", ({ text, objectId }) => rt.object(objectId ?? "hu-tao")?.askAI(text));
rt.on("user_voice_partial", ({ text }) => showHearing(text));
rt.on("error", (e) => { if (e.code.startsWith("stt_")) showBanner(e.message); });
```

- The microphone opens only inside `attachMic()`, so call it from a click.
- **No echo loop.** While any object speaks, recognition is muted, and the phrase being heard is
  discarded. It listens again 350 ms after the speech ends (`unmuteDelayMs`).
- **Clear errors.** A denied permission, a missing microphone, a blocked speech service, or no
  network each come back as an `stt_<code>` error with a message a user can act on, and listening
  stops instead of looping.
- Web Speech is not available in every browser (Chrome and Edge have it; it needs a secure origin
  such as `http://localhost`, and in Chrome it sends audio to Google). Keep the text box.

## Barge-in with a VAD

With a voice activity detector, the user talking over a character stops it at once:

```ts
import { createSileroVad, WebSpeechStt } from "@inob/tools/stt";
const vad = createSileroVad(() => import("@ricky0123/vad-web"), { baseAssetPath: "/vad/", onnxWASMBasePath: "/ort/" });
await rt.attachMic(new WebSpeechStt(), { vad, target: () => selectedId });   // emits user_speaking, stops speech
```

## Local Whisper over HTTP

Run [whisper.cpp](https://github.com/ggml-org/whisper.cpp)'s server, or any OpenAI-compatible
transcription server (faster-whisper-server, speaches, LocalAI). Audio stays on your machine and
nothing is downloaded into the browser:

```ts
import { createSileroVad, HttpWhisperStt } from "@inob/tools/stt";
const vad = createSileroVad(() => import("@ricky0123/vad-web"));
const stt = new HttpWhisperStt(vad, { url: "http://127.0.0.1:8080/inference", format: "whisper.cpp" });
// OpenAI-compatible: { url: "http://127.0.0.1:8000/v1/audio/transcriptions", model: "Systran/faster-whisper-small" }
await rt.attachMic(stt, { vad, target: () => selectedId });
```

Each VAD speech segment is sent as a 16 kHz WAV. Do not put a cloud API key in `headers`: the
browser would see it.

## Whisper in the browser

`VadSegmentStt(vad, transcribe)` accepts any `(audio: Float32Array) => Promise<string>`, for
example Transformers.js Whisper in a Web Worker. Ask the user before the model download.
