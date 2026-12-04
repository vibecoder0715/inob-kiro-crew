// Properties: prompt contains no secrets, stays within size, is deterministic. Menu auto-includes the model.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { buildMenu, buildPrompt, SYSTEM_MAX_CHARS, type Menu } from "../src/prompt/builder.js";
import { BASE, cfgOf, huTao, HU_TAO_MANIFEST, manifestOf } from "./fixtures.js";
const MENU: Menu = { actions: ["Wave"], expressions: ["happy"], parts: [], events: [] };
describe("buildMenu", () => {
  it("omitted ai lists = everything the model has; alias names replace their clips; visemes hidden", () => {
    expect(buildMenu(huTao(), HU_TAO_MANIFEST)).toEqual({
      actions: ["Wave", "Idle", "Jump", "hop", "spin"],
      expressions: ["happy", "angry"],
      parts: ["Head", "Hat"],
      events: [],
    });
  });
  it("explicit ai lists are allow-lists intersected with the manifest", () => {
    const c = cfgOf(BASE + "alias: { Greet: Wave_01 }\nai: { actions: [Greet, Missing, idle-bob], expressions: [happy, sad], parts: [] }\n");
    const m = manifestOf(["Wave_01", "idle-bob"], { expressions: ["happy"], parts: [{ name: "Horn", kind: "mesh" }] });
    expect(buildMenu(c, m)).toEqual({ actions: ["Greet", "idle-bob"], expressions: ["happy"], parts: [], events: [] });
  });
  it("sprite lip-sync frames are hidden; events only come from the caller", () => {
    const m = manifestOf(["idle", "talk", "mouth_open"], { model_type: "sprite", mouth: [{ shape: "open", meshes: [], action: "mouth_open" }] });
    const menu = buildMenu(cfgOf(BASE), m, { events: ["quiz_correct", "Bad Event"] });
    expect(menu.actions).toEqual(["idle", "talk"]);
    expect(menu.events).toEqual(["quiz_correct"]);
  });
});
describe("buildPrompt", () => {
  it("user text only in the last user message; context and instruction in the system message", () => {
    const { messages } = buildPrompt({
      name: "Grub", persona: "A goblin.", menu: MENU, history: [],
      contextLines: ["[User motion: swiped fast left-to-right across Grub]", "Boo just got hit."], instruction: "Be brief.", userText: "hello",
    });
    expect(messages[0]!.role).toBe("system");
    expect(messages[0]!.content).toContain("You are Grub.");
    expect(messages[0]!.content).toContain("- Boo just got hit.");
    expect(messages[0]!.content).toContain("[User motion: swiped fast");
    expect(messages[0]!.content).toContain("Instruction: Be brief.");
    expect(messages[0]!.content).not.toContain("hello");
    expect(messages.at(-1)).toEqual({ role: "user", content: "hello" });
    expect(messages[0]!.content).toContain("[action:<name>] one of: Wave");
    expect(messages[0]!.content).not.toContain("[part:");
    expect(messages[0]!.content).not.toContain("[event:");
  });
  it("an empty menu has no tag instructions at all", () => {
    const { messages } = buildPrompt({ persona: "p", menu: { actions: [], expressions: [], parts: [], events: [] }, history: [], userText: "x" });
    expect(messages[0]!.content).not.toContain("[action:");
    expect(messages[0]!.content).toContain("Stay in character.");
  });
  it("events appear only when the caller supplies them", () => {
    const { messages } = buildPrompt({ persona: "p", menu: { ...MENU, events: ["answer_correct"] }, history: [], userText: "x" });
    expect(messages[0]!.content).toContain("[event:<name>] one of: answer_correct");
  });
  it("trims history before the persona and stays within the limit", () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ user: `u${i} ` + "x".repeat(400), assistant: "y".repeat(400) }));
    const r = buildPrompt({ persona: "P".repeat(1000), menu: MENU, history, userText: "hi" });
    expect(r.messages[0]!.content.length).toBeLessThanOrEqual(SYSTEM_MAX_CHARS);
    expect(r.messages[0]!.content).toContain("P".repeat(1000));
    expect(r.warnings[0]?.code).toBe("W_PROMPT_TRIM");
    const huge = buildPrompt({ persona: "Q".repeat(9000), menu: MENU, history: [], userText: "hi" });
    expect(huge.messages[0]!.content.length).toBeLessThanOrEqual(SYSTEM_MAX_CHARS);
  });
});
const arbInput = fc.record({
  persona: fc.string({ minLength: 1, maxLength: 8000 }),
  contextLines: fc.array(fc.string({ maxLength: 200 }), { maxLength: 6 }),
  history: fc.array(fc.record({ user: fc.string({ maxLength: 600 }), assistant: fc.string({ maxLength: 600 }) }), { maxLength: 12 }),
  instruction: fc.option(fc.string({ maxLength: 200 }), { nil: undefined }),
  userText: fc.string({ maxLength: 300 }),
});
describe("Property: prompt contains no secrets", () => {
  it("brain api_key and base_url never reach any message (the builder never receives them)", () => {
    fc.assert(fc.property(fc.stringMatching(/^sk-[A-Za-z0-9]{24}$/), arbInput, (key, input) => {
      fc.pre(!JSON.stringify(input).includes(key));
      const cfg = cfgOf(BASE + `brain: [{ provider: openai, model: m, api_key: ${key}, base_url: "http://10.1.2.3:9000/v1" }]\n`);
      const { messages } = buildPrompt({ ...input, menu: buildMenu(cfg, manifestOf(["Idle"])) });
      for (const m of messages) { expect(m.content).not.toContain(key); expect(m.content).not.toContain("10.1.2.3"); }
    }));
  });
});
describe("Property: prompt stays within size limit", () => {
  it("system message <= limit and user text is the last user message", () => {
    fc.assert(fc.property(arbInput, (input) => {
      const { messages } = buildPrompt({ ...input, menu: MENU });
      expect(messages[0]!.content.length).toBeLessThanOrEqual(SYSTEM_MAX_CHARS);
      expect(messages.filter((m) => m.role === "system")).toHaveLength(1);
      expect(messages.at(-1)).toEqual({ role: "user", content: input.userText });
    }));
  });
});
describe("Property: prompt builder is deterministic", () => {
  it("same input, same output", () => {
    fc.assert(fc.property(arbInput, (input) => {
      expect(buildPrompt({ ...input, menu: MENU })).toEqual(buildPrompt({ ...input, menu: MENU }));
    }));
  });
});
