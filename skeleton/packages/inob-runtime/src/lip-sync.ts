// Lip sync (Requirement 50): audio volume -> mouth weight; Web Speech (no audio node) uses a simple
// talking oscillation instead. Mouth sources come from manifest.mouth.
import { mouthShapes, type Manifest } from "@inob/core";
import type { RenderAdapter } from "@inob/adapters/render";
/** What lip sync drives: the manifest mouth shapes on a renderer. */
export interface LipTarget { manifest: Manifest; render: Pick<RenderAdapter, "setMouth"> }

export interface FrameScheduler { request(fn: () => void): unknown; cancel(h: unknown): void }
export const browserFrames: FrameScheduler = typeof requestAnimationFrame === "function"
  ? { request: (fn) => requestAnimationFrame(fn), cancel: (h) => cancelAnimationFrame(h as number) }
  : { request: (fn) => setTimeout(fn, 16), cancel: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/** Start lip sync for one sentence; returns a stop function that closes the mouth. */
export function startLipSync(inst: LipTarget, node: AudioNode | null, frames: FrameScheduler = browserFrames): () => void {
  const shapes = mouthShapes(inst.manifest);
  if (!shapes.length) return () => {};
  const primary = shapes.includes("aa") ? "aa" : shapes[0]!;
  let h: unknown = null;
  let stopped = false;
  const close = () => { for (const s of shapes) inst.render.setMouth(s, 0); };

  const ctx = node ? (node as AudioNode & { context: BaseAudioContext }).context : null;
  if (node && ctx && typeof (ctx as AudioContext).createAnalyser === "function") {
    const analyser = (ctx as AudioContext).createAnalyser();
    analyser.fftSize = 256;
    node.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let smooth = 0;
    const tick = () => {
      if (stopped) return;
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      smooth = smooth * 0.7 + Math.min(1, rms * 5) * 0.3;
      inst.render.setMouth(primary, smooth);
      h = frames.request(tick);
    };
    h = frames.request(tick);
    return () => { stopped = true; frames.cancel(h); try { node.disconnect(analyser); } catch { /* gone */ } close(); };
  }
  // No audio node (Web Speech): open/close at a talking rhythm until stopped (50.4).
  let t = 0;
  const tick = () => {
    if (stopped) return;
    t += 1;
    const w = 0.35 + 0.35 * Math.abs(Math.sin(t * 0.45));
    inst.render.setMouth(primary, w);
    h = frames.request(tick);
  };
  h = frames.request(tick);
  return () => { stopped = true; frames.cancel(h); close(); };
}
