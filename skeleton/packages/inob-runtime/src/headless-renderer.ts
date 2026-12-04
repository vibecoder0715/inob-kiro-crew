// Renderer for runs without a stage (tests, Node, server-side bots). Records calls; never draws.
import type { Manifest } from "@inob/core";
import type { PickResult, PlayOptions, RenderAdapter, StageRect } from "@inob/adapters/render";

export interface RenderCall { op: string; args: unknown[] }

export class HeadlessRenderer implements RenderAdapter {
  readonly calls: RenderCall[] = [];
  private manifest: Manifest | null = null;
  private detached = new Set<string>();
  private rec(op: string, ...args: unknown[]) { this.calls.push({ op, args }); if (this.calls.length > 500) this.calls.shift(); }

  async load(_folderUrl: string, manifest: Manifest): Promise<void> { this.manifest = manifest; this.rec("load", manifest.object_id); }
  play(action: string, opts: PlayOptions = {}): void { this.rec("play", action, opts); }
  setExpression(name: string, weight: number): void { this.rec("setExpression", name, weight); }
  setMouth(shape: string, weight: number): void { this.rec("setMouth", shape, weight); }
  highlight(part: string, on: boolean): void { this.rec("highlight", part, on); }
  clearHighlights(): void { this.rec("clearHighlights"); }
  getParts(): string[] { return this.manifest?.parts.map((p) => p.name) ?? []; }
  pick(): PickResult { return { hit: false, part: null }; }
  setOpacity(v: number): void { this.rec("setOpacity", v); }
  getScreenBounds(): StageRect | null { return null; }
  place(slot: StageRect): void { this.rec("place", slot); }
  update(): void {}
  dispose(): void { this.rec("dispose"); }
  detach(part: string): void { this.detached.add(part); this.rec("detach", part); }
  attach(part: string): void { this.detached.delete(part); this.rec("attach", part); }
  isDetached(part: string): boolean { return this.detached.has(part); }
  /** Last value passed to an op, for assertions. */
  last(op: string): unknown[] | undefined { for (let i = this.calls.length - 1; i >= 0; i--) if (this.calls[i]!.op === op) return this.calls[i]!.args; return undefined; }
}
