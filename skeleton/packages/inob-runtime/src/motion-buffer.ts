// MotionPromptBuffer: collects recent user movements and turns them into one short line of plain
// English that any text-only LLM understands, e.g.
//   [User motion: swiped fast left-to-right across Hu Tao; waved hand]
// Configurable window, batching, cooldown, and when to fire (immediately or with the next input).
import type { MotionEvent } from "./input-types.js";

export interface TargetedMotion extends MotionEvent {
  /** Object the motion hit (from your hit test), if any. */
  targetId?: string | undefined;
  targetName?: string | undefined;
}
export interface MotionClock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(h: unknown): void;
}
export interface MotionBufferOptions {
  /** Keep motions this recent (ms). Default 6000. */
  windowMs?: number;
  /** Ignore the same gesture on the same target again within this time (ms). Default 1500. */
  cooldownMs?: number;
  /** At most this many motions in one summary (newest kept). Default 4. */
  maxItems?: number;
  /**
   * "next_input" (default): motions wait and are attached to the next text or voice message.
   * "immediate": after `batchMs` without a new motion, onFlush() fires with the batch.
   */
  mode?: "next_input" | "immediate";
  /** Quiet time that closes a batch in "immediate" mode (ms). Default 800. */
  batchMs?: number;
  /** Your own wording for one motion. */
  describe?: (m: TargetedMotion) => string;
  clock?: MotionClock;
}
export interface MotionSummary {
  summary: string;
  items: TargetedMotion[];
  /** The object most motions were aimed at, if any. */
  targetId?: string | undefined;
}
const DIRECTION: Record<string, string> = { right: "left-to-right", left: "right-to-left", up: "upward", down: "downward" };
/** Default plain-English wording for one motion. */
export function describeMotion(m: TargetedMotion): string {
  const name = m.targetName ?? m.targetId;
  switch (m.gesture) {
    case "swipe": return `swiped ${m.speedLabel ?? "quickly"} ${DIRECTION[m.direction ?? "right"] ?? m.direction}${name ? ` across ${name}` : ""}`;
    case "wave": return `waved hand${name ? ` at ${name}` : ""}`;
    case "open_palm": return `showed an open palm${name ? ` to ${name}` : ""}`;
    case "point": return `pointed${name ? ` at ${name}` : ""}`;
    case "pinch": return `pinched${name ? ` ${name}` : ""}`;
    case "fist": return `made a fist${name ? ` at ${name}` : ""}`;
    case "peace": return `made a peace sign${name ? ` at ${name}` : ""}`;
    default: return String(m.gesture);
  }
}
const systemClock: MotionClock = {
  now: () => (typeof performance !== "undefined" ? performance.now() : Date.now()),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (h) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
};
export class MotionPromptBuffer {
  private items: TargetedMotion[] = [];
  private lastSeen = new Map<string, number>();
  private flushFns = new Set<(s: MotionSummary) => void>();
  private timer: unknown = null;
  private o: Required<Omit<MotionBufferOptions, "clock" | "describe">> & { describe: (m: TargetedMotion) => string; clock: MotionClock };
  constructor(o: MotionBufferOptions = {}) {
    this.o = {
      windowMs: o.windowMs ?? 6000, cooldownMs: o.cooldownMs ?? 1500, maxItems: o.maxItems ?? 4,
      mode: o.mode ?? "next_input", batchMs: o.batchMs ?? 800, describe: o.describe ?? describeMotion, clock: o.clock ?? systemClock,
    };
  }
  get mode(): "next_input" | "immediate" { return this.o.mode; }
  /** Add a motion. Returns false when the cooldown dropped it. */
  record(m: TargetedMotion): boolean {
    const now = this.o.clock.now();
    const key = `${m.gesture}:${m.direction ?? ""}:${m.targetId ?? ""}`;
    const prev = this.lastSeen.get(key);
    if (prev !== undefined && now - prev < this.o.cooldownMs) return false;
    this.lastSeen.set(key, now);
    this.items.push({ ...m, ts: now });
    this.prune(now);
    if (this.o.mode === "immediate") {
      if (this.timer !== null) this.o.clock.clearTimeout(this.timer);
      this.timer = this.o.clock.setTimeout(() => { this.timer = null; this.flush(); }, this.o.batchMs);
    }
    return true;
  }
  private prune(now: number): void {
    this.items = this.items.filter((i) => now - i.ts <= this.o.windowMs);
    if (this.items.length > this.o.maxItems) this.items = this.items.slice(-this.o.maxItems);
  }
  /** "[User motion: ...]" for the motions in the window, or null when there are none. Keeps them. */
  peek(): MotionSummary | null {
    this.prune(this.o.clock.now());
    if (!this.items.length) return null;
    const parts: string[] = [];
    for (const it of this.items) {
      const d = this.o.describe(it);
      const last = parts[parts.length - 1];
      const m = last && /^(.*?)(?: \(x(\d+)\))?$/.exec(last);
      if (m && m[1] === d) parts[parts.length - 1] = `${d} (x${Number(m[2] ?? 1) + 1})`;
      else parts.push(d);
    }
    const counts = new Map<string, number>();
    for (const it of this.items) if (it.targetId) counts.set(it.targetId, (counts.get(it.targetId) ?? 0) + 1);
    const targetId = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { summary: `[User motion: ${parts.join("; ")}]`, items: this.items.slice(), targetId };
  }
  /** Like peek(), then clears the buffer (use when sending the next message). */
  take(): MotionSummary | null {
    const s = this.peek();
    this.items = [];
    return s;
  }
  /** "immediate" mode: called with each closed batch. */
  onFlush(fn: (s: MotionSummary) => void): () => void { this.flushFns.add(fn); return () => this.flushFns.delete(fn); }
  /** Close the current batch now. */
  flush(): void {
    const s = this.take();
    if (s) for (const fn of [...this.flushFns]) fn(s);
  }
  clear(): void {
    this.items = [];
    if (this.timer !== null) { this.o.clock.clearTimeout(this.timer); this.timer = null; }
  }
}
