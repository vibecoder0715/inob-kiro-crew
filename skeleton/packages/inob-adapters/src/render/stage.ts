// Minimal shared stage: one three.js renderer for 3D objects, one PixiJS layer for 2D objects,
// slot layout for several objects, click picking, resize, and a freeze switch for pause.
// Presentation helpers: background, lighting presets, camera moves, and object rotation.
import * as THREE from "three";
import { Application, Container } from "pixi.js";
import type { PickResult, RenderAdapter, StageContext, StageRect } from "./render-adapter.js";
import { layoutSlots, pickFront, toNormalized, toPixels, type PickCandidate } from "./geometry.js";

export interface StageOptions {
  background?: string | null;          // CSS color, or null for transparent
  enable2d?: boolean;                  // create the PixiJS layer (default true)
  cameraZ?: number;
}

export interface StageClick { objectId: string; x: number; y: number; pick: PickResult }

export type LightingPreset = "default" | "studio" | "forest" | "lava" | "tech";
export type Vec3 = [number, number, number];
export interface StageMoveOptions {
  /** Jump instead of easing (also forced when the user prefers reduced motion). */
  instant?: boolean;
}

interface LightRig {
  hemi: [sky: number, ground: number, intensity: number];
  sun: [color: number, intensity: number, pos: Vec3];
  rim: [color: number, intensity: number, pos: Vec3];
}
/** Hemisphere + key + rim light per preset. Pure data. */
export const LIGHTING_PRESETS: Readonly<Record<LightingPreset, LightRig>> = Object.freeze({
  default: { hemi: [0xffffff, 0x302040, 1.2], sun: [0xffffff, 1.6, [2, 4, 3]], rim: [0xffffff, 0, [-3, 2, -2]] },
  studio: { hemi: [0xe8f0ff, 0x1a1a24, 0.9], sun: [0xffffff, 2.1, [1.5, 4, 4]], rim: [0x9ec9ff, 1.4, [-3, 2.5, -2]] },
  forest: { hemi: [0xd8ffd0, 0x1d3b1a, 1.1], sun: [0xfff2c0, 1.5, [-2, 5, 3]], rim: [0x7dff9a, 0.9, [3, 2, -2]] },
  // warm but near-neutral key, so a model's own colors survive; the lava glow comes from behind
  lava: { hemi: [0xffe6d2, 0x4a1a0a, 1.0], sun: [0xffd8b8, 1.7, [1, 4, 3]], rim: [0xff5a1a, 1.8, [-2.5, 1, -2]] },
  tech: { hemi: [0xc0e8ff, 0x1a0b33, 0.9], sun: [0x8fe9ff, 1.4, [2, 4, 3]], rim: [0xc45cff, 1.8, [-3, 2, -2]] },
});

export interface Stage {
  context(): StageContext;
  attachObject(id: string, render: RenderAdapter): void;
  detachObject(id: string): void;
  /** Override automatic slots: rects in Stage_Pixels by object id. */
  setSlots(slots: Record<string, StageRect> | null): void;
  setFrozen(frozen: boolean): void;
  onClick(fn: (c: StageClick) => void): () => void;
  toPixels(nx: number, ny: number): { x: number; y: number };
  toNormalized(px: number, py: number): { x: number; y: number };
  /** Solid CSS color, or null for transparent (a CSS backdrop shows through; create the stage with background: null). */
  setBackground(color: string | null): void;
  setLighting(preset: LightingPreset): void;
  /** Move the camera to `pos`, looking at `target` (world units). Eases unless instant or reduced motion. */
  setCamera(pos: Vec3, target: Vec3, opts?: StageMoveOptions): void;
  /** Back to the starting camera. */
  resetCamera(opts?: StageMoveOptions): void;
  /** Turn an attached object around its vertical axis. Eases unless instant or reduced motion. */
  setObjectRotationY(id: string, radians: number, opts?: StageMoveOptions): void;
  /** The world point under a Stage_Pixels position, on the plane z = `z` (current camera). */
  toWorld(px: number, py: number, z?: number): Vec3 | null;
  readonly element: HTMLElement;
  dispose(): void;
}

/** Frame-rate independent easing factor for a per-second rate. Pure. */
export const easeFactor = (dt: number, rate = 6): number => 1 - Math.exp(-Math.max(0, dt) * rate);

export async function createStage(host: HTMLElement, opts: StageOptions = {}): Promise<Stage> {
  host.style.position ||= "relative";
  const size = () => ({ w: host.clientWidth || 1, h: host.clientHeight || 1 });

  const transparentCapable = opts.background === null;
  const gl = new THREE.WebGLRenderer({ antialias: true, alpha: transparentCapable });
  gl.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
  gl.outputColorSpace = THREE.SRGBColorSpace;
  if (transparentCapable) gl.setClearColor(0x000000, 0);
  Object.assign(gl.domElement.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
  host.appendChild(gl.domElement);

  const scene = new THREE.Scene();
  if (opts.background !== null) scene.background = new THREE.Color(opts.background ?? "#15121c");
  const hemi = new THREE.HemisphereLight(0xffffff, 0x302040, 1.2);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0xffffff, 0);
  rim.position.set(-3, 2, -2);
  scene.add(rim);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
  const home = { pos: new THREE.Vector3(0, 1.1, opts.cameraZ ?? 5), look: new THREE.Vector3(0, 0.9, 0) };
  camera.position.copy(home.pos);
  camera.lookAt(home.look);
  const look = home.look.clone();
  let camGoal: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;

  let app: Application | null = null;
  let layer2d: Container | null = null;
  if (opts.enable2d ?? true) {
    app = new Application();
    await app.init({ backgroundAlpha: 0, resizeTo: host, antialias: true, autoDensity: true, resolution: Math.min(2, globalThis.devicePixelRatio || 1) });
    Object.assign(app.canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    host.appendChild(app.canvas);
    layer2d = new Container();
    app.stage.addChild(layer2d);
    app.ticker.stop();
  }

  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)");
  const ctx: StageContext = { scene, camera, layer2d, size, reducedMotion: () => !!reduced?.matches };
  const objects = new Map<string, RenderAdapter>();
  const rotations = new Map<string, { now: number; goal: number }>();
  let manualSlots: Record<string, StageRect> | null = null;
  let frozen = false;
  const clickFns = new Set<(c: StageClick) => void>();

  const applyLook = () => { camera.lookAt(look); camera.updateMatrixWorld(); };
  // Slots are always computed from the starting camera, so a zoomed camera never rescales objects.
  const relayout = () => {
    const savedPos = camera.position.clone();
    const savedLook = look.clone();
    camera.position.copy(home.pos);
    camera.lookAt(home.look);
    camera.updateMatrixWorld();
    const ids = [...objects.keys()];
    const auto = layoutSlots(ids.length, size());
    ids.forEach((id, i) => objects.get(id)!.place(manualSlots?.[id] ?? auto[i]!));
    camera.position.copy(savedPos);
    look.copy(savedLook);
    applyLook();
  };
  const resize = () => {
    const { w, h } = size();
    gl.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    app?.renderer.resize(w, h);
    relayout();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);
  resize();

  const step = (dt: number) => {
    if (camGoal) {
      const k = easeFactor(dt);
      camera.position.lerp(camGoal.pos, k);
      look.lerp(camGoal.look, k);
      if (camera.position.distanceTo(camGoal.pos) < 1e-3 && look.distanceTo(camGoal.look) < 1e-3) {
        camera.position.copy(camGoal.pos);
        look.copy(camGoal.look);
        camGoal = null;
      }
      applyLook();
    }
    for (const [id, r] of rotations) {
      if (r.now === r.goal) continue;
      r.now += (r.goal - r.now) * easeFactor(dt);
      if (Math.abs(r.goal - r.now) < 1e-3) r.now = r.goal;
      objects.get(id)?.setRotationY?.(r.now);
    }
  };

  let last = performance.now();
  let raf = 0;
  const frame = (t: number) => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (t - last) / 1000);
    last = t;
    if (frozen) return;                         // keep the last frame while paused
    step(dt);
    for (const r of objects.values()) r.update(dt);
    gl.render(scene, camera);
    app?.render();
  };
  raf = requestAnimationFrame(frame);

  const onPointer = (ev: PointerEvent) => {
    const rect = host.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    const candidates: PickCandidate[] = [];
    for (const [id, r] of objects) {
      const p = r.pick(x, y);
      candidates.push({ id, layer: r.layer ?? "3d", hit: p.hit, part: p.part, distance: p.distance, order: r.zOrder?.() });
    }
    const front = pickFront(candidates);
    if (!front) return;
    const pick = { hit: true, part: front.part, ...(front.distance !== undefined ? { distance: front.distance } : {}) };
    for (const fn of clickFns) fn({ objectId: front.id, x, y, pick });
  };
  gl.domElement.addEventListener("pointerdown", onPointer);

  const instant = (o?: StageMoveOptions) => !!o?.instant || ctx.reducedMotion();
  const raycaster = new THREE.Raycaster();

  const api: Stage = {
    element: host,
    context: () => ctx,
    attachObject(id, render) {
      objects.set(id, render);
      const r = rotations.get(id);
      if (r) render.setRotationY?.(r.now);
      relayout();
    },
    detachObject(id) { objects.delete(id); rotations.delete(id); relayout(); },
    setSlots(slots) { manualSlots = slots; relayout(); },
    setFrozen(f) { frozen = f; if (!f) last = performance.now(); },
    onClick(fn) { clickFns.add(fn); return () => clickFns.delete(fn); },
    toPixels: (nx, ny) => toPixels(nx, ny, size()),
    toNormalized: (px, py) => toNormalized(px, py, size()),
    setBackground(color) {
      scene.background = color === null ? null : new THREE.Color(color);
      if (color === null && transparentCapable) gl.setClearColor(0x000000, 0);
    },
    setLighting(preset) {
      const rig = LIGHTING_PRESETS[preset] ?? LIGHTING_PRESETS.default;
      hemi.color.setHex(rig.hemi[0]); hemi.groundColor.setHex(rig.hemi[1]); hemi.intensity = rig.hemi[2];
      sun.color.setHex(rig.sun[0]); sun.intensity = rig.sun[1]; sun.position.set(...rig.sun[2]);
      rim.color.setHex(rig.rim[0]); rim.intensity = rig.rim[1]; rim.position.set(...rig.rim[2]);
    },
    setCamera(pos, target, o) {
      if (![...pos, ...target].every(Number.isFinite)) return;
      const goal = { pos: new THREE.Vector3(...pos), look: new THREE.Vector3(...target) };
      if (instant(o)) {
        camGoal = null;
        camera.position.copy(goal.pos);
        look.copy(goal.look);
        applyLook();
      } else camGoal = goal;
    },
    resetCamera(o) {
      api.setCamera(home.pos.toArray() as Vec3, home.look.toArray() as Vec3, o);
    },
    setObjectRotationY(id, radians, o) {
      if (!Number.isFinite(radians)) return;
      const r = rotations.get(id) ?? { now: 0, goal: 0 };
      r.goal = radians;
      if (instant(o)) r.now = radians;
      rotations.set(id, r);
      objects.get(id)?.setRotationY?.(r.now);
    },
    toWorld(px, py, z = 0) {
      const { w, h } = size();
      camera.updateMatrixWorld();
      raycaster.setFromCamera(new THREE.Vector2((px / w) * 2 - 1, -(py / h) * 2 + 1), camera);
      const hit = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -z), new THREE.Vector3());
      return hit ? [hit.x, hit.y, hit.z] : null;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      gl.domElement.removeEventListener("pointerdown", onPointer);
      for (const r of objects.values()) r.dispose();
      objects.clear();
      gl.dispose();
      gl.domElement.remove();
      app?.destroy(true);
    },
  };
  return api;
}
