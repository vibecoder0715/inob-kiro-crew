// Typed runtime events. Nothing is routed between objects automatically: every event names the
// one object it is about, and your TypeScript decides what happens next.
import type { DisplaySpan } from "@inob/core";
import type { MotionEvent, MotionGesture } from "./input-types.js";
import type { AiErrorCode, BrainAttempt } from "@inob/proxy/client";
export type SpeechKind = "reply" | "say";
export type SpeechEndReason = "done" | "stopped" | "text_only";
export interface RuntimeEvents {
  /** A click/tap on an object (front-most object under the pointer only). */
  click: { objectId: string; part: string | null; x: number; y: number };
  /** A camera or pointer movement, described in plain English. objectId: the object it hit, if any. */
  motion: { objectId: string | null; gesture: MotionGesture; summary: string; motion: MotionEvent };
  user_text: { text: string; objectId: string | null };
  /** A final speech-to-text transcript. */
  user_voice: { text: string; objectId: string | null };
  user_voice_partial: { text: string };
  /** Voice activity started (barge-in: speech was stopped). */
  user_speaking: { objectId: string | null };
  ai_start: { objectId: string; requestId: string };
  /** A local model is being loaded into memory first (cold start: can take a minute). */
  ai_loading: { objectId: string; requestId: string; provider: string; model: string };
  /** The model is reasoning before it answers (reasoning text itself is never sent). */
  ai_thinking: { objectId: string; requestId: string; provider: string; model: string };
  ai_token: { objectId: string; requestId: string; text: string };
  /** A validated tag from the reply. Actions, faces, and parts are already applied; events are yours to handle. */
  ai_tag: { objectId: string; requestId: string; kind: "action" | "face" | "part" | "event"; value: string };
  ai_reply: { objectId: string; requestId: string; text: string; provider: string; model: string };
  /** The AI could not answer. Nothing was faked: say your own offline line here if you want one. */
  ai_failed: { objectId: string; requestId: string; code: AiErrorCode | string; message: string; retryable: boolean; attempts: BrainAttempt[] };
  speech_start: { objectId: string; utteranceId: string; kind: SpeechKind };
  speech_end: { objectId: string; utteranceId: string; kind: SpeechKind; reason: SpeechEndReason };
  subtitle: { objectId: string; name: string; text: string; display: DisplaySpan[]; subtitleOnly: boolean; utteranceId: string };
  objects: { change: "added" | "removed"; objectId: string; name: string };
  /** rt.broadcast() delivered a message to these objects. */
  message: { name: string; payload: unknown; targets: string[]; from: string | null };
  lifecycle: { state: "paused" | "running"; reason: "app" | "hidden" };
  /** rt.setFeatures() changed a switch: a frozen snapshot of all of them. */
  features: Readonly<{ ai: boolean; tts: boolean; mic: boolean; camera: boolean }>;
  error: { objectId?: string; code: string; message: string };
}
export type RuntimeEventName = keyof RuntimeEvents;
export class Emitter {
  private subs = new Map<string, Set<(m: unknown) => void>>();
  on<K extends RuntimeEventName>(name: K, fn: (m: RuntimeEvents[K]) => void): () => void {
    let set = this.subs.get(name);
    if (!set) { set = new Set(); this.subs.set(name, set); }
    set.add(fn as (m: unknown) => void);
    return () => { set!.delete(fn as (m: unknown) => void); };
  }
  /** A throwing listener never breaks the runtime or other listeners. */
  emit<K extends RuntimeEventName>(name: K, msg: RuntimeEvents[K]): void {
    for (const fn of [...(this.subs.get(name) ?? [])]) {
      try { fn(msg); } catch (e) {
        if (name !== "error") this.emit("error", { code: "E_LISTENER", message: `${name} listener: ${String((e as Error)?.message ?? e)}` });
        else console.error(e);
      }
    }
  }
  count(name: RuntimeEventName): number { return this.subs.get(name)?.size ?? 0; }
}
