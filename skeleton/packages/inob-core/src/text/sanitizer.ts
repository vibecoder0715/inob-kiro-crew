// Sanitizer (Requirement 34): display spans (simple formatting kept) and clean speech text.
export interface DisplaySpan { text: string; bold?: boolean; italic?: boolean; br?: boolean }
export interface Sanitized { display: DisplaySpan[]; speech: string }

const TAG_RE = /\[[a-z]{1,16}\s*:\s*[^\]\n]*\]/gi;
const URL_RE = /https?:\/\/\S+/gi;
const WWW_RE = /\bwww\.[a-z0-9-]+\.\S+/gi;
const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D\u20E3]/gu;
const MAX_PASSES = 16;
// Safety net for reasoning blocks that reached the sanitizer (complete ones, then a dangling opener).
const THINK_RE = /<think>[\s\S]*?<\/think>/gi;
const THINK_OPEN_RE = /<think>[\s\S]*$/i;

export function sanitize(text: string): Sanitized {
  const input = String(text ?? "");
  return { display: toDisplaySpans(input), speech: toSpeech(input) };
}

/** Speech text: no markdown, emoji, URLs, tags, code; no * # [ ] ` characters (34.3). Idempotent (34.6). */
export function toSpeech(input: string): string {
  let s = input;
  for (let i = 0; i < MAX_PASSES; i++) {
    const next = speechPass(s);
    if (next === s) break;
    s = next;
  }
  return s;
}

function speechPass(input: string): string {
  let s = input;
  s = s.replace(/```[\s\S]*?```/g, " ");              // fenced code
  s = s.replace(/`[^`]*`/g, " ");                     // inline code
  s = s.replace(THINK_RE, " ").replace(THINK_OPEN_RE, " "); // reasoning blocks
  s = s.replace(TAG_RE, " ");                         // our tags
  s = s.replace(/!?\[([^\]]*)\]\(([^)]*)\)/g, "$1");  // links: keep the label
  s = s.replace(/<[^>]*>/g, " ");                     // html tags
  s = s.replace(URL_RE, " ");
  s = s.replace(WWW_RE, " ");
  s = s.replace(/^[ \t]*#{1,6}[ \t]*/gm, "");         // headings -> text
  s = s.replace(/^[ \t]*[-*+][ \t]+(.*)$/gm, (_m, item: string) => (/[.!?]\s*$/.test(item) ? item : item + ".")); // bullets -> sentences
  s = s.replace(EMOJI_RE, " ");                       // emoji
  // Typography TTS engines misread or drop: curly quotes, dashes used as pauses, ellipsis glyph.
  s = s.replace(/[\u2018\u2019\u201A\u201B\u2032]/g, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"');
  s = s.replace(/\s*[\u2014\u2013\u2015]\s*/g, ", ").replace(/\u2026/g, "...");
  s = s.replace(/^[\s,]+/, "").replace(/,(\s*,)+/g, ",").replace(/,\s*([.!?])/g, "$1");
  s = s.replace(/[*#[\]`]/g, "");                     // stray markup chars
  s = s.replace(/\s+/g, " ").trim();                  // collapse whitespace (34.5)
  return s;
}

/** Display spans: bold, italic, and line breaks kept; tags, code fences, headings, and HTML removed. */
export function toDisplaySpans(input: string): DisplaySpan[] {
  const cleaned = input
    .replace(THINK_RE, "").replace(THINK_OPEN_RE, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/`([^`]*)`/g, "$1")
    .replace(TAG_RE, "")
    .replace(/!?\[([^\]]*)\]\(([^)]*)\)/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/^[ \t]*#{1,6}[ \t]*/gm, "");
  const spans: DisplaySpan[] = [];
  const lines = cleaned.split(/\r?\n/);
  lines.forEach((line, i) => {
    const re = /\*\*([^*]+)\*\*|\*([^*]+)\*/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) {
      if (m.index > last) spans.push({ text: line.slice(last, m.index) });
      if (m[1] != null) spans.push({ text: m[1], bold: true });
      else if (m[2] != null) spans.push({ text: m[2], italic: true });
      last = re.lastIndex;
    }
    if (last < line.length) spans.push({ text: line.slice(last) });
    if (i < lines.length - 1) spans.push({ text: "", br: true });
  });
  return spans.filter((s) => s.text !== "" || s.br);
}

/** Plain text of display spans (what a text node would show). */
export function displayText(spans: DisplaySpan[]): string {
  return spans.map((s) => (s.br ? "\n" : s.text)).join("");
}
