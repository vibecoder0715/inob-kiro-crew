// Per-user (per-IP) burst and daily AI request limits. Keys rotate UTC day automatically.
// Asset downloads (/objects, /files) bypass this limiter so 3D/audio loading never consumes user chat quota.
export interface RateStore {
  incr(key: string, windowMs: number): Promise<number>;
  incrDay(key: string): Promise<number>;
}
export class MemoryRateStore implements RateStore {
  private m = new Map<string, { n: number; reset: number }>();
  private dayKey = "";
  private dayCounts = new Map<string, number>();
  constructor(private now: () => number = () => Date.now()) {}
  async incr(key: string, windowMs: number): Promise<number> {
    const t = this.now();
    const e = this.m.get(key);
    if (!e || t >= e.reset) {
      if (this.m.size > 10_000) for (const [k, v] of this.m) if (t >= v.reset) this.m.delete(k);
      this.m.set(key, { n: 1, reset: t + windowMs });
      return 1;
    }
    e.n++;
    return e.n;
  }
  async incrDay(key: string): Promise<number> {
    const d = new Date(this.now()).toISOString().slice(0, 10);
    if (this.dayKey !== d) {
      this.dayKey = d;
      this.dayCounts.clear();
    }
    if (this.dayCounts.size > 50_000) this.dayCounts.clear();
    const next = (this.dayCounts.get(key) ?? 0) + 1;
    this.dayCounts.set(key, next);
    return next;
  }
}
export interface Limits { perMinute: number; daily: number; globalDaily?: number }
export const DEFAULT_LIMITS: Limits = { perMinute: 30, daily: 100, globalDaily: 20_000 };
export async function checkLimits(store: RateStore, ip: string, limits: Limits = DEFAULT_LIMITS): Promise<{ ok: true } | { ok: false; kind: "rate_limit_ip" | "daily_cap" }> {
  if ((await store.incr(`ip:${ip}`, 60_000)) > limits.perMinute) return { ok: false, kind: "rate_limit_ip" };
  if ((await store.incrDay(`user:${ip}`)) > limits.daily) return { ok: false, kind: "daily_cap" };
  if (limits.globalDaily !== undefined && (await store.incrDay("global")) > limits.globalDaily) return { ok: false, kind: "daily_cap" };
  return { ok: true };
}
