// Speech arbitration: one object speaks at a time, sentences play back to back, and the next
// sentence is synthesized (prefetched) while the current one plays so there is no gap.
//   priority "user"   (AI replies): preempts lower-priority speech of another object
//   priority "normal" (obj.say):    queued
//   priority "low"    (ambient):    subtitle only if anyone else is talking
import type { DisplaySpan } from "@inob/core";
import type { TtsChain, VoiceOverride } from "@inob/adapters/tts";
import type { RuntimeEvents, SpeechKind } from "./events.js";
import { UtteranceTracker } from "./utterance-tracker.js";
import { startLipSync, browserFrames, type FrameScheduler, type LipTarget } from "./lip-sync.js";
export type SpeechPriority = "user" | "normal" | "low";
const RANK: Record<SpeechPriority, number> = { user: 3, normal: 2, low: 1 };
export interface SpeechJob {
  objectId: string;
  name: string;
  sentence: string;
  display: DisplaySpan[];
  prio: SpeechPriority;
  utteranceId: string;
  last: boolean;
  override?: VoiceOverride | undefined;
}
export interface ArbiterOptions {
  ttsFor: (objectId: string) => TtsChain;
  lipTarget: (objectId: string) => LipTarget | undefined;
  emit: <K extends "speech_start" | "speech_end" | "subtitle" | "error">(name: K, msg: RuntimeEvents[K]) => void;
  /** Reading time before the next sentence when a sentence had no audio. */
  textOnlyDelay?: (sentence: string) => Promise<void>;
  frames?: FrameScheduler;
}
export class SpeechArbiter {
  readonly utterances: UtteranceTracker;
  private queue: SpeechJob[] = [];
  private playing: SpeechJob | null = null;
  private speakingId: string | null = null;
  private rank = 0;
  private ac: AbortController | null = null;
  private paused = false;
  private held: SpeechJob[] = [];
  private finishPending = new Set<string>();
  constructor(private o: ArbiterOptions) {
    this.utterances = new UtteranceTracker((m) => {
      if (m.type === "speech_start") o.emit("speech_start", { objectId: m.objectId, utteranceId: m.utteranceId, kind: m.kind });
      else o.emit("speech_end", { objectId: m.objectId, utteranceId: m.utteranceId, kind: m.kind, reason: m.reason ?? "done" });
    });
  }
  newUtterance(objectId: string, kind: SpeechKind): string { return this.utterances.create(objectId, kind); }
  /** Queue one sentence of an utterance. `last` marks the final sentence. */
  speak(job: SpeechJob): void {
    if (this.paused) { this.held.push(job); return; }
    const rank = RANK[job.prio];
    const other = this.speakingId !== null && this.speakingId !== job.objectId;
    if (other && job.prio === "low") {                               // ambient line over someone else: subtitle only
      this.subtitle(job, true);
      this.utterances.started(job.utteranceId);
      if (job.last) this.utterances.ended(job.utteranceId, "text_only");
      return;
    }
    if (other && rank > this.rank) this.stopCurrent();              // a reply to the user preempts
    if (this.speakingId === null) this.speakingId = job.objectId;
    if (this.speakingId === job.objectId) this.rank = Math.max(this.rank, rank);
    this.queue.push(job);
    if (!this.playing) void this.next();
    else this.prefetchAhead();
  }
  /** No more sentences will come for this utterance. */
  finish(utteranceId: string): void {
    const busy = this.playing?.utteranceId === utteranceId || this.queue.some((j) => j.utteranceId === utteranceId) || this.held.some((j) => j.utteranceId === utteranceId);
    if (busy) this.finishPending.add(utteranceId);
    else this.utterances.ended(utteranceId, "done");
  }
  /** Stop one object's speech (barge-in, new input, stopSpeaking). Other objects keep their queue. */
  stopObject(objectId: string): void {
    if (this.playing?.objectId === objectId) this.stopCurrent();
    this.queue = this.queue.filter((j) => j.objectId !== objectId);
    this.held = this.held.filter((j) => j.objectId !== objectId);
    this.utterances.endAllFor(objectId, "stopped");
    if (!this.playing && this.queue.length) void this.next();
  }
  /** Stop everyone (barge-in). */
  stopAll(): void {
    const ids = new Set([...this.queue.map((j) => j.objectId), ...this.held.map((j) => j.objectId), ...(this.playing ? [this.playing.objectId] : [])]);
    this.queue = [];
    this.held = [];
    this.stopCurrent();
    for (const id of ids) this.utterances.endAllFor(id, "stopped");
  }
  isSpeaking(objectId?: string): boolean { return objectId ? this.playing?.objectId === objectId || this.speakingId === objectId : this.playing !== null; }
  pause(): void {
    if (this.paused) return;
    this.paused = true;
    if (this.playing) this.o.ttsFor(this.playing.objectId).pause();
  }
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    if (this.playing) this.o.ttsFor(this.playing.objectId).resume();
    const held = this.held;
    this.held = [];
    for (const j of held) this.speak(j);
  }
  /** Synthesize the queued sentences ahead of time (two ahead is enough for zero gaps). */
  private prefetchAhead(): void {
    for (const j of this.queue.slice(0, 2)) this.o.ttsFor(j.objectId).prefetch(j.sentence, j.override);
  }
  private subtitle(job: SpeechJob, subtitleOnly: boolean): void {
    this.o.emit("subtitle", { objectId: job.objectId, name: job.name, text: job.sentence, display: job.display, subtitleOnly, utteranceId: job.utteranceId });
  }
  private async next(): Promise<void> {
    const job = this.queue.shift();
    if (!job) { this.playing = null; this.speakingId = null; this.rank = 0; return; }
    this.playing = job;
    this.speakingId = job.objectId;
    this.rank = Math.max(this.rank, RANK[job.prio]);
    // The subtitle and speech_start wait for the first audio, so text and voice line up even when a
    // voice server needs seconds to synthesize. Sentences with no audio show when the chain gives up.
    let shown = false;
    const show = () => {
      if (shown || this.playing !== job) return;
      shown = true;
      this.subtitle(job, false);
      this.utterances.started(job.utteranceId);
    };
    this.prefetchAhead();
    const ac = new AbortController();
    this.ac = ac;
    let stopLip = () => {};
    let res: { displayOnly: boolean };
    try {
      res = await this.o.ttsFor(job.objectId).speakSentence(job.sentence, {
        voiceOverride: job.override,
        onStart: show,
        onAudioNode: (n) => {
          stopLip();
          const t = this.o.lipTarget(job.objectId);
          if (t) stopLip = startLipSync(t, n, this.o.frames ?? browserFrames);
        },
        onError: (e) => this.o.emit("error", { objectId: job.objectId, code: "W_TTS", message: String((e as Error)?.message ?? e) }),
      }, ac.signal);
    } catch {
      res = { displayOnly: true };
    }
    stopLip();
    if (ac.signal.aborted || this.playing !== job) return;
    show();
    if (res.displayOnly && this.o.textOnlyDelay) await this.o.textOnlyDelay(job.sentence);
    if (ac.signal.aborted || this.playing !== job) return;
    const more = this.queue.some((j) => j.utteranceId === job.utteranceId);
    if (job.last || (!more && this.finishPending.delete(job.utteranceId))) {
      this.utterances.ended(job.utteranceId, res.displayOnly ? "text_only" : "done");
    }
    this.playing = null;
    if (!this.queue.some((j) => j.objectId === this.speakingId)) { this.speakingId = null; this.rank = 0; }
    void this.next();
  }
  private stopCurrent(): void {
    this.ac?.abort();
    const ids = new Set<string>();
    const speaker = this.speakingId;
    if (this.playing) { this.o.ttsFor(this.playing.objectId).stop(); ids.add(this.playing.utteranceId); }
    for (const j of this.queue) if (j.objectId === speaker) ids.add(j.utteranceId);
    this.queue = this.queue.filter((j) => j.objectId !== speaker);
    for (const id of ids) { this.utterances.ended(id, "stopped"); this.finishPending.delete(id); }
    this.playing = null;
    this.speakingId = null;
    this.rank = 0;
    if (this.queue.length) void this.next();
  }
}
