// One loaded object. Everything an app does to an object goes through its handle; nothing reaches
// another object unless your code says so (rt.broadcast, obj.addContext).
import {
  buildMenu, buildPrompt, effectiveAi, resolveAction, sanitize, toSpeech, ReplyStream, SentenceChunker,
  type Manifest, type PublicObjectConfig, type ValidatedItem,
} from "@inob/core";
import type { RenderAdapter } from "@inob/adapters/render";
import type { VoiceOverride } from "@inob/adapters/tts";
import type { MotionPromptBuffer } from "./motion-buffer.js";
import type { BrainAttempt } from "@inob/proxy/client";
import type { Emitter } from "./events.js";
import type { SpeechArbiter, SpeechPriority } from "./speech-arbiter.js";
import type { AudioSink, LlmTransport } from "./transports.js";
import type { Clock } from "./clock.js";
export interface Turn { user: string; assistant: string }
export interface SayOptions {
  /** Voice reference for this line only (e.g. a sad clip), relative to the object folder. */
  refAudio?: string;
  refText?: string;
  voiceId?: string;
  priority?: SpeechPriority;
  /** Remember the line, so the next AI reply knows it was said (default false). */
  saveToHistory?: boolean;
  /** Stop what this object is saying first (default true). */
  interrupt?: boolean;
}
export interface AskOptions {
  /** "[User motion: ...]" line. Omit to attach the runtime's pending motions automatically; false to skip. */
  motionContext?: string | false;
  /** More plain-English facts for this reply only. */
  extraContext?: string[];
  /** One-off instruction (system role). */
  instruction?: string;
  /** Event tags the AI may use in this reply ([event:<name>]), delivered as ai_tag events. */
  events?: string[];
  /** Store this turn in the object's history (default true). */
  saveToHistory?: boolean;
  /** Speak the reply (default true). false = text only (ai_token / ai_reply events). */
  speak?: boolean;
  priority?: SpeechPriority;
  voiceOverride?: { refAudio?: string; refText?: string; voiceId?: string };
  maxTokens?: number;
  temperature?: number;
}
export type AiResult =
  | { ok: true; requestId: string; text: string; provider: string; model: string; tags: ValidatedItem[] }
  | { ok: false; requestId: string; code: string; message: string; retryable: boolean; attempts: BrainAttempt[] };
export interface HandleDeps {
  serverUrl: string;
  emit: Emitter["emit"];
  arb: SpeechArbiter;
  llm: LlmTransport;
  audio: AudioSink;
  clock: Clock;
  features: () => { ai: boolean; tts: boolean; camera: boolean };
  motions: MotionPromptBuffer;
  assetUrl: (rel: string) => string;
}
const MAX_HISTORY = 50;
const MAX_CONTEXT = 24;
/** No data at all from the server for this long ends the request (longer than a cold model load). */
const IDLE_TIMEOUT_MS = 300_000;
let requestSeq = 0;
export class ObjectHandle {
  readonly id: string;
  readonly name: string;
  readonly tags: string[];
  private turns: Turn[] = [];
  private notes: string[] = [];
  private ai: { ac: AbortController; settle: (r: AiResult) => void; requestId: string } | null = null;
  private messageFns = new Set<(name: string, payload: unknown, from: string | null) => void>();
  constructor(
    readonly config: PublicObjectConfig,
    readonly manifest: Manifest,
    readonly persona: string,
    readonly render: RenderAdapter,
    private d: HandleDeps,
    id: string,
  ) {
    this.id = id;
    this.name = config.name;
    this.tags = config.tags ?? [];
  }
  // ---- introspection ----
  /** Action names you can play: alias names plus every clip / procedural motion in the model. */
  get actions(): string[] { return buildMenu({ alias: this.config.alias }, this.manifest).actions; }
  get expressions(): string[] { return this.manifest.expressions.slice(); }
  get parts(): string[] { return this.manifest.parts.map((p) => p.name); }
  /** Sound names from object.yaml `sounds`. */
  get sounds(): string[] { return Object.keys(this.config.sounds ?? {}); }
  get history(): readonly Turn[] { return this.turns; }
  get context(): readonly string[] { return this.notes; }
  get hasAI(): boolean { return effectiveAi(this.config).enabled; }
  get isSpeaking(): boolean { return this.d.arb.isSpeaking(this.id); }
  get isThinking(): boolean { return this.ai !== null; }
  clearHistory(): void { this.turns = []; }
  // ---- visuals ----
  /** Play an action (alias names work). Unknown names change nothing and return false. */
  play(action: string, opts: { loop?: boolean; hold?: boolean } = {}): boolean {
    const name = resolveAction({ alias: this.config.alias }, this.manifest, action);
    if (!name) { this.warn("W_UNKNOWN_ACTION", `play("${action}"): not in this model (have: ${this.actions.join(", ")})`); return false; }
    this.render.play(name, opts);
    return true;
  }
  /** Set an expression (morph target, VRM expression, or sprite tag) to a weight 0..1. */
  setFace(expression: string, weight = 1): boolean {
    const sprite = this.manifest.model_type === "sprite" && this.manifest.actions.some((a) => a.name === expression);
    if (!sprite && !this.manifest.expressions.includes(expression)) { this.warn("W_UNKNOWN_FACE", `setFace("${expression}"): not in this model`); return false; }
    this.render.setExpression(expression, weight);
    return true;
  }
  highlight(part: string, on = true): boolean {
    if (!this.parts.includes(part)) { this.warn("W_UNKNOWN_PART", `highlight("${part}"): not in this model`); return false; }
    this.render.highlight(part, on);
    return true;
  }
  detach(part: string): boolean {
    if (!this.parts.includes(part) || !this.render.detach) { this.warn("W_UNKNOWN_PART", `detach("${part}"): not a detachable part`); return false; }
    this.render.detach(part);
    return true;
  }
  attach(part: string): boolean {
    if (!this.parts.includes(part) || !this.render.attach) return false;
    this.render.attach(part);
    return true;
  }
  // ---- audio ----
  /** Play a sound from this object's own folder, by its name in `sounds` (or its path under sounds/). */
  playSound(name: string, opts: { volume?: number } = {}): boolean {
    const rel = this.config.sounds?.[name] ?? (this.manifest.sounds.includes(name) ? name : undefined);
    if (!rel) { this.warn("W_UNKNOWN_SOUND", `playSound("${name}"): not in sounds (have: ${this.sounds.join(", ") || "none"})`); return false; }
    this.d.audio.play(this.d.assetUrl(rel), opts);
    return true;
  }
  /** Speak text (no AI). Resolves when it has been spoken (or stopped). */
  async say(text: string, opts: SayOptions = {}): Promise<void> {
    if (opts.interrupt ?? true) this.d.arb.stopObject(this.id);
    const sentences = splitSentences(text);
    if (!sentences.length) return;
    const override = voiceOverrideOf(opts);
    const u = this.d.arb.newUtterance(this.id, "say");
    const done = this.d.arb.utterances.whenEnded(u);
    sentences.forEach((s, i) => this.d.arb.speak({
      objectId: this.id, name: this.name, sentence: s.speech, display: s.display, prio: opts.priority ?? "normal",
      utteranceId: u, last: i === sentences.length - 1, override,
    }));
    if (opts.saveToHistory) this.addContext(`You just said: "${toSpeech(text).slice(0, 300)}"`);
    await done;
  }
  /** Stop speaking and cancel a reply that is still being written. */
  stopSpeaking(): void {
    this.cancelAI();
    this.d.arb.stopObject(this.id);
  }
  // ---- memory ----
  /** A silent note for the next AI reply (e.g. "Boo just got hit."). Used once, then cleared. */
  addContext(note: string): void {
    const n = String(note).trim();
    if (!n) return;
    this.notes.push(n.slice(0, 500));
    if (this.notes.length > MAX_CONTEXT) this.notes.splice(0, this.notes.length - MAX_CONTEXT);
  }
  clearContext(): void { this.notes = []; }
  /** Listen for rt.broadcast() messages delivered to this object. */
  onMessage(fn: (name: string, payload: unknown, from: string | null) => void): () => void {
    this.messageFns.add(fn);
    return () => this.messageFns.delete(fn);
  }
  /** @internal */
  deliver(name: string, payload: unknown, from: string | null): void {
    for (const fn of [...this.messageFns]) {
      try { fn(name, payload, from); } catch (e) { this.warn("E_LISTENER", `onMessage: ${String((e as Error)?.message ?? e)}`); }
    }
  }
  // ---- AI ----
  /** Cancel the reply being written (it resolves with code "aborted"; no ai_failed event). */
  cancelAI(): void {
    const cur = this.ai;
    if (!cur) return;
    this.ai = null;
    cur.ac.abort();
    cur.settle({ ok: false, requestId: cur.requestId, code: "aborted", message: "cancelled", retryable: false, attempts: [] });
  }
  /**
   * Ask this object's own brain. Streams tags and sentences as they arrive: speech starts on the
   * first sentence and later sentences are synthesized while earlier ones play. On failure an
   * `ai_failed` event carries the reason; nothing is spoken for you.
   */
  askAI(userText: string, opts: AskOptions = {}): Promise<AiResult> {
    const requestId = `${this.id}#${++requestSeq}`;
    const features = this.d.features();
    const fail = (code: string, message: string, retryable = false, attempts: BrainAttempt[] = []): AiResult => {
      this.d.emit("ai_failed", { objectId: this.id, requestId, code, message, retryable, attempts });
      return { ok: false, requestId, code, message, retryable, attempts };
    };
    if (!features.ai) return Promise.resolve(fail("ai_disabled", "AI is turned off (features.ai = false)"));
    if (!this.config.brain?.length) return Promise.resolve(fail("no_brain", `${this.name} has no brain in object.yaml`));
    if (this.config.ai?.enabled === false) return Promise.resolve(fail("ai_disabled", `${this.name} has ai.enabled: false`));
    this.cancelAI();
    this.d.arb.stopObject(this.id);
    const ac = new AbortController();
    return new Promise<AiResult>((resolve) => {
      let settled = false;
      const settle = (r: AiResult) => { if (!settled) { settled = true; resolve(r); } };
      this.ai = { ac, settle, requestId };
      void this.runAI(userText, opts, requestId, ac, settle, fail);
    });
  }
  private async runAI(
    userText: string, opts: AskOptions, requestId: string, ac: AbortController,
    settle: (r: AiResult) => void, fail: (code: string, message: string, retryable?: boolean, attempts?: BrainAttempt[]) => AiResult,
  ): Promise<void> {
    const d = this.d;
    const ai = effectiveAi(this.config);
    const menu = buildMenu(this.config, this.manifest, opts.events ? { events: opts.events } : {});
    let motion: string | undefined;
    if (typeof opts.motionContext === "string") motion = opts.motionContext;
    else if (opts.motionContext === undefined && d.features().camera && d.motions.mode === "next_input") {
      const pending = d.motions.peek();
      if (pending && (!pending.targetId || pending.targetId === this.id)) motion = d.motions.take()?.summary;
    }
    const notes = this.notes;
    this.notes = [];
    const contextLines = [...notes, ...(opts.extraContext ?? []), ...(motion ? [motion] : [])];
    const { messages } = buildPrompt({
      name: this.name, persona: this.persona, menu, history: this.turns.slice(-ai.history),
      contextLines, instruction: opts.instruction, userText: userText || "(The user did not say anything. React to what you know right now.)",
    });
    const stream = new ReplyStream({ alias: this.config.alias, idle_action: this.config.idle_action }, this.manifest, menu);
    const speak = opts.speak ?? true;
    const u = speak ? d.arb.newUtterance(this.id, "reply") : null;
    const override = opts.voiceOverride ? voiceOverrideOf(opts.voiceOverride) : undefined;
    let pendingAction: string | null = null;
    let provider = "";
    let model = "";
    let idle: unknown = null;
    let idleFired = false;
    const armIdle = () => {
      if (idle !== null) d.clock.clearTimeout(idle);
      idle = d.clock.setTimeout(() => { idleFired = true; ac.abort(); }, IDLE_TIMEOUT_MS);
    };
    const current = () => this.ai?.requestId === requestId;
    const applyTags = (tags: ValidatedItem[]) => {
      for (const t of tags) {
        if (t.type === "action") pendingAction = t.value;
        else if (t.type === "face") this.render.setExpression(t.value, 1);
        else if (t.type === "part") this.render.highlight(t.value, true);
        if (t.type !== "action" && t.type !== "text") d.emit("ai_tag", { objectId: this.id, requestId, kind: t.type, value: t.value });
      }
    };
    const playPending = () => {
      if (!pendingAction) return;
      this.render.play(pendingAction, {});
      d.emit("ai_tag", { objectId: this.id, requestId, kind: "action", value: pendingAction });
      pendingAction = null;
    };
    const enqueue = (sentences: { speech: string; display: import("@inob/core").DisplaySpan[] }[], final: boolean) => {
      sentences.forEach((s, i) => {
        playPending();
        if (u) d.arb.speak({ objectId: this.id, name: this.name, sentence: s.speech, display: s.display, prio: opts.priority ?? "user", utteranceId: u, last: final && i === sentences.length - 1, override });
      });
    };
    const restoreNotes = () => { this.notes = [...notes, ...this.notes]; };
    d.emit("ai_start", { objectId: this.id, requestId });
    armIdle();
    try {
      const body = {
        objectId: this.id, messages,
        ...(opts.maxTokens ? { max_tokens: opts.maxTokens } : {}),
        ...(opts.temperature !== undefined ? { brainOverride: { temperature: opts.temperature } } : {}),
      };
      for await (const chunk of d.llm(d.serverUrl, body, ac.signal)) {
        if (ac.signal.aborted || !current()) break;
        armIdle();
        if (chunk.kind === "meta") { provider = chunk.provider; model = chunk.model; continue; }
        if (chunk.kind === "thinking") { d.emit("ai_thinking", { objectId: this.id, requestId, provider: chunk.provider, model: chunk.model }); continue; }
        if (chunk.kind === "loading") { d.emit("ai_loading", { objectId: this.id, requestId, provider: chunk.provider, model: chunk.model }); continue; }
        if (chunk.kind === "skip") continue;
        if (chunk.kind === "error") {
          if (chunk.code === "aborted") break;
          if (u) { if (stream.hasVisibleText) d.arb.finish(u); else d.arb.utterances.ended(u, "stopped"); }
          restoreNotes();
          this.ai = null;
          settle(fail(chunk.code, chunk.message, chunk.retryable, chunk.attempts));
          return;
        }
        if (chunk.kind === "done") { provider = chunk.provider || provider; model = chunk.model || model; break; }
        const step = stream.push(chunk.delta);
        if (step.text) d.emit("ai_token", { objectId: this.id, requestId, text: step.text });
        applyTags(step.tags);
        enqueue(step.sentences, false);
      }
      if (!current()) { if (u) d.arb.utterances.ended(u, "stopped"); return; }   // cancelled: cancelAI() settled it
      if (ac.signal.aborted) {
        if (u) d.arb.utterances.ended(u, "stopped");
        restoreNotes();
        this.ai = null;
        settle(idleFired ? fail("timeout", `no data from the server for ${IDLE_TIMEOUT_MS / 1000} s`, true) : { ok: false, requestId, code: "aborted", message: "cancelled", retryable: false, attempts: [] });
        return;
      }
      const end = stream.end();
      if (end.text) d.emit("ai_token", { objectId: this.id, requestId, text: end.text });
      applyTags(end.tags);
      enqueue(end.sentences, true);
      playPending();                                                 // a tag with no text still plays
      if (u && !end.sentences.length) d.arb.finish(u);
      this.ai = null;
      const text = toSpeech(stream.text);
      if (!text) {
        if (u) d.arb.utterances.ended(u, "stopped");
        restoreNotes();
        settle(fail("empty_reply", "the model sent no speakable text", true));
        return;
      }
      if (opts.saveToHistory ?? true) {
        this.turns.push({ user: [userText, motion].filter(Boolean).join(" ") || "(silence)", assistant: text });
        if (this.turns.length > MAX_HISTORY) this.turns.splice(0, this.turns.length - MAX_HISTORY);
      }
      d.emit("ai_reply", { objectId: this.id, requestId, text, provider, model });
      settle({ ok: true, requestId, text, provider, model, tags: stream.tags });
    } catch (e) {
      if (u) d.arb.utterances.ended(u, "stopped");
      if (current()) {
        this.ai = null;
        restoreNotes();
        settle(fail("network", String((e as Error)?.message ?? e), true));
      }
    } finally {
      if (idle !== null) d.clock.clearTimeout(idle);
    }
  }
  private warn(code: string, message: string): void { this.d.emit("error", { objectId: this.id, code, message }); }
}
function voiceOverrideOf(o: { refAudio?: string | undefined; refText?: string | undefined; voiceId?: string | undefined }): VoiceOverride | undefined {
  if (!o.refAudio && !o.refText && !o.voiceId) return undefined;
  const v: VoiceOverride = {};
  if (o.refAudio) v.refAudio = o.refAudio;
  if (o.refText) v.refText = o.refText;
  if (o.voiceId) v.voiceId = o.voiceId;
  return v;
}
/** Sentences of plain text, sanitized for speech and display. */
export function splitSentences(text: string): { speech: string; display: import("@inob/core").DisplaySpan[] }[] {
  const c = new SentenceChunker();
  return [...c.push(String(text ?? "")), ...c.end()]
    .map((raw) => { const s = sanitize(raw); return { speech: s.speech, display: s.display }; })
    .filter((s) => s.speech.length > 0 || s.display.length > 0);
}
