// GLB renderer (Requirement 42): GLTFLoader + AnimationMixer, morph-target expressions, parts, pick.
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import type { Manifest } from "@inob/core";
import {
  clamp01, manifestModelPath,
  type DetachOptions, type LoadOptions, type PickResult, type PlayOptions, type RenderAdapter, type StageContext, type StageRect,
} from "./render-adapter.js";
import { ProceduralPlayer, isProcedural } from "./procedural-animator.js";
import { boundsOf, trayPosition } from "./geometry.js";

const FADE_S = 0.2;               // 200 ms cross-fade (40.4)
const DETACH_S = 0.4;             // 400 ms part tween (40.9)
const MODEL_HEIGHT = 1.6;         // normalized model height in world units
const HIGHLIGHT = new THREE.Color(0xff7518);

/** A GLTFLoader that also reads meshopt-compressed models (EXT_meshopt_compression). */
export function newGltfLoader(): GLTFLoader {
  return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
}

interface PartState {
  obj: THREE.Object3D;
  home: { parent: THREE.Object3D; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3 };
  detached: boolean;
  tween?: { from: THREE.Vector3; to: THREE.Vector3; t: number } | undefined;
  highlighted: boolean;
}

export class GlbRenderer implements RenderAdapter {
  /** Placement node (slot position/scale). */
  readonly root = new THREE.Group();
  /** Procedural transforms are applied here, so they never fight clip animation on the model. */
  protected pivot = new THREE.Group();
  protected model: THREE.Object3D | null = null;
  protected stage: StageContext | null = null;
  protected manifest: Manifest | null = null;
  protected mixer: THREE.AnimationMixer | null = null;
  protected clips = new Map<string, THREE.AnimationAction>();
  protected current: THREE.AnimationAction | null = null;
  protected idleName = "idle-bob";
  protected procedural = new ProceduralPlayer(() => this.stage?.reducedMotion() ?? false);
  protected idleProcedural = false;
  protected parts = new Map<string, PartState>();
  private matBackup = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private partOpacity = new Map<string, number>();
  private objectOpacity = 1;
  private mouthMeshes = new Map<string, THREE.Mesh[]>();
  private raycaster = new THREE.Raycaster();
  private baseScale = 1;
  /** Body bounds (pivot space) the detach tray is laid out from. */
  private trayBox: { min: THREE.Vector3; max: THREE.Vector3 } | null = null;

  async load(folderUrl: string, manifest: Manifest, opts: LoadOptions = {}): Promise<void> {
    this.stage = opts.stage ?? null;
    this.manifest = manifest;
    const resolve = opts.resolve ?? ((rel: string) => new URL(rel, folderUrl).href);
    const gltf = await this.loadGltf(resolve(manifestModelPath(manifest)), resolve, manifest);
    this.setup(gltf.scene, gltf.animations, manifest);
  }

  protected async loadGltf(url: string, _resolve: (rel: string) => string, _manifest: Manifest): Promise<GLTF> {
    return newGltfLoader().loadAsync(url);
  }

  protected setup(model: THREE.Object3D, animations: THREE.AnimationClip[], manifest: Manifest): void {
    this.model = model;
    // Normalize: base on y=0, centered, fixed height.
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    this.baseScale = size.y > 0 ? MODEL_HEIGHT / size.y : 1;
    const center = box.getCenter(new THREE.Vector3());
    model.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));
    this.pivot.add(model);
    this.root.add(this.pivot);
    this.root.scale.setScalar(this.baseScale);
    this.stage?.scene.add(this.root);

    const partNames = new Set(manifest.parts.map((p) => p.name));
    model.traverse((o) => {
      if (partNames.has(o.name) && !this.parts.has(o.name) && o.parent) {
        this.parts.set(o.name, {
          obj: o, detached: false, highlighted: false,
          home: { parent: o.parent, pos: o.position.clone(), quat: o.quaternion.clone(), scale: o.scale.clone() },
        });
      }
    });
    for (const m of manifest.mouth) {
      if (m.shape === "open") continue;
      const meshes: THREE.Mesh[] = [];
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh && (m.meshes.includes(o.name) || m.meshes.includes(o.parent?.name ?? ""))) meshes.push(mesh);
      });
      this.mouthMeshes.set(m.shape, meshes);
    }
    if (animations.length) {
      this.mixer = new THREE.AnimationMixer(model);
      for (const clip of animations) this.clips.set(clip.name, this.mixer.clipAction(clip));
      this.mixer.addEventListener("finished", (e: { action: THREE.AnimationAction }) => {
        if (e.action === this.current && e.action.clampWhenFinished === false) this.playIdle();
      });
    }
    this.idleName = this.pickIdle(manifest);
    this.playIdle();
  }

  protected pickIdle(manifest: Manifest): string {
    const names = new Set(manifest.actions.map((a) => a.name));
    for (const c of ["Idle", "idle", "idle-bob"]) if (names.has(c)) return c;
    return manifest.actions.find((a) => a.loop)?.name ?? manifest.actions[0]?.name ?? "idle-bob";
  }

  protected playIdle(): void { this.play(this.idleName, { loop: true }); }

  play(action: string, opts: PlayOptions = {}): void {
    if (!this.manifest) return;
    let name = action;
    if (!this.manifest.actions.some((a) => a.name === name)) {
      console.warn(`[inob] play: "${action}" is not a manifest action; playing ${this.idleName}`); // 40.3
      name = this.idleName;
    }
    if (isProcedural(name) && !this.clips.has(name)) {
      if (name === "idle-bob") { this.idleProcedural = true; this.procedural.play(name); return; }
      this.idleProcedural = false;
      this.procedural.play(name);
      return;
    }
    const next = this.clips.get(name);
    if (!next) return;
    const isIdle = name === this.idleName;
    const loop = opts.loop ?? isIdle;
    next.reset();
    next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    next.clampWhenFinished = !!opts.hold;
    next.enabled = true;
    if (this.current && this.current !== next) next.crossFadeFrom(this.current, FADE_S, false);
    next.play();
    this.current = next;
  }

  setExpression(name: string, weight: number): void {
    const w = clamp01(weight);
    this.model?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const i = mesh.morphTargetDictionary?.[name];
      if (i !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = w;
    });
  }

  setMouth(shape: string, weight: number): void {
    const w = clamp01(weight);
    for (const mesh of this.mouthMeshes.get(shape) ?? []) {
      const i = mesh.morphTargetDictionary?.[shape];
      if (i !== undefined && mesh.morphTargetInfluences) mesh.morphTargetInfluences[i] = w;
    }
  }

  getParts(): string[] { return [...this.parts.keys()]; }

  highlight(part: string, on: boolean): void {
    const p = this.part(part, "highlight"); if (!p) return;
    p.highlighted = on;
    p.obj.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) this.refreshMaterial(mesh); });
  }
  clearHighlights(): void { for (const [name, p] of this.parts) if (p.highlighted) this.highlight(name, false); }

  setOpacity(value: number): void { this.objectOpacity = clamp01(value); this.refreshAll(); }
  setPartOpacity(part: string, value: number): void {
    if (!this.part(part, "setPartOpacity")) return;
    this.partOpacity.set(part, clamp01(value));
    this.refreshAll();
  }

  pick(x: number, y: number): PickResult {
    if (!this.stage || !this.model) return { hit: false, part: null };
    const { w, h } = this.stage.size();
    if (!w || !h) return { hit: false, part: null };
    this.raycaster.setFromCamera(new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1), this.stage.camera);
    const hits = this.raycaster.intersectObject(this.root, true);
    if (!hits.length) return { hit: false, part: null };
    const distance = hits[0]!.distance;
    // The part of the nearest surface; a non-part surface in front means no part.
    const part = this.owningPart(hits[0]!.object);
    return { hit: true, part, distance };
  }

  getScreenBounds(): StageRect | null {
    if (!this.stage || !this.model || !this.root.visible) return null;
    return this.projectBox(this.root, 2);
  }

  getPartScreenBounds(part: string): StageRect | null {
    const p = this.parts.get(part);
    if (!p || !this.stage || !this.model || !this.root.visible) return null;
    return this.projectBox(p.obj, 1);
  }

  setRotationY(radians: number): void {
    if (Number.isFinite(radians)) this.root.rotation.y = radians;
  }

  /** Screen rectangle of an object's world bounding box (8 projected corners), clipped to the stage. */
  private projectBox(o: THREE.Object3D, margin: number): StageRect | null {
    if (!this.stage) return null;
    o.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(o);
    if (box.isEmpty()) return null;
    const cam = this.stage.camera;
    cam.updateMatrixWorld();
    const { w, h } = this.stage.size();
    const pts: { x: number; y: number }[] = [];
    for (const xs of [box.min.x, box.max.x]) for (const ys of [box.min.y, box.max.y]) for (const zs of [box.min.z, box.max.z]) {
      const v = new THREE.Vector3(xs, ys, zs).project(cam);
      if (v.z > 1) continue;
      pts.push({ x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h });
    }
    return boundsOf(pts, { w, h }, margin);
  }

  /** Place in a slot: bottom-center of the slot on the z=0 plane, scaled to the slot height. */
  place(slot: StageRect): void {
    if (!this.stage) return;
    const { w, h } = this.stage.size();
    if (!w || !h) return;
    const cam = this.stage.camera;
    const toWorld = (px: number, py: number) => {
      const ndc = new THREE.Vector2((px / w) * 2 - 1, -(py / h) * 2 + 1);
      this.raycaster.setFromCamera(ndc, cam);
      return this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
    };
    const bottom = toWorld(slot.x + slot.w / 2, slot.y + slot.h * 0.95);
    const top = toWorld(slot.x + slot.w / 2, slot.y + slot.h * 0.1);
    const side = toWorld(slot.x + slot.w * 0.05, slot.y + slot.h * 0.95);
    if (!bottom || !top || !side) return;
    const fitH = Math.abs(top.y - bottom.y) / MODEL_HEIGHT;
    const fitW = (Math.abs(bottom.x - side.x) * 2) / MODEL_HEIGHT;
    this.root.position.set(bottom.x, bottom.y, 0);
    this.root.scale.setScalar(this.baseScale * Math.min(fitH, fitW * 1.2));
  }

  // ---- parts ----
  detach(part: string, opts: DetachOptions = {}): void {
    const p = this.part(part, "detach"); if (!p || p.detached) return;
    // Measure the tray from the whole body once, before anything is popped out: parts already in
    // the tray would otherwise widen the box and push every later part further off to the side.
    if (!this.trayBox || this.detachedCount() === 0) {
      const box = new THREE.Box3().setFromObject(this.pivot);
      this.trayBox = { min: this.pivot.worldToLocal(box.min.clone()), max: this.pivot.worldToLocal(box.max.clone()) };
    }
    const t = trayPosition(this.trayBox, opts.slot ?? this.detachedCount());
    this.pivot.attach(p.obj);
    const to = new THREE.Vector3(t.x, t.y, t.z);
    if (opts.instant || this.stage?.reducedMotion()) { p.obj.position.copy(to); p.tween = undefined; }
    else p.tween = { from: p.obj.position.clone(), to, t: 0 };
    p.detached = true;
  }
  attach(part: string): void {
    const p = this.parts.get(part); if (!p || !p.detached) return;
    p.home.parent.add(p.obj);
    p.obj.position.copy(p.home.pos); p.obj.quaternion.copy(p.home.quat); p.obj.scale.copy(p.home.scale);
    p.tween = undefined; p.detached = false;
  }
  isDetached(part: string): boolean { return this.parts.get(part)?.detached ?? false; }

  update(dt: number): void {
    this.mixer?.update(dt);
    const tr = this.procedural.update(dt);
    if (tr) {
      this.pivot.position.set(tr.px, tr.py, tr.pz);
      this.pivot.rotation.set(tr.rx, tr.ry, tr.rz);
      this.pivot.scale.set(tr.sx, tr.sy, tr.sz);
    } else if (!this.procedural.current) {
      this.pivot.position.set(0, 0, 0); this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1);
      if (this.idleProcedural || (!this.clips.size && this.idleName === "idle-bob")) this.procedural.play("idle-bob");
    }
    for (const p of this.parts.values()) {
      if (!p.tween) continue;
      p.tween.t = Math.min(1, p.tween.t + dt / DETACH_S);
      const e = 1 - (1 - p.tween.t) ** 3;
      p.obj.position.lerpVectors(p.tween.from, p.tween.to, e);
      if (p.tween.t >= 1) p.tween = undefined;
    }
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m?.dispose();
    });
    this.parts.clear();
    this.clips.clear();
  }

  // ---- helpers ----
  private detachedCount(): number { let n = 0; for (const p of this.parts.values()) if (p.detached) n++; return n; }

  protected part(name: string, op: string): PartState | undefined {
    const p = this.parts.get(name);
    if (!p) console.warn(`[inob] ${op}: "${name}" is not a manifest part; model unchanged`); // 40.13
    return p;
  }

  private owningPart(o: THREE.Object3D): string | null {
    for (let c: THREE.Object3D | null = o; c; c = c.parent) if (this.parts.has(c.name)) return c.name;
    return null;
  }

  private refreshAll(): void {
    this.model?.traverse((o) => { const mesh = o as THREE.Mesh; if (mesh.isMesh) this.refreshMaterial(mesh); });
  }

  /** Clone materials on first change; restore the original object when nothing needs the clone (40.12). */
  private refreshMaterial(mesh: THREE.Mesh): void {
    const part = this.owningPart(mesh);
    const highlighted = part ? this.parts.get(part)!.highlighted : false;
    const opacity = this.objectOpacity * (part ? this.partOpacity.get(part) ?? 1 : 1);
    const original = this.matBackup.get(mesh);
    if (!highlighted && opacity >= 1) {
      if (original) {
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
        mesh.material = original;
        this.matBackup.delete(mesh);
      }
      return;
    }
    if (!original) {
      this.matBackup.set(mesh, mesh.material);
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
    }
    const src = this.matBackup.get(mesh)!;
    const srcList = Array.isArray(src) ? src : [src];
    (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m, i) => {
      const o = srcList[i] ?? srcList[0]!;
      m.transparent = opacity < 1 ? true : o.transparent;
      m.opacity = (o.opacity ?? 1) * opacity;
      m.depthWrite = opacity < 1 ? false : o.depthWrite;
      const std = m as THREE.MeshStandardMaterial;
      const ostd = o as THREE.MeshStandardMaterial;
      if (std.emissive && ostd.emissive) {
        std.emissive.copy(highlighted ? HIGHLIGHT : ostd.emissive);
        std.emissiveIntensity = highlighted ? 0.6 : ostd.emissiveIntensity;
      }
      m.needsUpdate = true;
    });
  }
}
