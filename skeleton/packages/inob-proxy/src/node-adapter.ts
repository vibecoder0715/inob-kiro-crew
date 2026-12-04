// Node http glue: (req, res, next) middleware usable by Vite, Connect, Express, or http.createServer.
import { createReadStream } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Handler } from "./handler.js";
import { isCloudMode } from "./env.js";
import { MAX_BODY_BYTES } from "./schema.js";
export type NodeMiddleware = (req: IncomingMessage, res: ServerResponse, next?: (err?: unknown) => void) => void;
export interface NodeMiddlewareOptions {
  /** URL prefix the API lives under, e.g. "/api". Requests outside it go to `next()`. */
  base?: string;
  /** Respect X-Forwarded-For / CF-Connecting-IP headers when behind Render/reverse proxy. */
  trustProxy?: boolean;
}
function clientIp(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const cf = req.headers["cf-connecting-ip"];
    if (typeof cf === "string" && cf.trim()) return cf.trim();
    const xff = req.headers["x-forwarded-for"];
    const first = (Array.isArray(xff) ? xff[0] : xff)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? "127.0.0.1";
}
export function createNodeMiddleware(handler: Handler, o: NodeMiddlewareOptions = {}): NodeMiddleware {
  const base = (o.base ?? "").replace(/\/+$/, "");
  const trustProxy = o.trustProxy ?? isCloudMode();
  return (req, res, next) => {
    const url = req.url ?? "/";
    const pathname = url.split("?")[0] ?? "/";
    if (base && pathname !== base && !pathname.startsWith(base + "/")) { if (next) next(); else { res.statusCode = 404; res.end(); } return; }
    void serve(handler, req, res, pathname.slice(base.length) || "/", trustProxy);
  };
}
async function serve(handler: Handler, req: IncomingMessage, res: ServerResponse, path: string, trustProxy: boolean): Promise<void> {
  const ac = new AbortController();
  res.on("close", () => { if (!res.writableFinished) ac.abort(); });
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    if (req.method === "POST") {
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > MAX_BODY_BYTES + 1) break;
        chunks.push(c as Buffer);
      }
    }
    const headers: Record<string, string | undefined> = {};
    for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v.join(",") : v;
    const r = await handler({
      method: req.method ?? "GET", path, headers, body: new Uint8Array(Buffer.concat(chunks)),
      ip: clientIp(req, trustProxy), signal: ac.signal,
    });
    if (r.file) {
      res.writeHead(r.status, r.headers);
      const s = createReadStream(r.file);
      s.on("error", () => res.destroy());
      s.pipe(res);
      return;
    }
    res.writeHead(r.status, r.headers);
    if (r.sse) {
      res.flushHeaders?.();
      for await (const chunk of r.sse) { if (ac.signal.aborted) break; res.write(chunk); }
      res.end();
    } else if (r.bytes) res.end(Buffer.from(r.bytes));
    else res.end(r.body ?? "");
  } catch (e) {
    if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
    res.end(JSON.stringify({ code: "internal_error" }));
    console.error("[inob]", e);
  }
}
