// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { ClipCache } from "@inob/tools/tts";
import { appendDisplaySpans, createChatBox } from "@inob/tools/ui";
import { MotionPromptBuffer, FakeClock } from "@inob/runtime";

describe("ClipCache", () => {
  it("evicts oldest entries on overflow and hands out defensive copies", () => {
    const cache = new ClipCache(2);
    cache.set("a", new Uint8Array([1]).buffer);
    cache.set("b", new Uint8Array([2]).buffer);
    cache.get("a");
    cache.set("c", new Uint8Array([3]).buffer);
    expect(cache.get("b")).toBeUndefined();
    const a1 = cache.get("a")!;
    const a2 = cache.get("a")!;
    expect(new Uint8Array(a1)[0]).toBe(1);
    expect(a1).not.toBe(a2);
  });
});

describe("createChatBox & appendDisplaySpans", () => {
  it("submits trimmed text, clears input, and toggles mic state safely", () => {
    const sent: string[] = [];
    const micStates: boolean[] = [];
    const box = createChatBox(document, {
      placeholder: "Ask...",
      showMic: true,
      onSend: (t) => sent.push(t),
      onMicToggle: (on) => micStates.push(on),
    });
    box.input.value = "  hello world  ";
    box.element.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(sent).toEqual(["hello world"]);
    expect(box.input.value).toBe("");
    box.micButton!.click();
    box.setMicActive(true);
    box.micButton!.click();
    expect(micStates).toEqual([true, false]);
    box.dispose();
  });

  it("renders display spans using text nodes without HTML injection", () => {
    const p = document.createElement("p");
    appendDisplaySpans(p, [
      { text: "<script>alert(1)</script> ", bold: false, italic: false },
      { text: "bold", bold: true, italic: false },
      { text: "", bold: false, italic: false, br: true },
      { text: "em", bold: false, italic: true },
    ]);
    expect(p.querySelector("script")).toBeNull();
    expect(p.querySelector("strong")?.textContent).toBe("bold");
    expect(p.querySelector("em")?.textContent).toBe("em");
    expect(p.querySelector("br")).not.toBeNull();
  });
});

describe("MotionPromptBuffer", () => {
  it("coalesces repeated motions and respects cooldowns", () => {
    const clock = new FakeClock();
    const buf = new MotionPromptBuffer({ clock, cooldownMs: 1000 });
    expect(buf.record({ gesture: "wave", ts: 0, x: 0.5, y: 0.5, input: "camera", targetName: "Dr. Bonez" })).toBe(true);
    expect(buf.record({ gesture: "wave", ts: 0, x: 0.5, y: 0.5, input: "camera", targetName: "Dr. Bonez" })).toBe(false);
    clock.advance(1200);
    expect(buf.record({ gesture: "wave", ts: 0, x: 0.5, y: 0.5, input: "camera", targetName: "Dr. Bonez" })).toBe(true);
    const taken = buf.take();
    expect(taken?.summary).toContain("waved hand at Dr. Bonez (x2)");
    expect(buf.peek()).toBeNull();
  });
});
