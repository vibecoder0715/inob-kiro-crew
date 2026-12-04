import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { parseObjectYaml } from "../src/parse/parse-object.js";
import { effectiveAi, objectId } from "../src/schema/defaults.js";
import { isPersonaPath } from "../src/schema/persona.js";
import { sanitizePublicConfig } from "../src/schema/public-config.js";
import { parseManifest } from "../src/manifest/manifest-schema.js";
import { ObjectSchema } from "../src/schema/object-schema.js";
import { BASE, cfgOf, huTao, manifestOf } from "./fixtures.js";
const bad = (yaml: string) => {
  const r = parseObjectYaml(yaml);
  expect(r.ok).toBe(false);
  return r.ok ? [] : r.errors;
};
const paths = (yaml: string) => bad(yaml).map((e) => e.path);
describe("object.yaml schema", () => {
  it("accepts the full sample traits and applies defaults", () => {
    const h = huTao();
    expect(h.brain?.[0]).toMatchObject({ provider: "ollama", think: false, timeout_ms: 15000, base_url: "http://127.0.0.1:11434/v1" });
    expect(h.voice).toMatchObject({ provider: "gpt-sovits", ref_audio: "voice/ref.wav" });
    expect(cfgOf(BASE).procedural).toBe(false);
  });
  it("needs only name and model; persona is optional", () => {
    expect(parseObjectYaml(BASE).ok).toBe(true);
    expect(paths("model: m.glb\n")).toContain("name");
    expect(paths("name: T\n")).toContain("model");
  });
  it("rejects bad ids, long names, bad URLs, and out-of-range timeouts", () => {
    expect(paths(BASE + "id: Bad_Id\n")).toContain("id");
    expect(paths(`name: ${"x".repeat(81)}\nmodel: m.glb\n`)).toContain("name");
    expect(paths(BASE + "brain: [{ provider: ollama, model: m, base_url: not-a-url }]\n")).toContain("brain.0.base_url");
    expect(paths(BASE + "brain: [{ provider: ollama, model: m, timeout_ms: 100 }]\n")).toContain("brain.0.timeout_ms");
  });
  it("accepts api_key values (including empty) on brain and voice", () => {
    expect(parseObjectYaml(BASE + "brain: [{ provider: gemini, model: g, api_key: \"\" }]\n").ok).toBe(true);
    expect(parseObjectYaml(BASE + "voice: { provider: elevenlabs, api_key: xi-123, voice_id: v }\n").ok).toBe(true);
    expect(parseObjectYaml(BASE + "voice: none\n").ok).toBe(true);
    expect(parseObjectYaml(BASE + "voice: { provider: webspeech, fallback: false }\n").ok).toBe(true);
  });
  it("old rules-engine keys fail with a migration hint", () => {
    const errs = bad(BASE + "state:\n  hp: { type: number, min: 0, max: 10, start: 5 }\non:\n  click: {}\n");
    expect(errs.map((e) => e.code)).toEqual(["E_REMOVED_KEY", "E_REMOVED_KEY"]);
    expect(errs[0]!.message).toContain("TypeScript");
    expect(errs[0]!.line).toBe(3);
  });
  it("rejects unknown keys and bad sound names/extensions", () => {
    expect(paths(BASE + "colour: red\n")).toEqual([""]);
    expect(paths(BASE + "sounds: { hit: sounds/hit.exe }\n")).toContain("sounds.hit");
    expect(paths(BASE + "sounds: { '1x': sounds/a.wav }\n")).toContain("sounds.1x");
  });
  it("effectiveAi: on with a brain, off without, off when disabled; allow-lists stay undefined", () => {
    expect(effectiveAi(cfgOf(BASE))).toEqual({ enabled: false, max_tokens: 150, history: 8 });
    expect(effectiveAi(huTao()).enabled).toBe(true);
    expect(effectiveAi(huTao()).actions).toBeUndefined();
    expect(effectiveAi(cfgOf(BASE + "brain: [{ provider: ollama, model: m }]\nai: { enabled: false }\n")).enabled).toBe(false);
  });
  it("objectId uses id, else a safe folder name", () => {
    expect(objectId({ id: "x" }, "Folder")).toBe("x");
    expect(objectId({}, "My Char")).toBe("my-char");
    expect(objectId({}, "___")).toBe("object");
  });
  it("isPersonaPath", () => {
    expect(isPersonaPath("persona.md")).toBe(true);
    expect(isPersonaPath("notes/p.txt")).toBe(true);
    expect(isPersonaPath("A goblin.\nlikes persona.md")).toBe(false);
    expect(isPersonaPath("A grumpy goblin")).toBe(false);
  });
});
describe("sanitizePublicConfig", () => {
  it("strips every api_key and base_url, keeps the rest, never mutates the input", () => {
    const h = huTao();
    const before = JSON.stringify(h);
    const pub = sanitizePublicConfig(h);
    const text = JSON.stringify(pub);
    expect(text).not.toContain("AIza-test-secret-value-123456");
    expect(text).not.toContain("11434");
    expect(text).not.toContain("9880");
    expect(text).not.toContain("\"api_key\"");
    expect(text).not.toContain("\"base_url\"");
    expect(pub.brain).toEqual([
      { provider: "ollama", model: "qwen3:8b", think: false, has_key: false, custom_url: true },
      { provider: "gemini", model: "gemini-2.5-flash-lite", has_key: true, custom_url: false },
    ]);
    expect(pub.voice).toMatchObject({ provider: "gpt-sovits", has_key: false, has_base_url: true, ref_audio: "voice/ref.wav" });
    expect(pub.persona).toContain("Wangsheng");
    expect(JSON.stringify(h)).toBe(before);
  });
  it("property: no secret value survives, for any key and URL", () => {
    fc.assert(fc.property(
      fc.stringMatching(/^[A-Za-z0-9_-]{12,40}$/),
      fc.stringMatching(/^[a-z]{3,10}$/),
      fc.integer({ min: 1024, max: 65535 }),
      (key, host, port) => {
        const url = `http://${host}.lan:${port}/v1`;
        const cfg = ObjectSchema.parse({
          name: "N", model: "m.glb",
          brain: [{ provider: "openai", model: "m", api_key: key, base_url: url }],
          voice: { provider: "openai", api_key: key, base_url: url },
        });
        const text = JSON.stringify(sanitizePublicConfig(cfg));
        expect(text).not.toContain(key);
        expect(text).not.toContain(`${host}.lan`);
      },
    ));
  });
});
describe("manifest schema", () => {
  it("rejects version 2 and empty actions; accepts a valid manifest", () => {
    expect(parseManifest({ ...manifestOf(["Idle"]), manifest_version: 2 }).ok).toBe(false);
    expect(parseManifest(manifestOf([])).ok).toBe(false);
    expect(parseManifest(JSON.stringify(manifestOf(["Idle"]))).ok).toBe(true);
  });
  it("accepts structured mouth entries and rejects the old string form", () => {
    expect(parseManifest(manifestOf(["Idle"], { mouth: [{ shape: "aa", meshes: ["Head"] }] })).ok).toBe(true);
    expect(parseManifest({ ...manifestOf(["Idle"]), mouth: ["aa"] }).ok).toBe(false);
  });
});
