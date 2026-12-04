// createRuntime: loads objects from the inob server, gives you one ObjectHandle per object, and
// emits typed events. Your TypeScript owns the app logic (HP, quizzes, reactions, fallbacks).
import type { Manifest } from "@inob/core";
import { createRenderer, type RenderAdapter, type StageContext, type StageRect } from "@inob/adapters/render";
import { buildVoiceChain, chainOf, type TtsChain } from "@inob/adapters/tts";
import type { SttAdapter, VadAdapter, MotionEvent } from "./input-types.js";
import { MotionPromptBuffer, describeMotion, type MotionBufferOptions } from "./motion-buffer.js";
import { streamLlm, requestTts, fetchObjects, fetchObjectMeta, assetUrl, type ObjectLoadError, type PublicObjectSummary } from "@inob/proxy/client";
import { Emitter, type RuntimeEventName, type RuntimeEvents } from "./events.js";
import { systemClock, type Clock } from "./clock.js";
import { SpeechArbiter } from "./speech-arbiter.js";
import { HeadlessRenderer } from "./headless-renderer.js";
import { ObjectHandle } from "./object-handle.js";
import { htmlAudioSink, type AudioSink, type LlmTransport, type ObjectSource, type RuntimeTransports, type TtsFactory } from "./transports.js";
import type { FrameScheduler } from "./lip-sync.js";
/** What a stage gives the runtime. `createStage` from @inob/adapters/render implements it. */
export interface StageHost {
  context(): StageContext;
  attachObject(id: string, render: RenderAdapter): void;
  detachObject(id: string): void;
  setFrozen(frozen: boolean): void;
  onClick?(fn: (c: { objectId: string; x: number; y: number; pick: { hit: boolean; part: string | null } }) => void): () => void;
  toPixels?(nx: number, ny: number): { x: number; y: number };
}
export interface Features {
  /** false: no LLM requests; askAI() fails at once with ai_failed "ai_disabled". */
  ai: boolean;
  /** false: subtitles only, no audio and no /tts calls. */
  tts: boolean;
  /** false: attachMic() does nothing. */
  mic: boolean;
  /** false: reportMotion() does nothing and no motion context is attached. */
  camera: boolean;
}
export const DEFAULT_FEATURES: Readonly<Features> = Object.freeze({ ai: true, tts: true, mic: true, camera: true });
export interface RuntimeOptions {
  /** inob server base URL (default "/api": the Vite plugin on the same origin). */
  serverUrl?: string;
  /** Omit for a headless runtime (no drawing; events still fire). */
  stage?: StageHost;
  features?: Partial<Features>;
  /** Motion-to-prompt batching (window, cooldown, immediate vs next input). */
  motion?: MotionBufferOptions;
  clock?: Clock;
  transports?: RuntimeTransports;
  /** Pause when the tab is hidden (default true in a browser). */
  pauseOnHidden?: boolean;
  /** Reading time for sentences with no audio. Default 45 ms per character, 0.7–4 s. */
  textOnlyMs?: (sentence: string) => number;
  frames?: FrameScheduler;
}
export interface MicOptions {
  /** Object the user is talking to (for the user_voice event). */
  target?: string | (() => string | undefined | null);
  vad?: VadAdapter;
  /** Stop every object's speech when the VAD hears the user (default true when a VAD is given). */
  bargeIn?: boolean;
  /** Mute recognition while any object speaks, so it never hears itself (default true). */
  muteWhileSpeaking?: boolean;
  /** Wait this long after speech ends before listening again (default 350 ms; room echo). */
  unmuteDelayMs?: number;
}
export interface LoadResult { loaded: ObjectHandle[]; failed: { id: string; error: string }[]; serverErrors: ObjectLoadError[] }
export interface Runtime {
  readonly features: Readonly<Features>;
  /**
   * Change feature switches live (settings toggles). ai off cancels replies being written;
   * tts changes rebuild voices on the next line (tts off silences audio, subtitles continue);
   * mic off stops attached mics; camera off drops pending motions. Emits "features".
   */
  setFeatures(patch: Partial<Features>): void;
  readonly serverUrl: string;
  /** Pending camera/pointer motions for the next AI request. */
  readonly motions: MotionPromptBuffer;
  on<K extends RuntimeEventName>(name: K, fn: (m: RuntimeEvents[K]) => void): () => void;
  /** Objects the server found in /objects (not loaded yet). */
  listAvailable(): Promise<PublicObjectSummary[]>;
  /** Load every object in /objects. An empty /objects loads nothing, with no error. */
  loadAllObjects(): Promise<LoadResult>;
  addObject(id: string): Promise<ObjectHandle>;
  addObjectsByTag(tags: string[]): Promise<LoadResult>;
  removeObject(id: string): Promise<void>;
  object(id: string): ObjectHandle | undefined;
  objects(): ObjectHandle[];
  /** Explicit multi-object messages. Nothing crosses between objects unless you call this. */
  broadcast(name: string, payload?: unknown, opts?: { except?: string | string[]; to?: string[]; from?: string }): string[];
  /** Report typed chat input (emits user_text). */
  userText(text: string, objectId?: string | null): void;
  /** Report a camera/pointer motion: hit-tests the objects, emits "motion", and queues it for the next prompt. */
  reportMotion(m: MotionEvent): RuntimeEvents["motion"] | null;
  /** Wire a speech-to-text adapter: user_voice events, echo-free muting, VAD barge-in. Returns stop(). */
  attachMic(stt: SttAdapter, opts?: MicOptions): Promise<() => void>;
  stopAllSpeech(): void;
  pause(): void;
  resume(): void;
  isPaused(): boolean;
  /** Resolves when nothing is speaking or thinking (tests, scripted demos). */
  idle(): Promise<void>;
  dispose(): Promise<void>;
}
export function createRuntime(opts: RuntimeOptions = {}): Runtime {
  const clock = opts.clock ?? systemClock;
  const serverUrl = (opts.serverUrl ?? "/api").replace(/\/+$/, "");
  const features: Features = { ...DEFAULT_FEATURES, ...opts.features };
  const ev = new Emitter();
  const emit = ev.emit.bind(ev) as Emitter["emit"];
  const t = opts.transports ?? {};
  const llm: LlmTransport = t.llm ?? ((url, body, signal) => streamLlm(url, body, signal));
  const ttsFactory: TtsFactory = t.tts ?? ((voice, ctx) => buildVoiceChain(voice, {
    serverTts: (req, signal) => requestTts(ctx.serverUrl, { objectId: ctx.objectId, text: req.text, voiceOverride: req.voiceOverride }, signal),
  }));
  const source: ObjectSource = t.objects ?? { list: (u) => fetchObjects(u), meta: (u, id) => fetchObjectMeta(u, id) };
  const audio: AudioSink = t.audio ?? htmlAudioSink();
  const handles = new Map<string, ObjectHandle>();
  const loading = new Map<string, Promise<ObjectHandle>>();
  const chains = new Map<string, TtsChain>();
  const motions = new MotionPromptBuffer({ ...(opts.clock ? { clock: opts.clock } : {}), ...opts.motion });
  const ttsFor = (id: string): TtsChain => {
    let c = chains.get(id);
    if (!c) {
      const h = handles.get(id);
      c = features.tts && h ? ttsFactory(h.config.voice, { objectId: id, serverUrl }) : chainOf([]);
      chains.set(id, c);
    }
    return c;
  };
  const textOnlyMs = opts.textOnlyMs ?? ((s: string) => Math.min(4000, Math.max(700, s.length * 45)));
  const arb = new SpeechArbiter({
    ttsFor,
    lipTarget: (id) => handles.get(id),
    emit,
    textOnlyDelay: (s) => new Promise((res) => { const ms = textOnlyMs(s); if (ms <= 0) res(); else clock.setTimeout(res, ms); }),
    ...(opts.frames ? { frames: opts.frames } : {}),
  });
  let pausedReason: "app" | "hidden" | null = null;
  async function load(id: string): Promise<ObjectHandle> {
    const meta = await source.meta(serverUrl, id);
    const resolve = (rel: string) => assetUrl(serverUrl, meta.id, rel);
    const render = opts.stage ? createRenderer(meta.manifest.model_type) : new HeadlessRenderer();
    await render.load(resolve(""), meta.manifest as Manifest, opts.stage ? { stage: opts.stage.context(), resolve } : { resolve });
    const h = new ObjectHandle(meta.config, meta.manifest, meta.persona, render, {
      serverUrl, emit, arb, llm, audio, clock, motions,
      features: () => features,
      assetUrl: resolve,
    }, meta.id);
    for (const rel of Object.values(meta.config.sounds ?? {})) audio.preload(resolve(rel));
    handles.set(meta.id, h);
    opts.stage?.attachObject(meta.id, render);
    emit("objects", { change: "added", objectId: meta.id, name: h.name });
    return h;
  }
  async function loadMany(ids: string[], serverErrors: ObjectLoadError[]): Promise<LoadResult> {
    const loaded: ObjectHandle[] = [];
    const failed: { id: string; error: string }[] = [];
    for (const id of ids) {
      try { loaded.push(await rt.addObject(id)); } catch (e) {
        const error = String((e as Error)?.message ?? e);
        failed.push({ id, error });
        emit("error", { objectId: id, code: "E_LOAD", message: error });
      }
    }
    for (const se of serverErrors) emit("error", { code: se.code, message: `objects/${se.folder}: ${se.message}` });
    return { loaded, failed, serverErrors };
  }
  /** Which object a motion crossed: most path points inside its screen bounds; ties go to the last point. */
  function hitTest(m: MotionEvent): string | null {
    const toPx = opts.stage?.toPixels;
    if (!toPx) return null;
    const pts = [...(m.path ?? []), { x: m.x, y: m.y }].map((p) => toPx(p.x, p.y));
    let best: string | null = null;
    let bestScore = 0;
    for (const [id, h] of handles) {
      const b: StageRect | null = h.render.getScreenBounds();
      if (!b) continue;
      let score = 0;
      pts.forEach((p, i) => { if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) score += i === pts.length - 1 ? 1.5 : 1; });
      if (score > bestScore) { bestScore = score; best = id; }
    }
    return best;
  }
  const unClick = opts.stage?.onClick?.((c) => emit("click", { objectId: c.objectId, part: c.pick.part, x: c.x, y: c.y }));
  let onVisibility: (() => void) | null = null;
  const doc = globalThis.document;
  if (doc && (opts.pauseOnHidden ?? true)) {
    onVisibility = () => { if (doc.visibilityState === "hidden") doPause("hidden"); else doResume("hidden"); };
    doc.addEventListener("visibilitychange", onVisibility);
  }
  function doPause(reason: "app" | "hidden"): void {
    if (pausedReason) return;
    pausedReason = reason;
    arb.pause();
    audio.pause?.();
    opts.stage?.setFrozen(true);
    emit("lifecycle", { state: "paused", reason });
  }
  function doResume(reason: "app" | "hidden"): void {
    if (!pausedReason) return;
    if (reason === "hidden" && pausedReason !== "hidden") return;      // only undo a hidden pause
    pausedReason = null;
    opts.stage?.setFrozen(false);
    audio.resume?.();
    arb.resume();
    emit("lifecycle", { state: "running", reason });
  }
  const mics = new Set<() => void>();
  const FEATURE_KEYS = ["ai", "tts", "mic", "camera"] as const;
  const rt: Runtime = {
    get features() { return features; },
    setFeatures(patch) {
      const prev = { ...features };
      for (const k of FEATURE_KEYS) if (typeof patch[k] === "boolean") features[k] = patch[k];
      if (FEATURE_KEYS.every((k) => prev[k] === features[k])) return;
      if (prev.tts !== features.tts) {
        // Stop audio from the old chains; the next sentence builds a chain with the new setting.
        for (const c of chains.values()) c.stop();
        chains.clear();
      }
      if (prev.ai && !features.ai) for (const h of handles.values()) h.cancelAI();
      if (prev.mic && !features.mic) for (const stop of [...mics]) stop();
      if (prev.camera && !features.camera) motions.clear();
      emit("features", Object.freeze({ ...features }));
    },
    serverUrl,
    motions,
    on: (name, fn) => ev.on(name, fn),
    async listAvailable() { return (await source.list(serverUrl)).objects; },
    async loadAllObjects() {
      const list = await source.list(serverUrl);
      return loadMany(list.objects.map((o) => o.id), list.errors);
    },
    async addObjectsByTag(tags) {
      const list = await source.list(serverUrl);
      return loadMany(list.objects.filter((o) => tags.every((tag) => o.tags.includes(tag))).map((o) => o.id), []);
    },
    addObject(id) {
      const have = handles.get(id);
      if (have) return Promise.resolve(have);
      let p = loading.get(id);
      if (!p) {
        p = load(id).finally(() => loading.delete(id));
        loading.set(id, p);
      }
      return p;
    },
    async removeObject(id) {
      const h = handles.get(id);
      if (!h) return;
      h.stopSpeaking();
      opts.stage?.detachObject(id);
      h.render.dispose();
      handles.delete(id);
      chains.get(id)?.stop();
      chains.delete(id);
      emit("objects", { change: "removed", objectId: id, name: h.name });
    },
    object: (id) => handles.get(id),
    objects: () => [...handles.values()],
    broadcast(name, payload, o = {}) {
      const except = new Set(Array.isArray(o.except) ? o.except : o.except ? [o.except] : []);
      const targets = (o.to ?? [...handles.keys()]).filter((id) => handles.has(id) && !except.has(id));
      for (const id of targets) handles.get(id)!.deliver(name, payload, o.from ?? null);
      emit("message", { name, payload, targets, from: o.from ?? null });
      return targets;
    },
    userText(text, objectId = null) { emit("user_text", { text, objectId }); },
    reportMotion(m) {
      if (!features.camera) return null;
      const objectId = hitTest(m);
      const h = objectId ? handles.get(objectId) : undefined;
      const targeted = { ...m, ...(objectId ? { targetId: objectId } : {}), ...(h ? { targetName: h.name } : {}) };
      motions.record(targeted);
      const msg = { objectId, gesture: m.gesture, summary: describeMotion(targeted), motion: m };
      emit("motion", msg);
      return msg;
    },
    async attachMic(stt, o = {}) {
      if (!features.mic) {
        emit("error", { code: "mic_disabled", message: "the microphone is turned off (features.mic = false)" });
        return () => {};
      }
      const pick = () => (typeof o.target === "function" ? o.target() ?? null : o.target ?? null);
      const offs: (() => void)[] = [];
      offs.push(stt.onFinal((text) => emit("user_voice", { text, objectId: pick() })));
      offs.push(stt.onPartial((text) => emit("user_voice_partial", { text })));
      offs.push(stt.onError((e) => emit("error", { code: `stt_${e.code}`, message: e.message })));
      if (o.muteWhileSpeaking ?? true) {
        let unmute: unknown = null;
        offs.push(ev.on("speech_start", () => {
          if (unmute !== null) { clock.clearTimeout(unmute); unmute = null; }
          stt.setMuted?.(true);
        }));
        offs.push(ev.on("speech_end", () => {
          if (unmute !== null) clock.clearTimeout(unmute);
          unmute = clock.setTimeout(() => { unmute = null; if (!arb.isSpeaking()) stt.setMuted?.(false); }, o.unmuteDelayMs ?? 350);
        }));
      }
      if (o.vad) {
        offs.push(o.vad.onSpeechStart(() => {
          if (o.bargeIn ?? true) {
            for (const h of handles.values()) if (h.isSpeaking) h.stopSpeaking();
            arb.stopAll();
          }
          emit("user_speaking", { objectId: pick() });
        }));
      }
      try {
        if (o.vad && !(stt as { name?: string }).name?.startsWith("whisper")) await o.vad.start();
        await stt.start();
      } catch (e) {
        offs.forEach((f) => f());
        throw e;
      }
      const stop = () => { stt.stop(); o.vad?.stop(); offs.forEach((f) => f()); mics.delete(stop); };
      mics.add(stop);
      return stop;
    },
    stopAllSpeech() { for (const h of handles.values()) h.stopSpeaking(); arb.stopAll(); },
    pause() { doPause("app"); },
    resume() { doResume("app"); },
    isPaused: () => pausedReason !== null,
    idle: () => new Promise<void>((res) => {
      const check = () => {
        const busy = arb.isSpeaking() || [...handles.values()].some((h) => h.isThinking);
        if (!busy) res(); else globalThis.setTimeout(check, 5);
      };
      check();
    }),
    async dispose() {
      for (const stop of [...mics]) stop();
      for (const id of [...handles.keys()]) await rt.removeObject(id);
      motions.clear();
      audio.dispose?.();
      unClick?.();
      if (onVisibility) globalThis.document?.removeEventListener("visibilitychange", onVisibility);
    },
  };
  return rt;
}
