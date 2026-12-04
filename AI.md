# AI.md — inob Builder (Kiro Crew Edition)

> **Purpose:** This repository is the lean Kiro Crew App packaging ONLY the core `inob` engine (`skeleton/`) and helper tools (`skeleton-tools/`). Showcase demos (`dr-bonez/` and `slash-it-out/`) have been removed so AI coding agents can scaffold fresh custom apps cleanly.

## Mandatory Reading Rules for AI Agents

1. **Read `skills/inob-dev/SKILL.md` first.** Load only the specific guide inside `skills/inob-dev/references/` that matches the user's request (`runtime-api.md`, `blender-vrm.md`, `llm-brains.md`, `voice-tts.md`, `stt-mic.md`, `camera-vision.md`, `tauri-desktop.md`).
2. **Never break package boundaries.** Run `npm run check:boundaries` (or `inob_builder_check_boundaries`) after code changes.
3. **Verify every change:**
   - `npm run build`
   - `npm test`
   - `npm run check:boundaries`
   - `npm run validate:assets` (or `inob_builder_validate_assets`)

## Repository Structure

```text
inob-kiro-crew/
├── app.json                 # Kiro Crew App manifest (inob-builder)
├── agents/inob-builder.json # Kiro Crew specialist agent
├── skills/inob-dev/         # Modular coding skill + 7 focused reference docs
├── backend/server.mjs       # Zero-dep Node backend & agentTools host
├── ui/                      # Kiro Crew dashboard React page -> ui/dist/index.mjs
├── skeleton/                # Core inob runtime, adapters, proxy, scanner, objects/sample
│   ├── packages/
│   │   ├── inob-core/       # @inob/core
│   │   ├── inob-adapters/   # @inob/adapters/{render,llm,tts}
│   │   ├── inob-proxy/      # @inob/proxy & @inob/proxy/client
│   │   └── inob-runtime/    # @inob/runtime
│   ├── tools/inob-scan/     # @inob/scan CLI & validator
│   ├── objects/sample/      # sample.yaml character blueprint
│   └── test/                # Skeleton runtime & security tests
└── skeleton-tools/          # External optional helpers, Blender kit, SFX synth, scripts
    ├── packages/inob-tools/ # @inob/tools/{vision,stt,tts,ui}
    ├── blender/             # Headless Blender 5.2 GLB/VRM kit
    ├── scripts/             # new-object, check-boundaries, optimize-models, shot, setup
    ├── sfx/                 # Deterministic procedural WAV synthesizer
    └── test/                # Tool unit tests + Kiro Crew manifest/backend checks
```

## Public Package Exports (Import Only These)

| Import specifier | Responsibility |
|---|---|
| `@inob/core` | YAML parsing, schema validation, prompt builder, `<think>` stream filter |
| `@inob/runtime` | `createRuntime`, `ObjectHandle`, events, `askAI`, `say`, `broadcast` |
| `@inob/adapters/render` | Three.js `.glb`/`.vrm` + `.vrma`, procedural anims, Pixi 2D sprites |
| `@inob/adapters/llm` | Ollama, Gemini, OpenAI, Anthropic, Groq, OpenAI-compatible SSE |
| `@inob/adapters/tts` | Web Speech, GPT-SoVITS, Kokoro, AllTalk, ElevenLabs, OpenAI TTS |
| `@inob/proxy` / `@inob/proxy/vite` / `@inob/proxy/client` | Server proxy, Vite dev middleware (`inobServerPlugin`), browser client |
| `@inob/scan` | Object discovery & schema/asset checks |
| `@inob/tools/vision` | MediaPipe Hands/Pose, swipe & body-dodge detection, mouse/key fallback |
| `@inob/tools/stt` | Echo-safe mic, Silero VAD, Web Speech STT, local Whisper |
| `@inob/tools/tts` | Extended TTS helpers + `ClipCache` |
| `@inob/tools/ui` | `createChatBox`, `appendDisplaySpans` |

## Key Invariants

- **`object.yaml` is declarative traits only** (`name`, `id`, `model`, `tags`, `idle_action`, `procedural`, `alias`, `persona`, `brain`, `ai`, `voice`, `sounds`). Application logic (game loops, HP, quizzes, fallbacks) lives in TypeScript.
- **No deep imports** into `/src/` or `/dist/`, and custom apps must import `@inob/adapters/render` rather than `three` or `pixi.js` directly.
- **Never commit secrets or user objects** — `.gitignore` keeps `skeleton/objects/` clean apart from `sample.yaml` and ignores `.env*`.
