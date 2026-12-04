# Desktop app, standalone server, and production

The object server is not tied to Vite. Three ways to run it:

| Setup | How |
|---|---|
| Development (Vite app) | Add `inobServerPlugin({ objectsDir })` from `@inob/proxy/vite` to your app's `vite.config.ts` |
| Standalone API server | `npm run serve` (serves `skeleton/objects`), or `startServer()` from `@inob/proxy/dev-server` |
| Production / non-Vite | `node skeleton/packages/inob-proxy/dist/dev-server.js --objects skeleton/objects --static dist --port 8787` |

```ts
// vite.config.ts in your own app
import { defineConfig } from "vite";
import { inobServerPlugin } from "@inob/proxy/vite";
export default defineConfig({ plugins: [inobServerPlugin({ objectsDir: "../objects" })] });
```

```bash
# a built frontend + the object server + /api on one port
node skeleton/packages/inob-proxy/dist/dev-server.js --objects objects --static dist --port 8787
```

Express, Fastify (with `@fastify/middie`), or a plain `http` server can mount the same middleware:

```ts
import { createInobServer } from "@inob/proxy";
const inob = await createInobServer({ objectsDir: "objects", watch: true });
app.use(inob.middleware);   // serves /api/*
```

When the page is served from another origin, allow it explicitly: `--allow-origin https://app.example`
(or `allowedOrigins: [...]`). `--hosted` also refuses POSTs (AI and voice calls) that carry no allowed `Origin` header.

## Tauri v2

The app is a static Vite build, so Tauri can wrap it, for example as a transparent desktop pet.

```bash
npm i -D @tauri-apps/cli
npx tauri init          # frontend dist: ../project-1/dist, dev url: http://localhost:5173
```

```json
{ "app": { "windows": [{ "title": "inob", "width": 420, "height": 520, "transparent": true, "decorations": false, "alwaysOnTop": true }] } }
```

Use `createStage(el, { background: null })` and `html, body { background: transparent }`.

Keys live in `object.yaml` on the machine that runs the server. For a desktop app, run the
standalone server as a Tauri sidecar bound to `127.0.0.1`, start it with
`--allow-origin tauri://localhost`, and point the runtime at it with `createRuntime({ serverUrl })`.
Do not bundle an `/objects` folder that holds real keys into an app you distribute.
