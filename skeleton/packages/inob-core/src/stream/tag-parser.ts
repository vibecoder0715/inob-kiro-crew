// Streaming tag parser (Requirement 32). Same output for any chunk boundaries.
export type StreamItem = { type: "tag"; key: string; value: string } | { type: "text"; text: string };

const KEY_RE = /^[a-z]{1,16}$/;
const VAL_RE = /^[A-Za-z0-9 _.\-]{1,48}$/;
export const MAX_TAG_CHARS = 64;

export class StreamTagParser {
  private buf = "";          // a partial candidate tag starting at '['
  private out: StreamItem[] = [];

  push(chunk: string): StreamItem[] {
    this.out = [];
    for (const ch of chunk) this.feed(ch);
    return this.out;
  }

  end(): StreamItem[] {
    this.out = [];
    if (this.buf) { this.emitText(this.buf); this.buf = ""; }  // 32.5
    return this.out;
  }

  private feed(ch: string): void {
    if (this.buf === "") {
      if (ch === "[") this.buf = "[";
      else this.emitText(ch);
      return;
    }
    if (ch === "[") {                 // a new candidate starts: flush the old one as text
      this.emitText(this.buf);
      this.buf = "[";
      return;
    }
    this.buf += ch;
    if (ch === "]") {
      const parsed = tryParseTag(this.buf);
      if (parsed) this.out.push(parsed);
      else this.emitText(this.buf);
      this.buf = "";
      return;
    }
    if (this.buf.length > MAX_TAG_CHARS) {   // 32.4: cannot become a tag
      this.emitText(this.buf);
      this.buf = "";
    }
  }

  private emitText(s: string): void {
    const last = this.out[this.out.length - 1];
    if (last && last.type === "text") last.text += s;
    else this.out.push({ type: "text", text: s });
  }
}

function tryParseTag(s: string): StreamItem | null {
  const inner = s.slice(1, -1);
  const idx = inner.indexOf(":");
  if (idx < 0) return null;
  const key = inner.slice(0, idx).trim();
  const value = inner.slice(idx + 1).trim();
  if (!KEY_RE.test(key) || !VAL_RE.test(value)) return null;
  return { type: "tag", key, value };
}

/** Coalesce adjacent text items (used to compare outputs across chunk splits). */
export function coalesce(items: StreamItem[]): StreamItem[] {
  const out: StreamItem[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (it.type === "text" && last?.type === "text") last.text += it.text;
    else out.push(it.type === "text" ? { type: "text", text: it.text } : { ...it });
  }
  return out;
}

/** Parse a whole string at once. */
export function parseTags(text: string): StreamItem[] {
  const p = new StreamTagParser();
  return coalesce([...p.push(text), ...p.end()]);
}
