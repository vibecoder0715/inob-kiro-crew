# inob Builder — Kiro Crew App (`skeleton` + `skeleton-tools`)

A lightweight **Kiro Crew App** that injects only the core **`inob` skeleton** and **`skeleton-tools`** — with zero showcase app bloat — so AI agents and developers in [Kiro Crew](https://github.com/kirodotdev/KiroCrew) can scaffold and customize interactive 2D/3D talking characters, games, and voice-driven companions.

- **Full showcase repo (Dr. Bonez + Slash It Out):** https://github.com/vibecoder0715/inob
- **Live web demo:** https://inob.onrender.com

---

## What Is Inside

- **`app.json`** — Kiro Crew App manifest (`inob-builder`) registering the specialist agent, modular skill, dashboard page, Node backend, and MCP agent tools.
- **`agents/inob-builder.json`** — Specialized builder agent pre-instructed to follow `AI.md` and `skills/inob-dev/`.
- **`skills/inob-dev/`** — Progressive-disclosure skill (`SKILL.md` + 7 focused guides: runtime API, Blender GLB/VRM & 2D sprites, LLM brains, voice/TTS, microphone STT/VAD, camera hand/pose tracking, Vite/Node/Tauri deployment).
- **`backend/server.mjs`** — Dependency-free Node backend serving `/health`, workspace inspection, character creation (`object.yaml`), boundary verification, asset validation, and `agentTools`.
- **`ui/`** — Pre-built Kiro Crew dashboard bundle (`ui/dist/index.mjs`) using `@kirocrew/app-sdk` and `@kirocrew/app-sdk/ui`.
- **`skeleton/`** — Core packages (`@inob/core`, `@inob/adapters`, `@inob/proxy`, `@inob/runtime`, `@inob/scan`) and blueprint `skeleton/objects/sample/sample.yaml`.
- **`skeleton-tools/`** — Optional helper packages (`@inob/tools`), Blender headless kit (`inob_kit.py`), procedural SFX synth, and workspace verification scripts.

---

## Install in Kiro Crew

Install from GitHub using the Kiro Crew CLI or App Store UI:

```bash
kirocrew app install https://github.com/vibecoder0715/inob-kiro-crew
kirocrew app enable inob-builder
```

Or install from a local clone:

```bash
git clone https://github.com/vibecoder0715/inob-kiro-crew.git
kirocrew app install /path/to/inob-kiro-crew
kirocrew app enable inob-builder
```

Once enabled:
1. Open **inob Builder** from the Kiro Crew sidebar to inspect workspace packages, scaffold character blueprints, and check boundaries.
2. Start a chat with **`@inob-builder`** and ask it to build a custom character or mini-game (for example: *"Create a cozy 3D fox desk companion with Kokoro voice fallback and webcam wave reactions"*).

---

## Agent Tools Exposed (`agentTools`)

When approved in Kiro Crew, agents gain these tools via `kirocrew-core`:

- `inob_builder_list_objects` — Scan `skeleton/objects` (and `sample.yaml`) for configured characters, models, voices, and brains.
- `inob_builder_create_object` — Scaffold `skeleton/objects/<id>/object.yaml` cleanly from `sample.yaml`.
- `inob_builder_check_boundaries` — Run `skeleton-tools/scripts/check-boundaries.mjs` to enforce package import boundaries.
- `inob_builder_validate_assets` — Validate objects and assets with `@inob/scan`.

---

## Local Development & Building

```bash
npm install
npm run build
npm test
npm run check:boundaries
npm run validate:assets
```

To rebuild the Kiro Crew UI dashboard bundle (`ui/dist/index.mjs`):

```bash
cd ui
npm install
npm run typecheck
npm run build
```

To scaffold a new character object from the terminal:

```bash
npm run new:object -- my-character "My Character"
```

---

## License

Code in this repository is licensed under the **MIT License** ([LICENSE](LICENSE)). See [ASSETS-LICENSE.md](ASSETS-LICENSE.md) for asset guidelines.
