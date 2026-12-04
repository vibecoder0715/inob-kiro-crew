// Property: object.yaml round trip, and the parser never throws.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { parseObjectYaml } from "../src/parse/parse-object.js";
import { serializeObjectConfig } from "../src/parse/serialize-object.js";
import { ObjectSchema, type ObjectConfig } from "../src/schema/object-schema.js";
const arbText = fc.string({ minLength: 1, maxLength: 30 }).filter((s) => s.trim().length > 0);
const arbName = fc.stringMatching(/^[A-Za-z][A-Za-z0-9_]{0,8}$/);
const arbBrain = fc.record({
  provider: fc.constantFrom("ollama", "gemini", "openai", "lmstudio"),
  model: fc.stringMatching(/^[a-z0-9.:-]{1,12}$/),
  api_key: fc.option(fc.string({ maxLength: 20 }), { nil: undefined }),
  base_url: fc.option(fc.constantFrom("http://127.0.0.1:11434/v1", "https://api.example.com/v1"), { nil: undefined }),
  think: fc.option(fc.boolean(), { nil: undefined }),
  timeout_ms: fc.option(fc.integer({ min: 500, max: 120000 }), { nil: undefined }),
}, { requiredKeys: ["provider", "model"] });
export const arbObjectConfig: fc.Arbitrary<ObjectConfig> = fc.record({
  name: arbText.map((s) => s.slice(0, 80)),
  model: fc.constantFrom("model.glb", "model.vrm", "sprite.json"),
  tags: fc.option(fc.uniqueArray(fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,6}$/), { maxLength: 3 }), { nil: undefined }),
  persona: fc.option(arbText, { nil: undefined }),
  procedural: fc.boolean(),
  alias: fc.option(fc.dictionary(arbName, arbName, { maxKeys: 3 }), { nil: undefined }),
  brain: fc.option(fc.array(arbBrain, { maxLength: 3 }), { nil: undefined }),
  ai: fc.option(fc.record({ enabled: fc.boolean(), history: fc.integer({ min: 0, max: 50 }), actions: fc.array(arbName, { maxLength: 3 }) }, { requiredKeys: [] }), { nil: undefined }),
  sounds: fc.option(fc.dictionary(arbName, arbName.map((n) => `sounds/${n}.wav`), { maxKeys: 3 }), { nil: undefined }),
}, { requiredKeys: ["name", "model", "procedural"] }).map((c) => ObjectSchema.parse(JSON.parse(JSON.stringify(c))) as ObjectConfig);
describe("Property: object.yaml round trip", () => {
  it("parse(serialize(c)) deep-equals c", () => {
    fc.assert(fc.property(arbObjectConfig, (c) => {
      const r = parseObjectYaml(serializeObjectConfig(c));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.value).toEqual(c);
    }));
  });
});
describe("Property: parser robustness", () => {
  const yamlish = fc.array(
    fc.constantFrom("name: x\n", "model: m.glb\n", "persona: |\n  hi\n", "  - ", ": ", "{", "}", "[", "]", "&a ", "*a", "!tag ", "\n", "  ", "brain:\n", "on:\n", "#c\n", "'", '"', "---\n"),
    { maxLength: 30 },
  ).map((a) => a.join(""));
  it("never throws and returns ok or errors with a path", () => {
    fc.assert(fc.property(fc.oneof(fc.string(), fc.fullUnicodeString(), yamlish), (text) => {
      const r = parseObjectYaml(text);
      if (!r.ok) {
        expect(r.errors.length).toBeGreaterThan(0);
        for (const e of r.errors) expect(typeof e.path).toBe("string");
      }
    }));
  });
});
