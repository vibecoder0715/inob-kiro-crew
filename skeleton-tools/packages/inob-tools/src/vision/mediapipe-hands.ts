// MediaPipe hand tracker plug. @mediapipe/tasks-vision is injected and loaded lazily, so it is
// never downloaded unless the camera is turned on:
//   const hands = createMediaPipeHands(() => import("@mediapipe/tasks-vision"), { wasmBase, modelUrl });
// Detection runs at an adaptive 15–20 FPS (or a fixed rate) so 3D rendering stays smooth.
// Camera frames never leave the browser.
import { Listeners } from "../stt/stt-adapter.js";
import type { HandObservation, VisionAdapter, VisionStartOptions } from "./vision-adapter.js";
/** The subset of @mediapipe/tasks-vision this plug uses. */
export interface TasksVisionModule {
  FilesetResolver: { forVisionTasks(wasmBase: string): Promise<unknown> };
  HandLandmarker: {
    createFromOptions(fileset: unknown, opts: Record<string, unknown>): Promise<{
      detectForVideo(video: HTMLVideoElement, ts: number): {
        landmarks: { x: number; y: number; z: number }[][];
        handedness?: { categoryName: string; score: number }[][];
        handednesses?: { categoryName: string; score: number }[][];
      };
      close(): void;
    }>;
  };
}
export interface MediaPipeHandsOptions {
  /** e.g. "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@<version>/wasm" or a self-hosted copy. */
  wasmBase: string;
  /** hand_landmarker.task URL. */
  modelUrl: string;
  numHands?: number;
  delegate?: "GPU" | "CPU";
}
export const ADAPTIVE_FPS = { min: 15, max: 20 } as const;
/** Pick the next detection rate from the average detection time (pure; exported for tests). */
export function adaptFps(avgDetectMs: number, current: number): number {
  const budget = 1000 / ADAPTIVE_FPS.max;
  if (avgDetectMs > budget * 0.6) return ADAPTIVE_FPS.min;
  if (avgDetectMs < budget * 0.3) return ADAPTIVE_FPS.max;
  return current;
}
export function createMediaPipeHands(load: () => Promise<TasksVisionModule>, o: MediaPipeHandsOptions): VisionAdapter {
  const out = new Listeners<[HandObservation[], number]>();
  let landmarker: Awaited<ReturnType<TasksVisionModule["HandLandmarker"]["createFromOptions"]>> | null = null;
  let raf = 0;
  let running = false;
  return {
    async start(video: HTMLVideoElement, opts: VisionStartOptions = {}) {
      if (!landmarker) {
        const mod = await load();
        const fileset = await mod.FilesetResolver.forVisionTasks(o.wasmBase);
        const create = (delegate: "GPU" | "CPU") => mod.HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: o.modelUrl, delegate }, runningMode: "VIDEO", numHands: o.numHands ?? 1,
        });
        try { landmarker = await create(o.delegate ?? "GPU"); } catch { landmarker = await create("CPU"); }   // no WebGL2 / GPU
      }
      running = true;
      let fps: number = opts.fps ?? ADAPTIVE_FPS.max;
      let avg = 0;
      let last = -Infinity;
      let lastVideoTime = -1;
      const loop = () => {
        if (!running) return;
        raf = requestAnimationFrame(loop);
        const ts = performance.now();
        if (ts - last < 1000 / fps || video.readyState < 2 || (opts.gate && !opts.gate())) return;
        if (video.currentTime === lastVideoTime) return;              // no new camera frame yet
        lastVideoTime = video.currentTime;
        last = ts;
        const r = landmarker!.detectForVideo(video, ts);
        const took = performance.now() - ts;
        avg = avg ? avg * 0.9 + took * 0.1 : took;
        if (opts.fps === undefined) fps = adaptFps(avg, fps);
        const hd = r.handedness ?? r.handednesses ?? [];
        out.emit(r.landmarks.map((lm, i) => ({
          handedness: (hd[i]?.[0]?.categoryName ?? "Right").toLowerCase() === "left" ? "left" : "right",
          score: hd[i]?.[0]?.score ?? 1,
          landmarks: lm.map((p) => ({ x: p.x, y: p.y, z: p.z })),
        })), ts);
      };
      raf = requestAnimationFrame(loop);
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    onHands: (cb) => out.add(cb),
  };
}
