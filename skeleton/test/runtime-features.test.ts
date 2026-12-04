import { describe, expect, it } from "vitest";
import { createRuntime, FakeClock, type RuntimeEvents } from "@inob/runtime";
import { sanitizePublicConfig, parseObjectYaml, type Manifest } from "@inob/core";
import { chainOf, type TtsAdapter } from "@inob/adapters/tts";
import type { LlmChunk, PublicObjectMeta } from "@inob/proxy/client";

const yaml = `name: Bot\nid: bot\nmodel: model.glb\nprocedural: true\nbrain:\n  - provider: ollama\n    model: qwen3:8b\n`;
const manifest: Manifest = {
  manifest_version: 1, scanner_version: "t", object_id: "bot", model_type: "glb", source_hashes: { "model.glb": "x" },
  actions: [{ name: "idle-bob", source: "procedural", duration_ms: 2000, loop: true }], expressions: [], parts: [], bones: [],
  mouth: [], sounds: [], has_voice_ref: false, warnings: [],
};
function meta(): PublicObjectMeta {
  const r = parseObjectYaml(yaml);
  if (!r.ok) throw new Error("bad yaml");
  return { id: "bot", folder: "bot", config: sanitizePublicConfig(r.value), manifest, persona: "" };
}
function setup() {
  const clock = new FakeClock();
  let ttsBuilt = 0;
  let audioStops = 0;
  const audio: TtsAdapter = {
    name: "fake", isAvailable: () => true,
    async speak(_t, o) { o.onStart?.(); o.onEnd?.(); },
    stop() { audioStops++; },
  };
  async function* reply(): AsyncGenerator<LlmChunk> {
    yield { kind: "meta", provider: "ollama", model: "qwen3:8b" };
    yield { kind: "delta", delta: "Hello there." };
    yield { kind: "done", provider: "ollama", model: "qwen3:8b" };
  }
  const rt = createRuntime({
    clock, pauseOnHidden: false, textOnlyMs: () => 0,
    transports: {
      objects: { list: async () => ({ objects: [], errors: [] }), meta: async () => meta() },
      llm: () => reply(),
      tts: () => { ttsBuilt++; return chainOf([audio]); },
      audio: { preload() {}, play() {} },
    },
  });
  return { rt, clock, counts: { get ttsBuilt() { return ttsBuilt; }, get audioStops() { return audioStops; } } };
}

describe("rt.setFeatures (live settings)", () => {
  it("emits a frozen features snapshot, only when something changed", () => {
    const { rt } = setup();
    const seen: RuntimeEvents["features"][] = [];
    rt.on("features", (f) => seen.push(f));
    rt.setFeatures({ ai: false });
    rt.setFeatures({ ai: false });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual({ ai: false, tts: true, mic: true, camera: true });
    expect(Object.isFrozen(seen[0])).toBe(true);
    expect(rt.features.ai).toBe(false);
  });

  it("ai off: askAI fails at once with ai_disabled; ai on again: replies work", async () => {
    const { rt } = setup();
    const bot = await rt.addObject("bot");
    const failed: string[] = [];
    rt.on("ai_failed", (e) => failed.push(e.code));
    rt.setFeatures({ ai: false });
    expect(await bot.askAI("hi")).toMatchObject({ ok: false, code: "ai_disabled" });
    expect(failed).toEqual(["ai_disabled"]);
    rt.setFeatures({ ai: true });
    expect(await bot.askAI("hi")).toMatchObject({ ok: true, text: "Hello there." });
  });

  it("tts off: lines become subtitles with no audio chain; tts on rebuilds the voice", async () => {
    const { rt, counts } = setup();
    const bot = await rt.addObject("bot");
    const subs: boolean[] = [];
    const ends: string[] = [];
    rt.on("subtitle", (s) => subs.push(s.subtitleOnly));
    rt.on("speech_end", (e) => ends.push(e.reason));
    await bot.say("One.");
    expect(counts.ttsBuilt).toBe(1);
    expect(ends).toEqual(["done"]);
    rt.setFeatures({ tts: false });
    expect(counts.audioStops).toBeGreaterThan(0);
    await bot.say("Two.");
    expect(counts.ttsBuilt).toBe(1);
    expect(ends[1]).toBe("text_only");
    rt.setFeatures({ tts: true });
    await bot.say("Three.");
    expect(counts.ttsBuilt).toBe(2);
    expect(ends[2]).toBe("done");
    expect(subs).toHaveLength(3);
  });

  it("mic off stops attached mics and refuses new ones", async () => {
    const { rt } = setup();
    let stopped = 0;
    const stt = {
      name: "fake", isAvailable: () => true, async start() {}, stop() { stopped++; },
      onPartial: () => () => {}, onFinal: () => () => {}, onError: () => () => {},
    };
    await rt.attachMic(stt);
    rt.setFeatures({ mic: false });
    expect(stopped).toBe(1);
    const errors: string[] = [];
    rt.on("error", (e) => errors.push(e.code));
    await rt.attachMic(stt);
    expect(errors).toContain("mic_disabled");
  });
});
