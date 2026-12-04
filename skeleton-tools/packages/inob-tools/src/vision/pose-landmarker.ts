// MediaPipe body pose plug (PoseLandmarker): nose and shoulders for body dodge, wrists and index
// fingers for sword-style swipes, from one model. Optionally also runs the hand model so held hand
// poses (open palm, peace, wave) keep working through the camera pipeline's MotionTracker.
// @mediapipe/tasks-vision is injected and loaded lazily (only on the first start()):
//   const pose = createMediaPipePose(() => import("@mediapipe/tasks-vision"), { wasmBase, modelUrl });
// Detection runs at an adaptive 15–20 FPS (or a fixed rate). Camera frames never leave the browser.
import { Listeners } from "../stt/stt-adapter.js";
import { adaptFps, ADAPTIVE_FPS, type TasksVisionModule } from "./mediapipe-hands.js";
import type { BodyPoseObservation } from "./body-dodge.js";
import type { HandObservation, VisionAdapter, VisionStartOptions } from "./vision-adapter.js";

type PoseResult = { landmarks: { x: number; y: number; z: number; visibility?: number }[][] };
/** The subset of @mediapipe/tasks-vision this plug uses. */
export interface PoseTasksModule {
  FilesetResolver: TasksVisionModule["FilesetResolver"];
  PoseLandmarker: {
    createFromOptions(fileset: unknown, opts: Record<string, unknown>): Promise<{
      detectForVideo(video: HTMLVideoElement, ts: number): PoseResult;
      close(): void;
    }>;
  };
  HandLandmarker?: TasksVisionModule["HandLandmarker"];
}
export interface MediaPipePoseOptions {
  /** e.g. "/mediapipe/wasm" (self-hosted) or a CDN copy of @mediapipe/tasks-vision/wasm. */
  wasmBase: string;
  /** pose_landmarker_lite.task (or full / heavy) URL. */
  modelUrl: string;
  delegate?: "GPU" | "CPU";
  numPoses?: number;
  /** Also track hands (onHands) for held hand poses and precise fingertip swipes. */
  hands?: { modelUrl: string; numHands?: number };
}
/** Video size in pixels, needed to map landmarks onto the stage (see mapBodyPose). */
export interface VideoSize { w: number; h: number }
export interface PoseVisionAdapter extends VisionAdapter {
  /** Body poses per detection, landmarks normalized to the video frame (not mirrored). */
  onPose(cb: (poses: BodyPoseObservation[], ts: number, video: VideoSize) => void): () => void;
}

export function createMediaPipePose(load: () => Promise<PoseTasksModule>, o: MediaPipePoseOptions): PoseVisionAdapter {
  const poseOut = new Listeners<[BodyPoseObservation[], number, VideoSize]>();
  const handOut = new Listeners<[HandObservation[], number]>();
  let pose: Awaited<ReturnType<PoseTasksModule["PoseLandmarker"]["createFromOptions"]>> | null = null;
  let hands: Awaited<ReturnType<TasksVisionModule["HandLandmarker"]["createFromOptions"]>> | null = null;
  let raf = 0;
  let running = false;
  return {
    async start(video: HTMLVideoElement, opts: VisionStartOptions = {}) {
      if (!pose) {
        const mod = await load();
        const fileset = await mod.FilesetResolver.forVisionTasks(o.wasmBase);
        const createPose = (delegate: "GPU" | "CPU") => mod.PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: o.modelUrl, delegate }, runningMode: "VIDEO", numPoses: o.numPoses ?? 1,
        });
        try { pose = await createPose(o.delegate ?? "GPU"); } catch { pose = await createPose("CPU"); }   // no WebGL2 / GPU
        if (o.hands && mod.HandLandmarker) {
          const H = mod.HandLandmarker;
          const createHands = (delegate: "GPU" | "CPU") => H.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: o.hands!.modelUrl, delegate }, runningMode: "VIDEO", numHands: o.hands!.numHands ?? 1,
          });
          try { hands = await createHands(o.delegate ?? "GPU"); } catch { hands = await createHands("CPU").catch(() => null); }
        }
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
        const r = pose!.detectForVideo(video, ts);
        const size = { w: video.videoWidth || 640, h: video.videoHeight || 480 };
        poseOut.emit(r.landmarks.map((lm) => ({ landmarks: lm.map((p) => ({ x: p.x, y: p.y, z: p.z, ...(p.visibility !== undefined ? { visibility: p.visibility } : {}) })) })), ts, size);
        if (hands) {
          const h = hands.detectForVideo(video, ts);
          const hd = h.handedness ?? h.handednesses ?? [];
          handOut.emit(h.landmarks.map((lm, i) => ({
            handedness: (hd[i]?.[0]?.categoryName ?? "Right").toLowerCase() === "left" ? "left" : "right",
            score: hd[i]?.[0]?.score ?? 1,
            landmarks: lm.map((p) => ({ x: p.x, y: p.y, z: p.z })),
          })), ts);
        }
        const took = performance.now() - ts;
        avg = avg ? avg * 0.9 + took * 0.1 : took;
        if (opts.fps === undefined) fps = adaptFps(avg, fps);
      };
      raf = requestAnimationFrame(loop);
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    onHands: (cb) => handOut.add(cb),
    onPose: (cb) => poseOut.add(cb),
  };
}
