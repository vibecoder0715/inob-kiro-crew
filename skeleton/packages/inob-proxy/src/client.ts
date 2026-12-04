// Browser client for the inob server. No Node built-ins, no server imports, no keys: the browser
// names an object, the server looks up that object's brain and voice on disk.
import { readSse } from "@inob/adapters/llm";
import type {
  AiErrorCode, BrainAttempt, LlmRequest, ObjectsListResponse, PublicObjectMeta, TtsErrorCode, TtsRequest,
} from "./types.js";
export type {
  AiErrorCode, BrainAttempt, LlmRequest, ObjectsListResponse, PublicObjectMeta, PublicObjectSummary, TtsErrorCode, TtsRequest,
  VoiceOverrideWire, ObjectLoadError, ChatMessageWire,
} from "./types.js";
export { RETRYABLE } from "./types.js";
export type LlmChunk =
  | { kind: "meta"; provider: string; model: string }
  | { kind: "thinking"; provider: string; model: string }
  | { kind: "loading"; provider: string; model: string }
  | { kind: "delta"; delta: string }
  | { kind: "skip"; attempt: BrainAttempt }
  | { kind: "error"; code: AiErrorCode; message: string; retryable: boolean; attempts: BrainAttempt[] }
  | { kind: "done"; provider: string; model: string };
const base = (url: string) => url.replace(/\/+$/, "");
async function errorBody(res: Response): Promise<{ code: string; message: string }> {
  try {
    const j = (await res.json()) as { code?: string; message?: string };
    return { code: j.code ?? `http_${res.status}`, message: j.message ?? `HTTP ${res.status}` };
  } catch { return { code: `http_${res.status}`, message: `HTTP ${res.status}` }; }
}
/** GET /objects */
export async function fetchObjects(serverUrl: string, signal?: AbortSignal): Promise<ObjectsListResponse> {
  const res = await fetch(`${base(serverUrl)}/objects`, { signal: signal ?? null });
  if (!res.ok) throw new Error(`GET ${base(serverUrl)}/objects: ${(await errorBody(res)).message}`);
  return (await res.json()) as ObjectsListResponse;
}
/** GET /objects/:id/meta */
export async function fetchObjectMeta(serverUrl: string, id: string, signal?: AbortSignal): Promise<PublicObjectMeta> {
  const res = await fetch(`${base(serverUrl)}/objects/${encodeURIComponent(id)}/meta`, { signal: signal ?? null });
  if (!res.ok) throw new Error(`object "${id}": ${(await errorBody(res)).message}`);
  return (await res.json()) as PublicObjectMeta;
}
/** URL of a file inside an object's folder (model, sprite image, .vrma clip, sound). */
export function assetUrl(serverUrl: string, id: string, rel: string): string {
  const path = rel.replace(/\\/g, "/").replace(/^\.\//, "").split("/").map(encodeURIComponent).join("/");
  return `${base(serverUrl)}/objects/${encodeURIComponent(id)}/files/${path}`;
}
const NETWORK_ERROR = (signal: AbortSignal | undefined, e: unknown): LlmChunk => signal?.aborted
  ? { kind: "error", code: "aborted", message: "aborted", retryable: false, attempts: [] }
  : { kind: "error", code: "network", message: `cannot reach the inob server: ${String((e as Error)?.message ?? e)}`, retryable: true, attempts: [] };
/** POST /llm and yield meta / thinking / delta / skip / error / done chunks. Never throws. */
export async function* streamLlm(serverUrl: string, body: LlmRequest, signal?: AbortSignal): AsyncGenerator<LlmChunk> {
  let res: Response;
  try {
    res = await fetch(`${base(serverUrl)}/llm`, { method: "POST", signal: signal ?? null, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch (e) { yield NETWORK_ERROR(signal, e); return; }
  if (!res.ok || !res.body) {
    const e = await errorBody(res);
    yield { kind: "error", code: e.code as AiErrorCode, message: e.message, retryable: res.status === 429 || res.status >= 500, attempts: [] };
    return;
  }
  let finished = false;
  try {
    for await (const ev of readSse(res.body)) {
      let d: Record<string, unknown> = {};
      try { d = JSON.parse(ev.data) as Record<string, unknown>; } catch { continue; }
      const s = (k: string) => String(d[k] ?? "");
      if (ev.event === "meta") yield { kind: "meta", provider: s("provider"), model: s("model") };
      else if (ev.event === "thinking") yield { kind: "thinking", provider: s("provider"), model: s("model") };
      else if (ev.event === "loading") yield { kind: "loading", provider: s("provider"), model: s("model") };
      else if (ev.event === "delta") yield { kind: "delta", delta: s("text") };
      else if (ev.event === "skip") yield { kind: "skip", attempt: d as unknown as BrainAttempt };
      else if (ev.event === "error") {
        finished = true;
        yield { kind: "error", code: s("code") as AiErrorCode, message: s("message"), retryable: d["retryable"] === true, attempts: (d["attempts"] as BrainAttempt[] | undefined) ?? [] };
        return;
      } else if (ev.event === "done") { finished = true; yield { kind: "done", provider: s("provider"), model: s("model") }; return; }
    }
  } catch (e) { yield NETWORK_ERROR(signal, e); return; }
  if (!finished) yield { kind: "error", code: "network", message: "the stream ended early", retryable: true, attempts: [] };
}
export class TtsRequestError extends Error {
  constructor(public code: TtsErrorCode | "network" | "aborted" | string, message: string) { super(message); this.name = "TtsRequestError"; }
}
/** POST /tts and return the audio bytes. Throws TtsRequestError with a code. */
export async function requestTts(serverUrl: string, body: TtsRequest, signal?: AbortSignal): Promise<ArrayBuffer> {
  let res: Response;
  try {
    res = await fetch(`${base(serverUrl)}/tts`, { method: "POST", signal: signal ?? null, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch (e) {
    throw new TtsRequestError(signal?.aborted ? "aborted" : "network", signal?.aborted ? "aborted" : `cannot reach the inob server: ${String((e as Error)?.message ?? e)}`);
  }
  if (!res.ok) { const e = await errorBody(res); throw new TtsRequestError(e.code, e.message); }
  return res.arrayBuffer();
}
export async function serverHealth(serverUrl: string): Promise<{ ok: boolean; version?: string; objects?: number }> {
  try {
    const res = await fetch(`${base(serverUrl)}/health`);
    return res.ok ? ((await res.json()) as { ok: boolean }) : { ok: false };
  } catch { return { ok: false }; }
}
