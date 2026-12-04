---
name: inob-dev
description: >-
  Build, customize, and expand interactive 3D/2D AI character apps on the inob skeleton.
  Use whenever adding or editing an object.yaml character, wiring @inob/runtime or ObjectHandle,
  configuring LLM brains (Ollama/Gemini/OpenAI/Anthropic), setting up TTS voices (Web Speech,
  GPT-SoVITS, Kokoro, ElevenLabs), adding microphone STT/VAD, integrating webcam hand tracking,
  exporting Blender GLB/VRM/sprite models, or packaging with Vite/Node/Tauri.
---

# `inob-dev` — Expanding & Customizing `inob`

Read **only** the reference file(s) below that match what the user asked you to build. Do not load all references at once.

## Quick Rules (Always Follow)

1. **`object.yaml` = traits only** (`name`, `id`, `model`, `tags`, `idle_action`, `procedural`, `alias`, `persona`, `brain`, `ai`, `voice`, `sounds`). Never add old rules-engine keys (`on`, `when`, `state`, `timers`, `decide`, `decider`, `replies`, `barks`, `fanout`).
2. **App logic lives in TypeScript** — HP, scores, quizzes, offline fallbacks (`ai_failed` → `obj.say()`), and multi-object messages (`rt.broadcast()`).
3. **Import `@inob/*` public exports only** — never deep-import `/src/` or `/dist/`, never use relative paths into `skeleton/` or `skeleton-tools/packages/`, and never import `three` or `pixi.js` directly in app code when `@inob/adapters/render` already handles it. Core engine comes from `skeleton/` (`@inob/core`, `@inob/runtime`, `@inob/adapters/{render,llm,tts}`, `@inob/proxy/*`, `@inob/scan`), and optional external tools come from `skeleton-tools/` (`@inob/tools/{stt,vision,tts,ui}`).
4. **Never commit raw API keys** — user objects live in gitignored `skeleton/objects/` (only `skeleton/objects/sample/sample.yaml` is committed).
5. **Verify after edits:** `npm run check:boundaries`, `npm run build`, `npm test`, `npm run validate:assets`.

## Reference Index (Read On Demand)

| If the user wants to... | Read ONLY this file |
|---|---|
| Wire `createRuntime`, `ObjectHandle`, events, `askAI`, `say`, `broadcast`, pause/resume | [references/runtime-api.md](references/runtime-api.md) |
| Export or configure Blender `.glb`, `.vrm` + `.vrma` clips, or 2D Aseprite/TexturePacker sprites | [references/blender-vrm.md](references/blender-vrm.md) |
| Add or switch AI models (`ollama`, `gemini`, `openai`, `anthropic`, `groq`, `think: false`, fallbacks) | [references/llm-brains.md](references/llm-brains.md) |
| Configure character voices (`webspeech`, `gpt-sovits`, `kokoro`, `alltalk`, `elevenlabs`, `openai`, mood clips, lip sync) | [references/voice-tts.md](references/voice-tts.md) |
| Add microphone speech-to-text, echo-free muting, Silero VAD barge-in, or local Whisper | [references/stt-mic.md](references/stt-mic.md) |
| Add webcam hand tracking (`createCameraPipeline`, MediaPipe Hands, gestures, mouse/keyboard fallback) | [references/camera-vision.md](references/camera-vision.md) |
| Mount `inobServerPlugin` in Vite, run the standalone Node server, Express/Fastify, or wrap in Tauri v2 | [references/tauri-desktop.md](references/tauri-desktop.md) |
| Add a reusable chat input box or safe display-span renderer | Import `createChatBox` / `appendDisplaySpans` from `@inob/tools/ui` |
