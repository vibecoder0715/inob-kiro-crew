// Sprite renderer (Requirement 43): PixiJS, Aseprite / TexturePacker sheets, procedural actions on the container.
import { Assets, Container, Rectangle, Sprite, Texture } from "pixi.js";
import type { Manifest, ManifestAction } from "@inob/core";
import { clamp01, manifestModelPath, type LoadOptions, type PickResult, type PlayOptions, type RenderAdapter, type StageContext, type StageRect } from "./render-adapter.js";
import { ProceduralPlayer, isProcedural } from "./procedural-animator.js";
import { frameAt, frameSequence, readFrames, type SpriteFrame } from "./sprite-frames.js";

export class SpriteRenderer implements RenderAdapter {
  readonly container = new Container();
  private sprite: Sprite | null = null;
  private textures: Texture[] = [];
  private frames: SpriteFrame[] = [];
  private manifest: Manifest | null = null;
  private stage: StageContext | null = null;
  private action: ManifestAction | null = null;
  private seq: number[] = [];
  private elapsed = 0;
  private loop = true;
  private hold = false;
  private idleName = "idle";
  private mouthOpen = false;
  private mouthElapsed = 0;
  private expression: string | null = null;
  private procedural = new ProceduralPlayer(() => this.stage?.reducedMotion() ?? false);
  private slot: StageRect = { x: 0, y: 0, w: 200, h: 200 };
  private scaleBase = 1;

  async load(folderUrl: string, manifest: Manifest, opts: LoadOptions = {}): Promise<void> {
    this.stage = opts.stage ?? null;
    this.manifest = manifest;
    const resolve = opts.resolve ?? ((rel: string) => new URL(rel, folderUrl).href);
    const jsonRel = manifestModelPath(manifest);
    const json = (await (await fetch(resolve(jsonRel))).json()) as { meta?: { image?: string } };
    const dir = jsonRel.includes("/") ? jsonRel.slice(0, jsonRel.lastIndexOf("/") + 1) : "";
    const base = (await Assets.load({ src: resolve(dir + (json.meta?.image ?? "")), parser: "texture" })) as Texture;
    base.source.scaleMode = "nearest";   // crisp pixel art
    this.frames = readFrames(json);
    this.textures = this.frames.map((f) => new Texture({ source: base.source, frame: new Rectangle(f.x, f.y, f.w, f.h) }));
    this.sprite = new Sprite(this.textures[0] ?? Texture.EMPTY);
    this.sprite.anchor.set(0.5, 1);
    this.container.addChild(this.sprite);
    this.stage?.layer2d?.addChild(this.container);
    const names = new Set(manifest.actions.map((a) => a.name));
    this.idleName = ["idle", "Idle", "idle-bob"].find((n) => names.has(n)) ?? manifest.actions[0]?.name ?? "idle";
    this.play(this.idleName, { loop: true });
  }

  play(action: string, opts: PlayOptions = {}): void {
    if (!this.manifest) return;
    let a = this.manifest.actions.find((x) => x.name === action);
    if (!a) {
      console.warn(`[inob] play: "${action}" is not a manifest action; playing ${this.idleName}`);
      a = this.manifest.actions.find((x) => x.name === this.idleName);
      if (!a) return;
    }
    if (a.source === "procedural" || (isProcedural(a.name) && a.source !== "sprite-tag")) { this.procedural.play(a.name); return; }
    this.action = a;
    this.seq = frameSequence(a);
    this.elapsed = 0;
    this.loop = opts.loop ?? (a.name === this.restName() || !!a.loop);
    this.hold = !!opts.hold;
  }

  /**
   * Sprites have no face overlays: an expression is a looping sprite tag of the same name that
   * replaces the idle loop. A one-shot action that is playing is never cut off; the expression
   * starts when it ends. Weight <= 0.5 goes back to the normal idle.
   */
  setExpression(name: string, weight: number): void {
    if (!this.manifest) return;
    const has = this.manifest.actions.some((a) => a.name === name && a.source === "sprite-tag");
    const atRest = !this.action || this.action.name === this.restName();
    if (weight > 0.5 && has) this.expression = name;
    else if (weight <= 0.5 && this.expression === name) this.expression = null;
    else return;
    if (atRest) this.play(this.restName(), { loop: true });
  }
  /** The looping action shown between one-shots: the current expression, else idle. */
  private restName(): string { return this.expression ?? this.idleName; }
  /** 2D objects are drawn over 3D ones; the stage asks them first on click. */
  readonly layer = "2d" as const;
  /** Draw order inside the 2D layer (higher = in front). */
  zOrder(): number { return this.container.parent ? this.container.parent.children.indexOf(this.container) : -1; }

  setMouth(_shape: string, weight: number): void { this.mouthOpen = weight > 0.3; }

  highlight(part: string, _on: boolean): void { console.warn(`[inob] highlight: sprites have no parts ("${part}")`); }
  clearHighlights(): void {}
  getParts(): string[] { return []; }

  pick(x: number, y: number): PickResult {
    const b = this.getScreenBounds();
    const hit = !!b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    return { hit, part: null };
  }

  setOpacity(value: number): void { this.container.alpha = clamp01(value); }

  getScreenBounds(): StageRect | null {
    if (!this.sprite || !this.container.visible) return null;
    const r = this.sprite.getBounds();
    return r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, w: r.width, h: r.height } : null;
  }

  place(slot: StageRect): void {
    this.slot = slot;
    const f = this.frames[0];
    this.scaleBase = f && f.h > 0 ? Math.min((slot.h * 0.85) / f.h, (slot.w * 0.9) / Math.max(1, f.w)) : 1;
    this.container.position.set(slot.x + slot.w / 2, slot.y + slot.h * 0.95);
    this.container.scale.set(this.scaleBase);
  }

  update(dt: number): void {
    if (!this.sprite || !this.manifest) return;
    let index: number | undefined;
    // The action timer always advances, also while talking, so animations never freeze.
    if (this.action) {
      this.elapsed += dt * 1000;
      const r = frameAt(this.seq, this.frames, this.elapsed, this.loop);
      index = r.index;
      if (r.done && !this.hold) {
        this.play(this.restName(), { loop: true });
        index = this.seq[0] ?? index;          // show the resting loop's first frame right away
      }
    }
    // Mouth frames replace the body frame only while resting, never during a one-shot action.
    const resting = !this.action || this.action.name === this.restName();
    if (this.mouthOpen && resting) {
      this.mouthElapsed += dt * 1000;
      const mouth = this.manifest.actions.find((a) => a.name === (this.manifest!.mouth[0]?.action ?? "mouth_open"));
      if (mouth) index = frameAt(frameSequence(mouth), this.frames, this.mouthElapsed, true).index;
    } else this.mouthElapsed = 0;
    if (index !== undefined && this.textures[index]) this.sprite.texture = this.textures[index]!;
    const tr = this.procedural.update(dt);
    const h = (this.frames[0]?.h ?? 100) * this.scaleBase;
    this.container.position.set(this.slot.x + this.slot.w / 2 + (tr?.px ?? 0) * h, this.slot.y + this.slot.h * 0.95 - (tr?.py ?? 0) * h);
    this.container.rotation = tr?.rz ?? 0;
    const flip = tr ? Math.cos(tr.ry) : 1;
    this.container.scale.set(this.scaleBase * (tr?.sx ?? 1) * flip, this.scaleBase * (tr?.sy ?? 1));
  }

  dispose(): void {
    this.container.removeFromParent();
    this.container.destroy({ children: true });
    for (const t of this.textures) t.destroy(false);
    this.textures = [];
  }
}
