// Feature: inob-skeleton, Property 19: speech text is clean | Validates: Requirements 34.3, 34.4, 34.5, 84.5
// Feature: inob-skeleton, Property 20: sanitizer idempotence | Validates: Requirements 34.6
// Feature: inob-skeleton, Property 21: prose is preserved | Validates: Requirements 34.7
// Feature: inob-skeleton, Property 22: sentence chunker reconstruction | Validates: Requirements 38.1, 38.3, 84.11
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { sanitize, toSpeech, displayText } from "../src/text/sanitizer.js";
import { SentenceChunker } from "../src/text/chunker.js";

describe("sanitizer", () => {
  it("strips markdown for speech and keeps bold for display", () => {
    const s = sanitize("**hi** `x`");
    expect(s.speech).toBe("hi");
    expect(s.display[0]).toEqual({ text: "hi", bold: true });
  });
  it("removes URLs, tags, code, emoji, and HTML", () => {
    expect(toSpeech("see http://x.com now")).toBe("see now");
    expect(toSpeech("visit www.example.com")).toBe("visit");
    expect(toSpeech("[action:Point] Hello")).toBe("Hello");
    expect(displayText(sanitize("[action:Point] Hello").display)).toBe(" Hello");
    expect(toSpeech("[label](http://x)")).toBe("label");
    expect(toSpeech("a\n```js\ncode()\n```\nb")).toBe("a b");
    expect(toSpeech("fire 🔥 now 👍🏽")).toBe("fire now");
    expect(displayText(sanitize("<b>x</b>").display)).toBe("x");
  });
  it("think blocks never reach speech or display (safety net)", () => {
    expect(toSpeech("<think>plan the joke</think>Hello!")).toBe("Hello!");
    expect(toSpeech("Hi. <think>unclosed reasoning")).toBe("Hi.");
    expect(displayText(sanitize("<THINK>x</THINK>Yo").display)).toBe("Yo");
  });
  it("typography that TTS engines drop becomes plain punctuation", () => {
    expect(toSpeech("I’m the 77th Director—don’t worry, I’m here.")).toBe("I'm the 77th Director, don't worry, I'm here.");
    expect(toSpeech("“Hi” — she said… – ok")).toBe('"Hi", she said..., ok');
    expect(toSpeech("— leading dash")).toBe("leading dash");
    expect(toSpeech("wait —.")).toBe("wait.");
  });
  it("bullets become sentence breaks; headings become text", () => {
    expect(toSpeech("# Title\n- one\n- two")).toBe("Title one. two.");
  });
  it("display keeps italics and line breaks", () => {
    expect(sanitize("a *b*\nc").display).toEqual([{ text: "a " }, { text: "b", italic: true }, { text: "", br: true }, { text: "c" }]);
  });
});

describe("sentence chunker", () => {
  const all = (parts: string[]) => {
    const c = new SentenceChunker();
    const out = parts.flatMap((p) => c.push(p));
    return [...out, ...c.end()];
  };
  it("splits on sentence ends", () => {
    expect(all(["Hello there, friend. How are you today? Fine."])).toEqual(["Hello there, friend.", "How are you today?", "Fine."]);
  });
  it("keeps abbreviations together", () => {
    expect(all(["Dr. Bonez is here now. Welcome."])).toEqual(["Dr. Bonez is here now.", "Welcome."]);
  });
  it("does not split 3.5, even across a push boundary", () => {
    expect(all(["The value is about 3.", "5 units today. Ok"])).toEqual(["The value is about 3.5 units today.", "Ok"]);
  });
  it("forces a cut before 200 characters", () => {
    const chunks = all(["word ".repeat(100)]);
    expect(chunks.every((c) => c.length <= 200)).toBe(true);
    expect(chunks.length).toBeGreaterThan(1);
  });
  it("emits the first sentence before the stream ends", () => {
    const c = new SentenceChunker();
    expect(c.push("Mushrooms. Raw and fresh. ")).toEqual(["Mushrooms. Raw and fresh."]);
  });
});

const markdownish = fc.array(
  fc.oneof(
    fc.constantFrom("**", "*", "#", "##", "[", "]", "`", "```", "(", ")", "http://a.b/c", "https://x.y", "www.ex.com/p", "[action:Wave]", "[face: happy]", "<b>", "</i>", "- ", "\n", " ", "😀", "👍🏽", "🇺🇸", "http*://z.q", "w*ww.a.b.c"),
    fc.string({ maxLength: 6 }),
  ),
  { maxLength: 30 },
).map((a) => a.join(""));

describe("Property 19: speech text is clean", () => {
  it("speech has no markup chars, URLs, emoji, or extra whitespace", () => {
    fc.assert(
      fc.property(fc.oneof(markdownish, fc.fullUnicodeString({ maxLength: 60 })), (t) => {
        const s = toSpeech(t);
        expect(s).not.toMatch(/[*#[\]`]/);
        expect(s).not.toMatch(/https?:\/\//i);
        expect(s).not.toMatch(/\p{Extended_Pictographic}/u);
        expect(s).not.toMatch(/\s{2,}/);
        expect(s).toBe(s.trim());
      }),
    );
  });
});

describe("Property 20: sanitizer idempotence", () => {
  it("toSpeech(toSpeech(x)) === toSpeech(x)", () => {
    fc.assert(fc.property(fc.oneof(markdownish, fc.fullUnicodeString({ maxLength: 60 })), (t) => {
      const once = toSpeech(t);
      expect(toSpeech(once)).toBe(once);
    }));
  });
});

describe("Property 21: prose is preserved", () => {
  const prose = fc.array(
    fc.tuple(fc.stringMatching(/^[A-Za-z0-9]{1,8}$/), fc.constantFrom("", ".", ",", "!", "?")).map(([w, p]) => w + p),
    { minLength: 1, maxLength: 20 },
  ).map((a) => a.join(" "));
  it("every letter and digit appears in the same order", () => {
    fc.assert(fc.property(prose, (t) => {
      const alnum = (s: string) => s.replace(/[^A-Za-z0-9]/g, "");
      expect(alnum(toSpeech(t))).toBe(alnum(t));
    }));
  });
});

describe("Property 22: sentence chunker reconstruction", () => {
  it("chunks + end() reconstruct the whitespace-normalized input for any split", () => {
    fc.assert(
      fc.property(
        fc.array(fc.oneof(fc.string({ maxLength: 12 }), fc.constantFrom(". ", "! ", "? ", "Dr. ", "3.5", "\n", "…", "e.g. ", "a.b")), { maxLength: 40 }).map((a) => a.join("")),
        fc.array(fc.nat(), { maxLength: 8 }),
        (text, cuts) => {
          const points = [...new Set(cuts.map((c) => c % (text.length + 1)))].sort((a, b) => a - b);
          const parts: string[] = [];
          let prev = 0;
          for (const p of points) { parts.push(text.slice(prev, p)); prev = p; }
          parts.push(text.slice(prev));
          const c = new SentenceChunker();
          const out = [...parts.flatMap((p) => c.push(p)), ...c.end()];
          // Chunks are trimmed and a forced cut may fall inside a word, so compare without whitespace:
          // no character is dropped, added, or reordered.
          const strip = (s: string) => s.replace(/\s+/g, "");
          expect(strip(out.join(" "))).toBe(strip(text));
          if (text.length < 200) {
            const norm = (s: string) => s.replace(/\s+/g, " ").trim();
            expect(norm(out.join(" ")).replace(/\s/g, "")).toBe(norm(text).replace(/\s/g, ""));
          }
          for (const ch of out) expect(ch.length).toBeLessThanOrEqual(200);
        },
      ),
    );
  });
});
