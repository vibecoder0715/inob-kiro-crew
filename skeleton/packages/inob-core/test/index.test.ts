import { describe, it, expect } from "vitest";
import * as core from "../src/index.js";
describe("core public barrel", () => {
  it("exports the public API", () => {
    const names = [
      "parseObjectYaml", "serializeObjectConfig", "ObjectSchema", "objectJsonSchema", "effectiveAi", "objectId",
      "sanitizePublicConfig", "isPersonaPath", "parseManifest", "buildMenu", "buildPrompt", "ThinkFilter", "stripThink",
      "StreamTagParser", "validateStream", "defaultAction", "resolveAction", "finalizeReply", "ReplyStream", "sanitize",
      "toSpeech", "SentenceChunker", "LOCAL_PROVIDERS", "VOICE_PROVIDERS",
    ];
    for (const n of names) expect((core as Record<string, unknown>)[n], n).toBeDefined();
  });
  it("no longer exports the YAML rules engine", () => {
    for (const n of ["step", "parseGuard", "KeywordDecider", "resolveFallback", "makeRng", "initState"]) {
      expect((core as Record<string, unknown>)[n], n).toBeUndefined();
    }
  });
});
