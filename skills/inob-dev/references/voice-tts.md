# Voices

Each object gets its own voice chain: its configured voice, then a browser voice (`fallback`).
A sentence that fails, or does not start in time, moves to the next voice. If every voice fails,
the subtitle still shows. `voice: none` (or `fallback: false`) makes a silent, text-only object.

Speech is pipelined. The first sentence is spoken while the AI is still writing, and the next two
sentences are synthesized while the current one plays, so there is no gap between sentences. The
subtitle appears when its audio starts.

| provider | runs | needs |
|---|---|---|
| `webspeech` | browser | nothing (voice depends on the OS) |
| `gpt-sovits` | your GPT-SoVITS server | `base_url`, `ref_audio`, `ref_text` |
| `kokoro` | Kokoro-FastAPI server (`base_url`), or in the browser on opt-in | `kokoro_voice` |
| `alltalk` | your AllTalk server | `base_url`, `voice_id` (voice file) |
| `elevenlabs` | cloud, through the inob server | `api_key`, `voice_id` |
| `openai` | cloud (or an OpenAI-compatible TTS via `base_url`) | `api_key`, `voice_id` |

Keys, URLs, and reference clips stay on the server. The browser only sends
`{ objectId, text, voiceOverride? }` to `/api/tts`.

## GPT-SoVITS (tested setup)

Tested on Windows 11, RTX 5060 Laptop (8 GB), with GPT-SoVITS from GitHub (Nov 2026) and a
community GPT-SoVITS v2 character model (GPT `.ckpt` + SoVITS `.pth` + a 5 s reference clip).

```powershell
git clone --depth 1 https://github.com/RVC-Boss/GPT-SoVITS.git
cd GPT-SoVITS
uv venv --python 3.11 .venv
# torch 2.7.0: newer torchaudio loads audio only through TorchCodec, which has no Windows CUDA wheel
uv pip install --python .venv\Scripts\python.exe torch==2.7.0 torchaudio==2.7.0 --index-url https://download.pytorch.org/whl/cu128
uv pip install --python .venv\Scripts\python.exe -r extra-req.txt --no-deps
uv pip install --python .venv\Scripts\python.exe -r requirements.txt resampy   # resampy is missing from requirements.txt
```

Base models (about 1.1 GB) from https://huggingface.co/lj1995/GPT-SoVITS into
`GPT_SoVITS/pretrained_models/`: `chinese-hubert-base/`, `chinese-roberta-wwm-ext-large/`, and
`gsv-v2final-pretrained/s1bert25hz-5kh-longer-epoch=12-step=369668.ckpt` + `s2G2333k.pth`. Unzip
`G2PWModel.zip` into `GPT_SoVITS/text/` and `nltk_data.zip` into `.venv/` (both from
`XXXXRT/GPT-SoVITS-Pretrained`). Create the empty folder
`GPT_SoVITS/pretrained_models/fast_langdetect`; the language detector downloads into it on first
use.

Point a config at your character weights and start the API:

```yaml
# voices/my-voice/tts_infer.yaml
custom:
  bert_base_path: GPT_SoVITS/pretrained_models/chinese-roberta-wwm-ext-large
  cnhuhbert_base_path: GPT_SoVITS/pretrained_models/chinese-hubert-base
  device: cuda
  is_half: true
  version: v2
  t2s_weights_path: voices/my-voice/my-voice-e10.ckpt
  vits_weights_path: voices/my-voice/my-voice_e10_s210.pth
```

```powershell
$env:PYTHONUTF8 = "1"
.venv\Scripts\python.exe api_v2.py -a 127.0.0.1 -p 9880 -c voices/my-voice/tts_infer.yaml
```

Then in the object folder:

```yaml
voice:
  provider: gpt-sovits
  base_url: http://127.0.0.1:9880
  ref_audio: voice/ref.wav        # the model's reference clip, copied into this object folder
  ref_text: voice/ref.txt         # its exact transcript
  text_lang: en                   # language of the replies
  prompt_lang: zh                 # language of the reference clip (defaults to text_lang)
```

The server sends GPT-SoVITS the real path of `voice/ref.wav` on disk, after checking that it is
inside the object folder. Measured on the setup above: about 3.5–4.5 s per sentence once warm (the
first request after start takes 20–30 s), cross-lingual English from a Chinese reference clip.

**Mood voices.** Put more clips next to the first one (`voice/sad.wav` + `voice/sad.txt`) and pick
one per line:

```ts
await obj.say("Oh no, that is so sad.", { refAudio: "voice/sad.wav" });
await obj.askAI(text, { voiceOverride: { refAudio: "voice/happy.wav" } });
```

Use only your own voice, or a voice you are licensed to use, as a reference. Community character
models are trained on game voice lines; keep them for private, local use.

## Kokoro

- **Server:** run [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) and set
  `base_url: http://127.0.0.1:8880/v1` and `kokoro_voice: af_heart`.
- **In the browser** (no server, ~100 MB one-time download): ask the user first, then pass the
  module to the voice chain:

```ts
import { buildToolsVoiceChain } from "@inob/tools/tts";
const rt = createRuntime({ stage, transports: {
  tts: (voice, ctx) => buildToolsVoiceChain(voice, { kokoro: () => import("kokoro-js") }),
} });
```

## Cloud voices

```yaml
voice: { provider: elevenlabs, api_key: "...", voice_id: 21m00Tcm4TlvDq8ikWAM }
voice: { provider: openai, api_key: "sk-...", voice_id: alloy, model: gpt-4o-mini-tts }
```

## Errors

`/api/tts` answers with a code: `tts_unreachable` (the voice server is not running; the message
names the URL), `ref_audio_missing`, `auth_error`, `no_api_key`, `timeout`, `provider_error`. The
runtime then falls back to the browser voice and emits an `error` event with code `W_TTS`.

## Lip sync

Audio voices give the runtime an audio node, and its volume drives the mouth: `aa` / `ih` / `ou`
for VRM and GLB, the `mouth_open` (or `talk`) tag for sprites. Web Speech has no audio node, so the
mouth moves at a talking rhythm instead.
