// VRM renderer (Requirement 41): @pixiv/three-vrm (0.x and 1.0), .vrma clips, expressions, blink, look-at.
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { VRMAnimationLoaderPlugin, createVRMAnimationClip, type VRMAnimation } from "@pixiv/three-vrm-animation";
import type { Manifest } from "@inob/core";
import { GlbRenderer, newGltfLoader } from "./glb-renderer.js";
import { clamp01, manifestModelPath, type DetachOptions, type LoadOptions } from "./render-adapter.js";

export class VrmRenderer extends GlbRenderer {
  protected vrm: VRM | null = null;
  private blinkIn = 3;
  private blinkT = -1;
  private resolveFn: (rel: string) => string = (r) => r;

  override async load(folderUrl: string, manifest: Manifest, opts: LoadOptions = {}): Promise<void> {
    this.stage = opts.stage ?? null;
    this.manifest = manifest;
    this.resolveFn = opts.resolve ?? ((rel: string) => new URL(rel, folderUrl).href);
    const loader = newGltfLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf: GLTF = await loader.loadAsync(this.resolveFn(manifestModelPath(manifest)));
    const vrm = gltf.userData["vrm"] as VRM | undefined;
    if (!vrm) {                                   // no VRM extension: behave like a GLB (14.6)
      this.setup(gltf.scene, gltf.animations, manifest);
      return;
    }
    this.vrm = vrm;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm);                     // VRM 0.x faces -Z
    const clips = [...gltf.animations, ...(await this.loadVrma(manifest, vrm))];
    this.setup(vrm.scene, clips, manifest);
    if (vrm.lookAt && this.stage) vrm.lookAt.target = this.stage.camera;
  }

  private async loadVrma(manifest: Manifest, vrm: VRM): Promise<THREE.AnimationClip[]> {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
    const out: THREE.AnimationClip[] = [];
    for (const a of manifest.actions.filter((x) => x.source === "vrma")) {
      try {
        const g = await loader.loadAsync(this.resolveFn(a.file ?? `animations/${a.name}.vrma`));
        const anim = (g.userData["vrmAnimations"] as VRMAnimation[] | undefined)?.[0];
        if (!anim) continue;
        const clip = createVRMAnimationClip(anim, vrm);
        clip.name = a.name;
        out.push(clip);
      } catch (e) {
        console.warn(`[inob] could not load ${a.name}.vrma: ${String(e)}`);
      }
    }
    return out;
  }

  override setExpression(name: string, weight: number): void {
    const em = this.vrm?.expressionManager;
    if (!em) { super.setExpression(name, weight); return; }
    if (!em.getExpression(name)) { console.warn(`[inob] setExpression: "${name}" is not a VRM expression`); return; }
    em.setValue(name, clamp01(weight));
  }

  override setMouth(shape: string, weight: number): void {
    const em = this.vrm?.expressionManager;
    if (!em) { super.setMouth(shape, weight); return; }
    if (em.getExpression(shape)) em.setValue(shape, clamp01(weight));
  }

  /** Skinned parts are bound to humanoid bones and cannot be detached (41.7). */
  override detach(part: string, opts: DetachOptions = {}): void {
    const p = this.parts.get(part);
    let skinned = false;
    p?.obj.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned = true; });
    if (skinned) { console.warn(`[inob] detach: part "${part}" is skinned to humanoid bones; model unchanged`); return; }
    super.detach(part, opts);
  }

  /**
   * Relaxed arms when no clip plays, so a VRM without an idle animation does not stand in a T-pose.
   * Clips (.vrma or embedded) override it while they run.
   */
  private restPose(): void {
    const h = this.vrm?.humanoid;
    if (!h || this.current?.isRunning()) return;
    const set = (bone: "leftUpperArm" | "rightUpperArm" | "leftLowerArm" | "rightLowerArm", z: number) => {
      const n = h.getNormalizedBoneNode(bone);
      if (n) n.rotation.set(0, 0, z);
    };
    set("leftUpperArm", -1.2);
    set("rightUpperArm", 1.2);
    set("leftLowerArm", -0.15);
    set("rightLowerArm", 0.15);
  }
  override update(dt: number): void {
    super.update(dt);
    this.restPose();
    const em = this.vrm?.expressionManager;
    if (em?.getExpression("blink")) {             // auto-blink every 2–6 s (41.4)
      if (this.blinkT >= 0) {
        this.blinkT += dt;
        const v = this.blinkT < 0.08 ? this.blinkT / 0.08 : Math.max(0, 1 - (this.blinkT - 0.08) / 0.08);
        em.setValue("blink", v);
        if (this.blinkT > 0.16) { this.blinkT = -1; em.setValue("blink", 0); this.blinkIn = 2 + Math.random() * 4; }
      } else if ((this.blinkIn -= dt) <= 0) this.blinkT = 0;
    }
    this.vrm?.update(dt);
  }

  override dispose(): void {
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
    super.dispose();
    this.vrm = null;
  }
}
