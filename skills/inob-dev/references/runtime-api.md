# Runtime API

```ts
import { createRuntime } from "@inob/runtime";
const rt = createRuntime({
  serverUrl: "/api",                                   // default: the dev server on the same origin
  stage,                                               // omit for a headless runtime
  features: { ai: true, tts: true, mic: true, camera: true },
  motion: { mode: "next_input", windowMs: 6000 },
});
```

## Runtime

| Method | What it does |
|---|---|
| `loadAllObjects()` | Load every object in `/objects`. An empty folder loads nothing, with no error. |
| `addObject(id)` / `addObjectsByTag(tags)` / `removeObject(id)` | Load or unload single objects. |
| `listAvailable()` | What the server found, without loading it. |
| `object(id)` / `objects()` | Handles of loaded objects. |
| `on(event, fn)` | Subscribe; returns an unsubscribe function. A throwing listener never breaks the runtime. |
| `broadcast(name, payload, { except?, to?, from? })` | Explicit message to other objects (`obj.onMessage`). |
| `userText(text, objectId?)` | Report typed input (emits `user_text`). |
| `attachMic(stt, { target, vad?, bargeIn?, muteWhileSpeaking?, unmuteDelayMs? })` | Wire speech-to-text. Returns `stop()`. |
| `reportMotion(motion)` | Hit-test a camera/pointer motion, emit `motion`, queue it for the next prompt. |
| `motions` | The MotionPromptBuffer (`peek()`, `take()`, `onFlush()`, `clear()`). |
| `stopAllSpeech()`, `pause()`, `resume()`, `isPaused()` | Pausing freezes the stage and pauses speech and sound effects. A hidden tab pauses too. |
| `idle()`, `dispose()` | Wait until nothing speaks or thinks; tear down. |

## ObjectHandle

| Member | What it does |
|---|---|
| `play(action, { loop?, hold? })` | Play a clip or procedural motion (alias names work). Unknown names return `false` and emit an `error`. |
| `setFace(expression, weight = 1)` | Morph target, VRM expression, or sprite tag. |
| `highlight(part, on = true)`, `detach(part)`, `attach(part)` | Parts from the model. |
| `playSound(name, { volume? })` | A clip from this object's `sounds`, from its own folder only. |
| `say(text, { refAudio?, refText?, voiceId?, priority?, saveToHistory?, interrupt? })` | Speak text without the AI. Resolves when spoken. |
| `askAI(text, { motionContext?, extraContext?, instruction?, events?, saveToHistory?, speak?, voiceOverride?, maxTokens?, temperature? })` | Ask this object's brain. Resolves with `{ ok: true, text, provider, model, tags }` or `{ ok: false, code, message, retryable, attempts }`. |
| `cancelAI()`, `stopSpeaking()` | Stop the reply being written / spoken. |
| `addContext(note)`, `clearContext()` | Silent notes for the next AI reply, used once. |
| `onMessage(fn)` | Receive `rt.broadcast()` messages. |
| `actions`, `expressions`, `parts`, `sounds`, `history`, `context`, `hasAI`, `isSpeaking`, `isThinking`, `clearHistory()` | Introspection. |
| `config`, `manifest`, `persona`, `render` | The sanitized object.yaml (no keys), the scanned model, the persona text, the renderer. |

A new `askAI()` on the same object cancels the previous one quietly (it resolves with
`code: "aborted"`, and no `ai_failed` is emitted).

## Events

| Event | Payload |
|---|---|
| `click` | `{ objectId, part, x, y }`: the front-most object only (2D before 3D, then the nearest 3D hit) |
| `motion` | `{ objectId, gesture, summary, motion }` |
| `user_text`, `user_voice` | `{ text, objectId }` |
| `user_voice_partial` | `{ text }` |
| `user_speaking` | `{ objectId }`: VAD heard the user; speech was stopped (barge-in) |
| `ai_start`, `ai_loading`, `ai_thinking` | `{ objectId, requestId, ... }` |
| `ai_token` | `{ objectId, requestId, text }`: visible text as it streams |
| `ai_tag` | `{ objectId, requestId, kind, value }`: `action`/`face`/`part` are already applied; `event` tags are yours |
| `ai_reply` | `{ objectId, requestId, text, provider, model }` |
| `ai_failed` | `{ objectId, requestId, code, message, retryable, attempts }` |
| `speech_start`, `speech_end` | `{ objectId, utteranceId, kind, reason? }`: one end per start; `reason` is `done`, `stopped`, or `text_only` |
| `subtitle` | `{ objectId, name, text, display, subtitleOnly, utteranceId }`: shown when the audio starts. Render `display` with text nodes only. |
| `objects`, `message`, `lifecycle`, `error` | Object added/removed, broadcasts, pause/resume, warnings and errors (`code`, `message`) |

## Speech order

One object speaks at a time. Replies to the user (`priority: "user"`, the `askAI` default)
interrupt another object's `say()` lines (`"normal"`). `"low"` lines become subtitles when someone
else is talking.
