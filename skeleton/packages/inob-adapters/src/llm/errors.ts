export type LlmErrorKind =
  | "connection_refused"   // nothing listens at the URL (local server not started, wrong port)
  | "timeout"              // no first token in time
  | "rate_limit"           // HTTP 429 / quota
  | "auth_error"           // HTTP 401 / 403: missing or wrong api_key
  | "invalid_model"        // HTTP 404 or "model not found"
  | "provider_error"       // anything else from the provider
  | "aborted";             // cancelled by the caller
export class LlmError extends Error {
  constructor(public kind: LlmErrorKind, public status?: number, msg?: string) {
    super(msg ?? (status ? `${kind} (HTTP ${status})` : kind));
    this.name = "LlmError";
  }
}
const MODEL_MISSING = /model[^]{0,80}(not found|does not exist|not exist|unknown|no such|is not available)|no such model|unknown model/i;
/** HTTP status (and body) -> error kind. */
export function errorForStatus(status: number, body = ""): LlmError {
  const detail = body.slice(0, 200) || undefined;
  if (status === 429) return new LlmError("rate_limit", 429, detail);
  if (status === 401 || status === 403) return new LlmError("auth_error", status, detail);
  if (status === 404 || ((status === 400 || status === 422) && MODEL_MISSING.test(body))) return new LlmError("invalid_model", status, detail);
  if (status === 408 || status === 504) return new LlmError("timeout", status, detail);
  return new LlmError("provider_error", status, detail);
}
/** A fetch() rejection -> error kind. Node puts the socket error code in `cause.code`. */
export function errorForNetwork(e: unknown, signal?: AbortSignal | null): LlmError {
  if (signal?.aborted) return new LlmError("aborted");
  const code = String((e as { cause?: { code?: string } })?.cause?.code ?? (e as { code?: string })?.code ?? "");
  const msg = String((e as Error)?.message ?? e);
  if (/TIMEOUT/i.test(code) || /timed? ?out/i.test(msg)) return new LlmError("timeout", undefined, `network: ${code || msg}`);
  return new LlmError("connection_refused", undefined, `network: ${code || msg}`);
}
