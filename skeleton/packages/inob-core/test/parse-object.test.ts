import { describe, it, expect } from "vitest";
import { parseObjectYaml, utf8ByteLength } from "../src/parse/parse-object.js";
import { serializeObjectConfig } from "../src/parse/serialize-object.js";
import { objectJsonSchema } from "../src/schema/json-schema.js";
import { huTao } from "./fixtures.js";
describe("parseObjectYaml", () => {
  it("reports the line of a malformed field", () => {
    const r = parseObjectYaml("name: T\nmodel: m.glb\nbrain:\n  - provider: ollama\n    model: m\n    timeout_ms: 5\n");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const e = r.errors.find((x) => x.path === "brain.0.timeout_ms");
      expect(e?.line).toBe(6);
      expect(e?.column).toBeGreaterThan(0);
    }
  });
  it("rejects anchors and aliases with E_UNSUPPORTED", () => {
    const r = parseObjectYaml("name: &a T\nmodel: m.glb\npersona: *a\n");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.every((e) => e.code === "E_UNSUPPORTED")).toBe(true);
  });
  it("rejects custom tags and names them", () => {
    const r = parseObjectYaml("name: !foo T\nmodel: m.glb\n");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.message).toContain("!foo");
  });
  it("rejects text over 256 KB with E_SIZE", () => {
    const r = parseObjectYaml("name: T\npersona: " + "x".repeat(256 * 1024));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.code).toBe("E_SIZE");
  });
  it("returns errors for invalid YAML and non-mapping documents", () => {
    expect(parseObjectYaml("name: [unclosed\n").ok).toBe(false);
    expect(parseObjectYaml("- a\n- b\n").ok).toBe(false);
    expect(parseObjectYaml("").ok).toBe(false);
  });
  it("serializes without anchors and round-trips", () => {
    const h = huTao();
    const text = serializeObjectConfig(h);
    expect(text).not.toMatch(/[&*][a-z0-9]+\b/);
    const again = parseObjectYaml(text);
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.value).toEqual(h);
  });
  it("generates a JSON Schema with the main properties", () => {
    const s = JSON.stringify(objectJsonSchema());
    for (const k of ['"name"', '"persona"', '"brain"', '"api_key"', '"think"', '"ref_audio"']) expect(s).toContain(k);
  });
  it("utf8ByteLength matches TextEncoder", () => {
    for (const s of ["", "abc", "é", "€", "😀", "a😀é€"]) {
      expect(utf8ByteLength(s)).toBe(new TextEncoder().encode(s).length);
    }
  });
});
