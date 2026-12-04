// Incremental reply pipeline: chunks in, validated tags + speakable sentences out.
// <think> filter -> tag parser -> response validator -> sentence chunker -> sanitizer. Pure.
import { ThinkFilter } from "./think-filter.js";
import { StreamTagParser, type StreamItem } from "./tag-parser.js";
import { validateStream, type ValidatedItem } from "./validator.js";
import { SentenceChunker } from "../text/chunker.js";
import { sanitize, type DisplaySpan } from "../text/sanitizer.js";
import type { ObjectConfig } from "../schema/object-schema.js";
import type { Manifest } from "../manifest/manifest-types.js";
import type { Menu } from "../prompt/builder.js";
export interface ReplySentence { raw: string; speech: string; display: DisplaySpan[] }
export interface ReplyStep {
  tags: ValidatedItem[];
  sentences: ReplySentence[];
  /** Visible text released by this step (tags removed, not sanitized). */
  text: string;
  warnings: string[];
}
export class ReplyStream {
  private think = new ThinkFilter();
  private parser = new StreamTagParser();
  private chunker = new SentenceChunker();
  private fullText = "";
  private tagList: ValidatedItem[] = [];
  constructor(private cfg: Pick<ObjectConfig, "alias" | "idle_action">, private manifest: Manifest, private menu: Menu) {}
  push(chunk: string): ReplyStep {
    return this.process(this.parser.push(this.think.push(chunk)), false);
  }
  end(): ReplyStep {
    const tail = this.think.end();
    return this.process([...this.parser.push(tail), ...this.parser.end()], true);
  }
  /** All visible text so far (think blocks and tags removed, not sanitized). */
  get text(): string { return this.fullText; }
  /** All validated tags so far. */
  get tags(): ValidatedItem[] { return this.tagList.slice(); }
  /** The model is inside a <think> block right now. */
  get isThinking(): boolean { return this.think.isThinking; }
  /** Some speakable text has been seen. */
  get hasVisibleText(): boolean { return this.fullText.trim().length > 0; }
  private process(items: StreamItem[], final: boolean): ReplyStep {
    const { items: valid, warnings } = validateStream(items, this.cfg, this.manifest, this.menu);
    const tags: ValidatedItem[] = [];
    const raws: string[] = [];
    let text = "";
    for (const it of valid) {
      if (it.type === "text") {
        this.fullText += it.value;
        text += it.value;
        raws.push(...this.chunker.push(it.value));
      } else {
        tags.push(it);
        this.tagList.push(it);
      }
    }
    if (final) raws.push(...this.chunker.end());
    const sentences = raws
      .map((raw) => { const s = sanitize(raw); return { raw, speech: s.speech, display: s.display }; })
      .filter((s) => s.speech.length > 0 || s.display.length > 0);
    return { tags, sentences, text, warnings };
  }
}
