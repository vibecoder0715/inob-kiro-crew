// Streaming <think>...</think> filter. Drops reasoning blocks that some local models (Qwen3,
// DeepSeek-R1, ...) write inline, even when a tag is split across chunks ("<thi" + "nk>").
// Same output for any chunk boundaries. Pure.
const OPEN = "<think>";
const CLOSE = "</think>";
const OPEN_RE = /<think>/i;
const CLOSE_RE = /<\/think>/i;
/** Length of the longest suffix of `s` that is a prefix of `tag` (case-insensitive). */
function partialSuffix(s: string, tag: string): number {
  for (let k = Math.min(tag.length - 1, s.length); k > 0; k--) {
    if (s.slice(s.length - k).toLowerCase() === tag.slice(0, k)) return k;
  }
  return 0;
}
export class ThinkFilter {
  private buf = "";
  private inThink = false;
  private sawThink = false;
  private visible = false;
  /** Feed one chunk; returns the visible text it releases. */
  push(chunk: string): string {
    this.buf += chunk;
    let out = "";
    for (;;) {
      if (!this.inThink) {
        const m = OPEN_RE.exec(this.buf);
        if (m) {
          out += this.buf.slice(0, m.index);
          this.buf = this.buf.slice(m.index + m[0].length);
          this.inThink = true;
          this.sawThink = true;
          continue;
        }
        const keep = partialSuffix(this.buf, OPEN);
        out += this.buf.slice(0, this.buf.length - keep);
        this.buf = this.buf.slice(this.buf.length - keep);
        break;
      }
      const m = CLOSE_RE.exec(this.buf);
      if (m) {
        this.buf = this.buf.slice(m.index + m[0].length);
        this.inThink = false;
        continue;
      }
      const keep = partialSuffix(this.buf, CLOSE);
      this.buf = this.buf.slice(this.buf.length - keep);   // reasoning text is dropped
      break;
    }
    if (out.trim()) this.visible = true;
    return out;
  }
  /** End of stream: a partial "<thi" is plain text; an unclosed think block is dropped. */
  end(): string {
    const out = this.inThink ? "" : this.buf;
    this.buf = "";
    this.inThink = false;
    if (out.trim()) this.visible = true;
    return out;
  }
  /** Inside a <think> block right now. */
  get isThinking(): boolean { return this.inThink; }
  /** The stream contained at least one <think> block. */
  get sawReasoning(): boolean { return this.sawThink; }
  /** Some non-whitespace visible text was released. */
  get hasVisibleText(): boolean { return this.visible; }
}
/** Remove every complete think block (and a dangling unclosed one) from a whole string. */
export function stripThink(text: string): string {
  const f = new ThinkFilter();
  return f.push(String(text ?? "")) + f.end();
}
