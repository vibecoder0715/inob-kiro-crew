// Properties: stream parser confluence and robustness, <think> filter confluence, validator action
// invariant, reply pipeline robustness.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { StreamTagParser, coalesce, parseTags, type StreamItem } from "../src/stream/tag-parser.js";
import { validateStream, defaultAction, finalizeReply } from "../src/stream/validator.js";
import { ReplyStream } from "../src/stream/reply-stream.js";
import { ThinkFilter, stripThink } from "../src/stream/think-filter.js";
import { buildMenu } from "../src/prompt/builder.js";
import { ObjectSchema, type ObjectConfig } from "../src/schema/object-schema.js";
import { BASE, cfgOf, manifestOf } from "./fixtures.js";
const feed = (parts: string[]): StreamItem[] => {
  const p = new StreamTagParser();
  return coalesce([...parts.flatMap((c) => p.push(c)), ...p.end()]);
};
const splits = (t: string, cuts: number[]) => {
  const pts = [...new Set(cuts.map((c) => c % (t.length + 1)))].sort((a, b) => a - b);
  const parts: string[] = []; let prev = 0;
  for (const p of pts) { parts.push(t.slice(prev, p)); prev = p; }
  parts.push(t.slice(prev));
  return parts;
};
describe("stream tag parser", () => {
  it("parses tags and text", () => {
    expect(parseTags("[action:Point]")).toEqual([{ type: "tag", key: "action", value: "Point" }]);
    expect(feed(["[oops"])).toEqual([{ type: "text", text: "[oops" }]);
    expect(parseTags("hi [face:happy] yo")).toEqual([
      { type: "text", text: "hi " }, { type: "tag", key: "face", value: "happy" }, { type: "text", text: " yo" },
    ]);
  });
  it("tags split across chunks", () => {
    expect(feed(["[action:Taunt][face:hap", "py] Mushrooms. Raw. ", "Now go away."])).toEqual([
      { type: "tag", key: "action", value: "Taunt" },
      { type: "tag", key: "face", value: "happy" },
      { type: "text", text: " Mushrooms. Raw. Now go away." },
    ]);
  });
  it("spaces around ':' , overflow, and restarts", () => {
    expect(parseTags("[face : happy]")).toEqual([{ type: "tag", key: "face", value: "happy" }]);
    const long = "[" + "a".repeat(70) + "]";
    expect(parseTags(long)).toEqual([{ type: "text", text: long }]);
    expect(parseTags("[ab [action:Point]")).toEqual([{ type: "text", text: "[ab " }, { type: "tag", key: "action", value: "Point" }]);
  });
});
describe("<think> filter", () => {
  it("drops reasoning split at any boundary", () => {
    const f = new ThinkFilter();
    const out = ["<thi", "nk>I should be ", "witty.</th", "ink>\nHello there!"].map((c) => f.push(c)).join("") + f.end();
    expect(out).toBe("\nHello there!");
    expect(f.sawReasoning).toBe(true);
    expect(f.hasVisibleText).toBe(true);
  });
  it("reports thinking state while inside a block", () => {
    const f = new ThinkFilter();
    expect(f.push("<think>hmm")).toBe("");
    expect(f.isThinking).toBe(true);
    expect(f.hasVisibleText).toBe(false);
    expect(f.push("</think>Hi")).toBe("Hi");
    expect(f.isThinking).toBe(false);
  });
  it("case-insensitive, several blocks, unclosed block dropped, near-miss kept", () => {
    expect(stripThink("a<THINK>x</Think>b<think>y</think>c")).toBe("abc");
    expect(stripThink("Hello<think>never closed")).toBe("Hello");
    expect(stripThink("a <thinking> b")).toBe("a <thinking> b");
    expect(stripThink("ends with <thi")).toBe("ends with <thi");
  });
  const thinky = fc.array(fc.oneof(
    fc.constantFrom("<think>", "</think>", "<thi", "nk>", "</th", "ink>", "<", ">", "/", "think", " ", "Hi.", "[action:Wave]"),
    fc.string({ maxLength: 6 }),
  ), { maxLength: 30 }).map((a) => a.join(""));
  it("Property: same output for any chunk split", () => {
    fc.assert(fc.property(thinky, fc.array(fc.nat(), { maxLength: 10 }), (t, cuts) => {
      const f = new ThinkFilter();
      const out = splits(t, cuts).map((c) => f.push(c)).join("") + f.end();
      expect(out).toBe(stripThink(t));
    }));
  });
  it("Property: text without think markup passes through unchanged", () => {
    fc.assert(fc.property(fc.string({ maxLength: 60 }).filter((s) => !/<\/?t/i.test(s)), (t) => {
      expect(stripThink(t)).toBe(t);
    }));
  });
});
describe("response validator", () => {
  const cfg = cfgOf(BASE + "alias: { Hit: HitReact }\nai: { actions: [Hit, Wave], expressions: [happy] }\n");
  const manifest = manifestOf(["HitReact", "Wave", "Idle"], { expressions: ["happy"] });
  const menu = buildMenu(cfg, manifest, { events: ["answer_correct"] });
  const v = (s: string) => validateStream(parseTags(s), cfg, manifest, menu);
  it("invalid actions are dropped with a warning; alias resolves; names are case-insensitive", () => {
    expect(v("[action:Dance]").items).toEqual([]);
    expect(v("[action:Dance]").warnings).toHaveLength(1);
    expect(v("[action:Hit]").items[0]).toEqual({ type: "action", value: "HitReact" });
    expect(v("[action:wave]").items[0]).toEqual({ type: "action", value: "Wave" });
    expect(v("[face:HAPPY]").items[0]).toEqual({ type: "face", value: "happy" });
  });
  it("drops invalid faces, unknown events, and unknown tags; text passes through", () => {
    const r = v("[face:sad][event:nope][event:answer_correct][xyz:1] Hello");
    expect(r.items).toEqual([{ type: "event", value: "answer_correct" }, { type: "text", value: " Hello" }]);
    expect(r.warnings).toHaveLength(3);
  });
  it("defaultAction chain always returns a manifest action", () => {
    expect(defaultAction(cfgOf(BASE), manifestOf(["Jump"]))).toBe("Jump");
    expect(defaultAction(cfgOf(BASE), manifestOf(["Jump", "idle-bob"]))).toBe("idle-bob");
    expect(defaultAction(cfgOf(BASE + "idle_action: Rest\nalias: { Rest: Sit }\n"), manifestOf(["Sit", "Idle"]))).toBe("Sit");
  });
  it("finalizeReply strips think blocks before parsing", () => {
    const r = finalizeReply("<think>[action:Dance] secret plan</think>[action:Wave] Hi there.", cfg, manifest, menu);
    expect(r.action).toBe("Wave");
    expect(r.speech).toBe("Hi there.");
  });
});
describe("ReplyStream", () => {
  const cfg = cfgOf(BASE);
  const manifest = manifestOf(["Idle", "Taunt"], { expressions: ["happy"] });
  const menu = buildMenu(cfg, manifest);
  it("yields tags, then speakable sentences while streaming", () => {
    const rs = new ReplyStream(cfg, manifest, menu);
    const a = rs.push("[action:Taunt][face:hap");
    const b = rs.push("py] Mushrooms are tasty. Raw. ");
    const c = rs.push("Now go **away**.");
    const d = rs.end();
    expect(a.tags).toEqual([{ type: "action", value: "Taunt" }]);
    expect(b.tags).toEqual([{ type: "face", value: "happy" }]);
    expect(b.sentences.map((s) => s.speech)).toEqual(["Mushrooms are tasty."]);
    expect([...c.sentences, ...d.sentences].map((s) => s.speech)).toEqual(["Raw. Now go away."]);
  });
  it("an Ollama-style <think> stream: thinking first, then visible text; tags inside reasoning are ignored", () => {
    const rs = new ReplyStream(cfg, manifest, menu);
    const steps = ["<th", "ink>\nUser said hi. [action:Taunt] maybe", "?\n</thi", "nk>\n\n[face:happy] Hello, traveller! ", "Welcome."].map((c) => rs.push(c));
    expect(steps[1]!.tags).toEqual([]);
    expect(rs.isThinking).toBe(false);
    expect(steps[3]!.tags).toEqual([{ type: "face", value: "happy" }]);
    const all = [...steps.flatMap((s) => s.sentences), ...rs.end().sentences].map((s) => s.speech);
    expect(all).toEqual(["Hello, traveller!", "Welcome."]);
    expect(rs.text).not.toContain("User said hi");
    expect(rs.hasVisibleText).toBe(true);
  });
  it("a reply that only thinks has no visible text", () => {
    const rs = new ReplyStream(cfg, manifest, menu);
    rs.push("<think>long reasoning");
    expect(rs.isThinking).toBe(true);
    expect(rs.end().sentences).toEqual([]);
    expect(rs.hasVisibleText).toBe(false);
  });
});
const tokens = fc.constantFrom("[action:Taunt]", "[face:happy]", "[", "]", ":", "action", "face", " ", "hi", ".", "[event:x]", "[action:Nope]", "<think>", "</think>", "\u0000", "\ud800", "😀");
const arbText = fc.oneof(fc.array(tokens, { maxLength: 30 }).map((a) => a.join("")), fc.string({ maxLength: 80 }), fc.fullUnicodeString({ maxLength: 80 }));
describe("Property: stream parser confluence", () => {
  it("any split gives the same items as the whole string", () => {
    fc.assert(fc.property(arbText, fc.array(fc.nat(), { maxLength: 10 }), (t, cuts) => {
      expect(feed(splits(t, cuts))).toEqual(feed([t]));
    }));
  });
});
describe("Property: stream parser robustness", () => {
  it("push and end never throw and never add characters", () => {
    fc.assert(fc.property(arbText, fc.array(fc.nat(), { maxLength: 10 }), (t, cuts) => {
      const items = feed(splits(t, cuts));
      const text = items.filter((i) => i.type === "text").map((i) => (i as { text: string }).text).join("");
      expect(text.length).toBeLessThanOrEqual(t.length);
    }));
  });
});
const arbManifestActions = fc.uniqueArray(fc.stringMatching(/^[A-Za-z][A-Za-z_-]{0,8}$/), { minLength: 1, maxLength: 5 });
describe("Property: response validator action invariant", () => {
  it("every action item is a manifest action", () => {
    fc.assert(fc.property(arbManifestActions, fc.option(fc.array(fc.stringMatching(/^[A-Za-z][A-Za-z_-]{0,8}$/), { maxLength: 4 }), { nil: undefined }), fc.array(fc.stringMatching(/^[A-Za-z][A-Za-z_]{0,8}$/), { maxLength: 6 }), (actions, aiActions, said) => {
      const raw: Record<string, unknown> = { name: "T", model: "m.glb" };
      if (aiActions) raw["ai"] = { actions: aiActions };
      const cfg = ObjectSchema.parse(raw) as ObjectConfig;
      const m = manifestOf(actions);
      const items: StreamItem[] = said.map((value) => ({ type: "tag", key: "action", value }));
      const names = new Set(actions);
      for (const it of validateStream(items, cfg, m, buildMenu(cfg, m)).items) if (it.type === "action") expect(names.has(it.value)).toBe(true);
    }));
  });
});
describe("Property: reply pipeline robustness", () => {
  it("ReplyStream never throws for any split; speech has no tags or think markup", () => {
    fc.assert(fc.property(arbText, fc.array(fc.nat(), { maxLength: 8 }), arbManifestActions, (t, cuts, actions) => {
      const cfg = ObjectSchema.parse({ name: "T", model: "m.glb" }) as ObjectConfig;
      const m = manifestOf(actions);
      const rs = new ReplyStream(cfg, m, buildMenu(cfg, m));
      const sentences = [...splits(t, cuts).flatMap((c) => rs.push(c).sentences), ...rs.end().sentences];
      for (const s of sentences) { expect(s.speech).not.toMatch(/[[\]]/); expect(s.speech).not.toMatch(/<\/?think>/i); }
      const r = finalizeReply(t, cfg, m, buildMenu(cfg, m));
      if (r.action) expect(actions).toContain(r.action);
      expect(r.speech).not.toMatch(/[[\]]/);
    }));
  });
});
