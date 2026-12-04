// Pure, chunk-boundary safe Server-Sent Events parser (Requirement 54.6). No DOM, no Node.
export interface SseEvent { event: string; data: string }

export class SseParser {
  private buf = "";
  private event = "";
  private data: string[] = [];

  /** Feed decoded text; returns every complete event (terminated by a blank line). */
  push(chunk: string): SseEvent[] {
    this.buf += chunk;
    const out: SseEvent[] = [];
    let idx: number;
    while ((idx = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, idx).replace(/\r$/, "");
      this.buf = this.buf.slice(idx + 1);
      this.line(line, out);
    }
    return out;
  }

  /** Flush a final event that was not followed by a blank line. */
  end(): SseEvent[] {
    const out: SseEvent[] = [];
    if (this.buf) { this.line(this.buf.replace(/\r$/, ""), out); this.buf = ""; }
    this.dispatch(out);
    return out;
  }

  private line(line: string, out: SseEvent[]): void {
    if (line === "") { this.dispatch(out); return; }
    if (line.startsWith(":")) return;                       // comment / keep-alive
    const colon = line.indexOf(":");
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") this.event = value;
    else if (field === "data") this.data.push(value);
  }

  private dispatch(out: SseEvent[]): void {
    if (this.data.length) out.push({ event: this.event || "message", data: this.data.join("\n") });
    this.event = "";
    this.data = [];
  }
}

/** Encode one SSE event (used by the proxy). */
export function sseEncode(event: string, data: unknown): string {
  const text = typeof data === "string" ? data : JSON.stringify(data);
  return `event: ${event}\n` + text.split("\n").map((l) => `data: ${l}`).join("\n") + "\n\n";
}

/** Read a fetch body stream as SSE events. Cancels the reader when the consumer stops early. */
export async function* readSse(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  const sse = new SseParser();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      for (const e of sse.push(dec.decode(value, { stream: true }))) yield e;
    }
    for (const e of sse.push(dec.decode())) yield e;
    for (const e of sse.end()) yield e;
  } finally {
    reader.cancel().catch(() => {});
  }
}
