// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { GlbRenderer, LIGHTING_PRESETS, easeFactor, type StageContext } from "@inob/adapters/render";
import type { Manifest } from "@inob/core";

const manifest: Manifest = {
  manifest_version: 1, scanner_version: "t", object_id: "m", model_type: "glb", source_hashes: { "model.glb": "x" },
  actions: [{ name: "idle-bob", source: "procedural", duration_ms: 2000, loop: true }], expressions: [],
  parts: [{ name: "head", kind: "node" }, { name: "foot", kind: "node" }], bones: [], mouth: [], sounds: [], has_voice_ref: false, warnings: [],
};
/** A renderer whose model is built in memory (no GLTFLoader, no network). */
class MemoryGlb extends GlbRenderer {
  protected override async loadGltf() {
    const scene = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.4, 0.3), mat); body.position.y = 0.7; scene.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15), mat); head.name = "head"; head.position.y = 1.5; scene.add(head);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.3), mat); foot.name = "foot"; foot.position.set(0.1, 0.025, 0.1); scene.add(foot);
    return { scene, scenes: [scene], animations: [], cameras: [], asset: {}, parser: null, userData: {} } as never;
  }
}
async function setup() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 800 / 600, 0.05, 100);
  camera.position.set(0, 1.1, 5);
  camera.lookAt(0, 0.9, 0);
  const ctx: StageContext = { scene, camera, layer2d: null, size: () => ({ w: 800, h: 600 }), reducedMotion: () => false };
  const r = new MemoryGlb();
  await r.load("mem://", manifest, { stage: ctx, resolve: (s) => s });
  r.place({ x: 40, y: 30, w: 720, h: 540 });
  return { r, camera };
}

describe("GlbRenderer part projection and rotation", () => {
  it("getPartScreenBounds: the head is above the foot and inside the whole-object bounds", async () => {
    const { r } = await setup();
    const head = r.getPartScreenBounds("head")!;
    const foot = r.getPartScreenBounds("foot")!;
    const all = r.getScreenBounds()!;
    expect(head.y + head.h).toBeLessThan(foot.y);
    expect(head.x).toBeGreaterThanOrEqual(all.x - 1);
    expect(head.x + head.w).toBeLessThanOrEqual(all.x + all.w + 1);
    expect(head.w).toBeLessThan(all.w);
    expect(r.getPartScreenBounds("nope")).toBeNull();
  });

  it("getPartScreenBounds follows the camera and is null off-screen", async () => {
    const { r, camera } = await setup();
    const before = r.getPartScreenBounds("head")!;
    camera.position.set(0, 1.1, 2.5);
    const closer = r.getPartScreenBounds("head")!;
    expect(closer.w).toBeGreaterThan(before.w);
    camera.position.set(50, 1.1, 5);
    camera.lookAt(50, 0.9, 0);
    expect(r.getPartScreenBounds("head")).toBeNull();
  });

  it("setRotationY turns the object: an off-center part moves to the other side", async () => {
    const { r } = await setup();
    const cx = (b: { x: number; w: number }) => b.x + b.w / 2;
    const front = cx(r.getPartScreenBounds("foot")!);
    r.setRotationY(Math.PI);
    const back = cx(r.getPartScreenBounds("foot")!);
    const center = cx(r.getScreenBounds()!);
    expect(Math.sign(front - center)).toBe(-Math.sign(back - center));
  });
});

describe("stage presentation helpers (pure parts)", () => {
  it("every lighting preset has a hemisphere, key, and rim light", () => {
    for (const p of ["default", "studio", "forest", "lava", "tech"] as const) {
      const rig = LIGHTING_PRESETS[p];
      expect(rig.hemi[2]).toBeGreaterThan(0);
      expect(rig.sun[1]).toBeGreaterThan(0);
      expect(rig.rim[2]).toHaveLength(3);
    }
  });
  it("easeFactor is 0 at dt=0, grows with dt, and stays below 1", () => {
    expect(easeFactor(0)).toBe(0);
    expect(easeFactor(0.016)).toBeGreaterThan(0);
    expect(easeFactor(0.1)).toBeGreaterThan(easeFactor(0.016));
    expect(easeFactor(10)).toBeLessThanOrEqual(1);
  });
});

describe("GlbRenderer detach tray", () => {
  it("lays every popped-out part out from the body bounds, not from parts already in the tray", async () => {
    const { r } = await setup();
    r.detach("head", { instant: true });
    r.detach("foot", { instant: true });
    const head = r.getPartScreenBounds("head")!;
    const foot = r.getPartScreenBounds("foot")!;
    // same tray column, stacked rows: the second part did not move further out than the first
    expect(Math.abs((foot.x + foot.w / 2) - (head.x + head.w / 2))).toBeLessThan(head.w);
    expect(foot.y).toBeGreaterThan(head.y);
    r.attach("head"); r.attach("foot");
    expect(r.isDetached("head")).toBe(false);
  });
});