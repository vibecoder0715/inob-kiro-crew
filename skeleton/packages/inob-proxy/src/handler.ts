// Shared route handler (framework-free). Mounted by the Vite plugin, the standalone Node server,
// or any other host. Logs route, status, object, provider, and duration only: never keys or text.
//   GET  /health
//   GET  /objects                    -> public list of loaded objects
//   GET  /objects/:id/meta           -> sanitized config + manifest + persona
//   GET  /objects/:id/files/<path>   -> model / sprite / .vrma / sound inside that object's folder
//   POST /llm   { objectId, messages, max_tokens?, brainOverride? }  -> SSE
//   POST /tts   { objectId, text, voiceOverride? }                    -> audio bytes
import { effectiveAi } from "@inob/core";
import { isLocalUrl, sseEncode, defaultFetch, type FetchLike } from "@inob/adapters/llm";
import { LlmBody, TtsBody, MAX_MESSAGE_CHARS, MAX_BODY_BYTES } from "./schema.js";
import { MemoryRateStore, checkLimits, DEFAULT_LIMITS, type RateStore, type Limits } from "./rate-limiter.js";
import { corsHeaders, originAllowed, type CorsOptions } from "./cors.js";
import { runBrainChain } from "./brain-chain.js";
import { isCloudMode } from "./env.js";
import { synthesize, TtsError } from "./tts-upstream.js";
import { VoiceRefError, type ObjectRegistry } from "./object-registry.js";
import type { ObjectsListResponse } from "./types.js";
export const SERVER_VERSION = "0.2.0";
/** Whole-request cap (cold model load + generation). */
export const UPSTREAM_TIMEOUT_MS = 300_000;
export interface ProxyRequest {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body: Uint8Array;
  ip: string;
  /** Aborted when the client goes away (stops the upstream LLM). */
  signal?: AbortSignal;
}
export interface ProxyResponse {
  status: number;
  headers: Record<string, string>;
  body?: string;
  bytes?: Uint8Array;
  /** Stream this file from disk (already verified to be inside an object folder). */
  file?: string;
  sse?: AsyncIterable<string>;
}
export interface HandlerOptions extends CorsOptions {
  registry: ObjectRegistry;
  fetch?: FetchLike;
  now?: () => number;
  log?: (line: string) => void;
  limits?: Limits;
  store?: RateStore;
  /** Skip localhost brains/TTS (e.g. Render cloud deployment). Defaults to isCloudMode(). */
  skipLocal?: boolean;
}
export type Handler = (req: ProxyRequest) => Promise<ProxyResponse>;
export const MIME: Record<string, string> = {
  glb: "model/gltf-binary", vrm: "model/gltf-binary", vrma: "model/gltf-binary", gltf: "model/gltf+json", bin: "application/octet-stream",
  json: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", ktx2: "image/ktx2",
  wav: "audio/wav", mp3: "audio/mpeg", ogg: "audio/ogg",
};
export const mimeOf = (p: string): string => MIME[p.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";
export function createHandler(opts: HandlerOptions): Handler {
  const { registry } = opts;
  const now = opts.now ?? (() => Date.now());
  const store = opts.store ?? new MemoryRateStore(now);
  const fetchFn = opts.fetch ?? defaultFetch;
  const log = opts.log ?? ((l: string) => console.log(l));
  const cooldown = new Map<string, number>();
  const skipLocal = opts.skipLocal ?? isCloudMode();
  const hostHeader = (req: ProxyRequest) => req.headers["x-forwarded-host"] ?? req.headers["host"];
  const cors = (origin: string, req?: ProxyRequest) => corsHeaders(origin, opts, req ? hostHeader(req) : undefined);
  const json = (status: number, data: unknown, origin: string, req?: ProxyRequest): ProxyResponse => ({
    status, headers: { "content-type": "application/json", "cache-control": "no-store", ...cors(origin, req) }, body: JSON.stringify(data),
  });
  return async function handle(req: ProxyRequest): Promise<ProxyResponse> {
    const t0 = now();
    const origin = req.headers["origin"] ?? "";
    const reqHost = hostHeader(req);
    let tag = "-";
    const done = (r: ProxyResponse) => {
      if (!req.path.includes("/files/") || r.status !== 200) log(`[inob] ${req.method} ${req.path.split("/files/")[0]}${req.path.includes("/files/") ? "/files/…" : ""} ${r.status} ${tag} ${now() - t0}ms`);
      return r;
    };
    if (req.method === "OPTIONS") return done({ status: 204, headers: cors(origin, req) });
    if (origin && !originAllowed(origin, opts, reqHost)) return done(json(403, { code: "forbidden_origin", message: `origin ${origin} is not allowed` }, origin, req));
    const parts = req.path.split("/").filter(Boolean);
    if (req.method === "GET") {
      if (req.path === "/health") return done(json(200, { ok: true, version: SERVER_VERSION, objects: registry.listPublicObjects().length }, origin, req));
      if (parts[0] === "objects" && parts.length === 1) {
        const body: ObjectsListResponse = { objects: registry.listPublicObjects(), errors: registry.errors() };
        return done(json(200, body, origin, req));
      }
      if (parts[0] === "objects" && parts.length === 3 && parts[2] === "meta") {
        const id = decodeURIComponent(parts[1]!);
        tag = id;
        const meta = registry.getPublicObject(id);
        return done(meta ? json(200, meta, origin, req) : json(404, { code: "unknown_object", message: `no object "${id}" in ${registry.objectsDir}` }, origin, req));
      }
      if (parts[0] === "objects" && parts.length >= 4 && parts[2] === "files") {
        const id = decodeURIComponent(parts[1]!);
        tag = id;
        let rel: string;
        try { rel = parts.slice(3).map((s) => decodeURIComponent(s)).join("/"); } catch { return done(json(400, { code: "bad_request" }, origin, req)); }
        const file = await registry.resolveObjectAsset(id, rel);
        if (!file) return done(json(404, { code: "not_found", message: "no such asset in this object's folder" }, origin, req));
        return done({ status: 200, headers: { "content-type": mimeOf(file), "cache-control": "no-cache", "x-content-type-options": "nosniff", ...cors(origin, req) }, file });
      }
      return done(json(404, { code: "not_found" }, origin, req));
    }
    if (req.method !== "POST") return done(json(405, { code: "method_not_allowed" }, origin, req));
    if (opts.hosted && !originAllowed(origin, opts, reqHost)) return done(json(403, { code: "forbidden_origin", message: "hosted mode: requests need an allowed Origin" }, origin, req));
    if (req.body.byteLength > MAX_BODY_BYTES) return done(json(413, { code: "too_large" }, origin, req));
    let parsed: unknown;
    try { parsed = JSON.parse(new TextDecoder().decode(req.body) || "null"); } catch {
      return done(json(400, { code: "bad_request", message: "body is not JSON" }, origin, req));
    }
    if (req.path === "/llm") {
      const p = LlmBody.safeParse(parsed);
      if (!p.success) return done(json(400, { code: "bad_request", message: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, origin, req));
      const b = p.data;
      tag = b.objectId;
      const obj = registry.get(b.objectId);
      if (!obj) return done(json(404, { code: "unknown_object", message: `no object "${b.objectId}"` }, origin, req));
      const ai = effectiveAi(obj.config);
      if (!ai.enabled) {
        const off = obj.config.ai?.enabled === false;
        return done(json(409, { code: off ? "ai_disabled" : "no_brain", message: off ? "ai.enabled is false in object.yaml" : "this object has no brain in object.yaml" }, origin, req));
      }
      if (b.messages.reduce((n, m) => n + m.content.length, 0) > MAX_MESSAGE_CHARS) return done(json(413, { code: "too_large" }, origin, req));
      const limits = opts.limits ?? DEFAULT_LIMITS;
      const limit = await checkLimits(store, req.ip, limits);
      if (!limit.ok) {
        const msg = limit.kind === "daily_cap"
          ? `daily AI limit (${limits.daily} requests/day) reached; offline fallback active`
          : "too many requests per minute";
        return done(json(429, { code: limit.kind, message: msg }, origin, req));
      }
      const all = obj.config.brain ?? [];
      const brain = b.brainOverride?.entries ? b.brainOverride.entries.map((i) => all[i]).filter((x) => x !== undefined) : all;
      const ac = new AbortController();
      const onClient = () => ac.abort();
      req.signal?.addEventListener("abort", onClient, { once: true });
      const timer = setTimeout(() => ac.abort(), UPSTREAM_TIMEOUT_MS);
      const chain = runBrainChain(brain, b.messages, {
        maxTokens: Math.min(b.max_tokens ?? ai.max_tokens, 4096),
        temperature: b.brainOverride?.temperature ?? ai.temperature,
        think: b.brainOverride?.think,
        skipLocal,
      }, { fetch: fetchFn, now, cooldown }, ac.signal);
      let provider = "-";
      const sse = (async function* () {
        try {
          for await (const ev of chain) {
            if (ev.kind === "meta") { provider = `${ev.provider}/${ev.model}`; yield sseEncode("meta", { provider: ev.provider, model: ev.model, index: ev.index }); }
            else if (ev.kind === "thinking") yield sseEncode("thinking", { provider: ev.provider, model: ev.model });
            else if (ev.kind === "loading") yield sseEncode("loading", { provider: ev.provider, model: ev.model });
            else if (ev.kind === "delta") yield sseEncode("delta", { text: ev.text });
            else if (ev.kind === "skip") yield sseEncode("skip", ev.attempt);
            else if (ev.kind === "error") { provider = `${provider} ${ev.code}`; yield sseEncode("error", { code: ev.code, message: ev.message, retryable: ev.retryable, attempts: ev.attempts }); }
            else yield sseEncode("done", { provider: ev.provider, model: ev.model });
          }
        } finally {
          clearTimeout(timer);
          req.signal?.removeEventListener("abort", onClient);
          ac.abort();
          tag = `${b.objectId} ${provider}`;
          done({ status: 200, headers: {} });
        }
      })();
      return { status: 200, headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive", "x-accel-buffering": "no", ...cors(origin, req) }, sse };
    }
    if (req.path === "/tts") {
      const p = TtsBody.safeParse(parsed);
      if (!p.success) return done(json(400, { code: "bad_request", message: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, origin, req));
      const b = p.data;
      tag = b.objectId;
      if (!registry.get(b.objectId)) return done(json(404, { code: "unknown_object", message: `no object "${b.objectId}"` }, origin, req));
      try {
        const voice = await registry.getServerVoice(b.objectId, b.voiceOverride);
        if (!voice || voice.provider === "none" || voice.provider === "webspeech") {
          return done(json(409, { code: "no_server_voice", message: "this object's voice runs in the browser" }, origin, req));
        }
        if (skipLocal && (!voice.base_url || isLocalUrl(voice.base_url))) {
          return done(json(409, { code: "no_server_voice", message: "cloud mode uses browser speech instead of local GPU voice" }, origin, req));
        }
        tag = `${b.objectId} ${voice.provider}`;
        const audio = await synthesize(voice, b.text, fetchFn, req.signal);
        return done({ status: 200, headers: { "content-type": audio.contentType, "cache-control": "no-store", ...cors(origin, req) }, bytes: audio.bytes });
      } catch (e) {
        if (e instanceof VoiceRefError) return done(json(400, { code: "ref_audio_missing", message: e.message }, origin, req));
        if (e instanceof TtsError) return done(json(e.code === "tts_unreachable" || e.code === "timeout" ? 502 : e.code === "auth_error" ? 401 : 400, { code: e.code, message: e.message }, origin, req));
        return done(json(500, { code: "provider_error", message: "voice synthesis failed" }, origin, req));
      }
    }
    return done(json(404, { code: "not_found" }, origin, req));
  };
}
