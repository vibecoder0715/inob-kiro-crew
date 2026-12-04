// CORS allow-list. Default (local use): localhost origins and same-origin requests only.
const LOCALHOST_RE = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
export interface CorsOptions {
  /** Extra allowed origins, e.g. "https://my-app.example" or "tauri://localhost". */
  allowedOrigins?: string[];
  /** Hosted mode: only `allowedOrigins`; localhost and missing Origin headers are refused for POSTs. */
  hosted?: boolean;
}
/** Same-origin check against the incoming Host / X-Forwarded-Host header. */
function isSameHost(origin: string, host?: string): boolean {
  if (!origin || !host) return false;
  try {
    const u = new URL(origin);
    const cleanHost = host.split(",")[0]?.trim().toLowerCase();
    return !!cleanHost && u.host.toLowerCase() === cleanHost;
  } catch { return false; }
}
export function originAllowed(origin: string, o: CorsOptions = {}, requestHost?: string): boolean {
  if (!origin) return !o.hosted;
  if ((o.allowedOrigins ?? []).includes(origin)) return true;
  if (o.hosted && isSameHost(origin, requestHost)) return true;
  return !o.hosted && LOCALHOST_RE.test(origin);
}
export function corsHeaders(origin: string, o: CorsOptions = {}, requestHost?: string): Record<string, string> {
  const h: Record<string, string> = { vary: "origin" };
  if (origin && originAllowed(origin, o, requestHost)) {
    h["access-control-allow-origin"] = origin;
    h["access-control-allow-methods"] = "GET, POST, OPTIONS";
    h["access-control-allow-headers"] = "content-type";
    h["access-control-max-age"] = "600";
  }
  return h;
}
