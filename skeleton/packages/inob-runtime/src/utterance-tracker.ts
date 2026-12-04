// speech_start / speech_end bookkeeping: exactly one end per start, and a promise per utterance.
import type { SpeechEndReason, SpeechKind } from "./events.js";
export interface SpeechMsg { type: "speech_start" | "speech_end"; objectId: string; utteranceId: string; kind: SpeechKind; reason?: SpeechEndReason }
interface U { objectId: string; kind: SpeechKind; phase: "new" | "started"; waiters: ((r: SpeechEndReason) => void)[] }
export class UtteranceTracker {
  private seq = 0;
  private all = new Map<string, U>();
  constructor(private publish: (m: SpeechMsg) => void) {}
  create(objectId: string, kind: SpeechKind): string {
    const id = `${objectId}:${++this.seq}`;
    this.all.set(id, { objectId, kind, phase: "new", waiters: [] });
    return id;
  }
  started(id: string): void {
    const u = this.all.get(id);
    if (!u || u.phase !== "new") return;
    u.phase = "started";
    this.publish({ type: "speech_start", objectId: u.objectId, utteranceId: id, kind: u.kind });
  }
  ended(id: string, reason: SpeechEndReason): void {
    const u = this.all.get(id);
    if (!u) return;
    this.all.delete(id);
    if (u.phase === "started") this.publish({ type: "speech_end", objectId: u.objectId, utteranceId: id, kind: u.kind, reason });
    for (const w of u.waiters) w(reason);
  }
  /** Resolves when the utterance ends (immediately "done" for an unknown id). */
  whenEnded(id: string): Promise<SpeechEndReason> {
    const u = this.all.get(id);
    if (!u) return Promise.resolve("done");
    return new Promise((res) => u.waiters.push(res));
  }
  endAllFor(objectId: string, reason: SpeechEndReason): void {
    for (const [id, u] of [...this.all]) if (u.objectId === objectId) this.ended(id, reason);
  }
  isOpen(id: string): boolean { return this.all.has(id); }
  openCount(): number { let n = 0; for (const u of this.all.values()) if (u.phase === "started") n++; return n; }
}
