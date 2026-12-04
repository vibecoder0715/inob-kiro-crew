import { parseObjectYaml } from "../src/parse/parse-object.js";
import type { ObjectConfig } from "../src/schema/object-schema.js";
import type { Manifest } from "../src/manifest/manifest-types.js";
export const HU_TAO_YAML = `name: Hu Tao
id: hu-tao
model: model.vrm
tags: [assistant, character]
idle_action: Idle
procedural: true
alias:
  Wave: ArmWave_01
persona: |
  The playful 77th Director of the Wangsheng Funeral Parlor. Short, witty sentences.
brain:
  - provider: ollama
    model: qwen3:8b
    base_url: http://127.0.0.1:11434/v1
    think: false
    timeout_ms: 15000
  - provider: gemini
    model: gemini-2.5-flash-lite
    api_key: "AIza-test-secret-value-123456"
    timeout_ms: 8000
ai:
  enabled: true
  max_tokens: 150
  history: 8
voice:
  provider: gpt-sovits
  base_url: http://127.0.0.1:9880
  ref_audio: voice/ref.wav
  ref_text: voice/ref.txt
  text_lang: en
  fallback: { preset: girl, pitch: 1.2, rate: 1.05, lang: en-US }
sounds:
  hit: sounds/hit.wav
  happy: sounds/laugh.mp3
`;
export function huTao(): ObjectConfig {
  return cfgOf(HU_TAO_YAML);
}
/** Parse YAML that must be valid; throws with the issues otherwise. */
export function cfgOf(yaml: string): ObjectConfig {
  const r = parseObjectYaml(yaml);
  if (!r.ok) throw new Error(JSON.stringify(r.errors, null, 2));
  return r.value;
}
export const BASE = `name: T\nmodel: m.glb\n`;
export function manifestOf(actions: string[], extra: Partial<Manifest> = {}): Manifest {
  return {
    manifest_version: 1,
    scanner_version: "test",
    object_id: "t",
    model_type: "glb",
    source_hashes: {},
    actions: actions.map((name) => ({ name, source: "clip" as const, duration_ms: 1000 })),
    expressions: [],
    parts: [],
    bones: [],
    mouth: [],
    sounds: [],
    has_voice_ref: false,
    warnings: [],
    ...extra,
  };
}
export const HU_TAO_MANIFEST = manifestOf(["Idle", "ArmWave_01", "Jump", "hop", "spin"], {
  model_type: "vrm",
  expressions: ["happy", "angry", "aa", "ih", "ou", "blink", "lookUp"],
  parts: [{ name: "Head", kind: "node" }, { name: "Hat", kind: "mesh" }],
  mouth: [{ shape: "aa", meshes: [] }, { shape: "ih", meshes: [] }, { shape: "ou", meshes: [] }],
});
