#!/usr/bin/env node
// Standalone server for non-Vite setups (production, Tauri sidecar, another frontend):
// the same object host + /api routes, plus optional static files (a built app) with SPA fallback.
//   inob-server --objects ./objects --port 8787 [--host 127.0.0.1] [--static ./dist] [--allow-origin https://app.example]
import { createServer, type Server } from "node:http";
import { createReadStream } from "node:fs";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { resolveInside } from "@inob/scan";
import { createInobServer, type InobServer, type InobServerOptions } from "./server.js";
import { mimeOf } from "./handler.js";
export interface StartServerOptions extends Omit<InobServerOptions, "objectsDir"> {
  objectsDir?: string;
  port?: number;
  host?: string;
  /** Serve a built frontend from this folder (index.html for unknown paths). */
  staticDir?: string;
}
export interface RunningServer { server: Server; port: number; inob: InobServer; close(): Promise<void> }
const STATIC_MIME: Record<string, string> = { html: "text/html; charset=utf-8", js: "text/javascript", mjs: "text/javascript", css: "text/css", svg: "image/svg+xml", ico: "image/x-icon", wasm: "application/wasm", map: "application/json" };
export async function startServer(o: StartServerOptions = {}): Promise<RunningServer> {
  const inob = await createInobServer({ ...o, objectsDir: path.resolve(o.objectsDir ?? "objects"), watch: o.watch ?? true });
  const server = createServer((req, res) => {
    inob.middleware(req, res, async () => {
      if (!o.staticDir || (req.method !== "GET" && req.method !== "HEAD")) { res.writeHead(404); res.end(); return; }
      let rel = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/").replace(/^\/+/, "");
      if (!rel || rel.endsWith("/")) rel += "index.html";
      const file = (await resolveInside(o.staticDir, rel)) ?? (await resolveInside(o.staticDir, "index.html"));
      if (!file) { res.writeHead(404); res.end(); return; }
      const ext = file.split(".").pop()?.toLowerCase() ?? "";
      res.writeHead(200, { "content-type": STATIC_MIME[ext] ?? mimeOf(file) });
      createReadStream(file).pipe(res);
    });
  });
  const port = o.port ?? 8787;
  await new Promise<void>((resolve) => server.listen(port, o.host ?? "127.0.0.1", resolve));
  const addr = server.address();
  const actual = typeof addr === "object" && addr ? addr.port : port;
  return {
    server, port: actual, inob,
    close: () => new Promise((res) => { inob.close(); server.close(() => res()); server.closeAllConnections?.(); }),
  };
}
/** Old name, kept for existing scripts. */
export const startDevServer = startServer;
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const origins = args.flatMap((a, i) => (a === "--allow-origin" && args[i + 1] ? [args[i + 1]!] : []));
  const s = await startServer({
    objectsDir: opt("--objects") ?? "objects",
    port: Number(opt("--port") ?? 8787),
    host: opt("--host") ?? "127.0.0.1",
    ...(opt("--static") ? { staticDir: path.resolve(opt("--static")!) } : {}),
    ...(origins.length ? { allowedOrigins: origins } : {}),
    hosted: args.includes("--hosted"),
  });
  console.log(`[inob] server on http://${opt("--host") ?? "127.0.0.1"}:${s.port} (API at /api)`);
}
