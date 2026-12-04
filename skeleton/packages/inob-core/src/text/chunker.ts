// Sentence chunker (Requirement 38.1–38.3): start TTS on the first full sentence while the LLM still writes.
const ABBR = new Set(["dr", "mr", "mrs", "ms", "e.g", "i.e", "vs", "st", "prof", "eg", "ie", "etc"]);
export const MIN_CHUNK_CHARS = 12;
export const MAX_CHUNK_CHARS = 200;

export class SentenceChunker {
  private buf = "";

  push(text: string): string[] {
    this.buf += text;
    return this.drain(false);
  }

  end(): string[] {
    const out = this.drain(true);
    const rest = this.buf.trim();
    this.buf = "";
    if (rest) out.push(rest);
    return out;
  }

  private drain(final: boolean): string[] {
    const out: string[] = [];
    for (;;) {
      const cut = findCut(this.buf, final);
      if (cut < 0) break;
      const chunk = this.buf.slice(0, cut).trim();
      this.buf = this.buf.slice(cut);
      if (chunk) out.push(chunk);
    }
    return out;
  }
}

function findCut(s: string, final: boolean): number {
  const limit = Math.min(s.length, MAX_CHUNK_CHARS);
  for (let i = 0; i < limit; i++) {
    const c = s[i]!;
    if (c === "\n") {
      if (s.slice(0, i).trim().length === 0) continue;
      return i + 1;
    }
    if (c !== "." && c !== "!" && c !== "?" && c !== "…") continue;
    if (s.slice(0, i + 1).trim().length < MIN_CHUNK_CHARS) continue;   // need >= 12 chars
    const next = s[i + 1];
    if (next === undefined && !final) return -1;                          // wait: "3." may become "3.5"
    if (next !== undefined && /[.!?…]/.test(next)) continue;             // "?!" or "...": cut after the last one
    if (c === "." && /\d$/.test(s.slice(0, i)) && /\d/.test(next ?? "")) continue; // numbers like 3.5
    if (c === ".") {
      const word = (s.slice(0, i).match(/([A-Za-z.]+)$/)?.[1] ?? "").toLowerCase().replace(/\.$/, "");
      if (ABBR.has(word)) continue;                                       // abbreviations
    }
    if (next !== undefined && !/\s/.test(next)) continue;                 // "a.b" is not a sentence end
    return i + 1;
  }
  if (s.length >= MAX_CHUNK_CHARS) {                                      // force a cut (38.2)
    const slice = s.slice(0, MAX_CHUNK_CHARS);
    const sp = Math.max(slice.lastIndexOf(" "), slice.lastIndexOf(","));
    return sp > 0 ? sp + 1 : MAX_CHUNK_CHARS;
  }
  return -1;
}
