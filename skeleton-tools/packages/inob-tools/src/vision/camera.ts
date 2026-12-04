// Camera pipeline: getUserMedia (only on startCamera()) -> lazy hand tracker -> stage coordinates
// -> swipes, waves, and poses as MotionEvents. Mouse/touch drags and arrow keys produce the same
// swipes, so apps work without a camera. Frames stay in the browser.
import { DEFAULT_SWIPE, mapLandmark, type SwipeConfig } from "./gesture-detector.js";
import { attachPointerFallback, type PointerFallback } from "./pointer-fallback.js";
import { MotionTracker, swipeToMotion, type MotionTrackerOptions } from "./pose-detector.js";
import type { Gesture, HandFrame, MotionEvent, VisionAdapter } from "./vision-adapter.js";
export type CameraFailure = "no-tracker" | "no-camera-api" | "insecure" | "denied" | "not-found" | "busy" | "tracker-failed";
export type CameraStartResult = { ok: true } | { ok: false; reason: CameraFailure; message: string };
export interface CameraPipelineOptions {
  stageEl: HTMLElement;
  /** A tracker, or a loader called on the first startCamera() (keeps MediaPipe out of the page until then). */
  vision?: VisionAdapter | (() => Promise<VisionAdapter>);
  swipe?: SwipeConfig;
  motion?: MotionTrackerOptions;
  /** Selfie view: mirror x (default true). */
  mirror?: boolean;
  /** Show the camera behind the stage (default false). */
  showPreview?: boolean;
  previewOpacity?: number;
  /** Fixed detection FPS; omit for adaptive 15–20. */
  fps?: number;
  /** Mouse/touch/keyboard swipes (default true). */
  pointerFallback?: boolean;
  /** Return false to pause detection (e.g. while the app is paused). */
  gate?: () => boolean;
  onGesture?(g: Gesture): void;
  onMotion?(m: MotionEvent): void;
  onHandFrame?(f: HandFrame): void;
}
export interface CameraPipeline {
  /** Ask for the camera and start tracking. Never throws: failures come back with a reason. */
  startCamera(): Promise<CameraStartResult>;
  stopCamera(): void;
  readonly cameraOn: boolean;
  readonly fallback: PointerFallback | null;
  dispose(): void;
}
const FAIL: Record<CameraFailure, string> = {
  "no-tracker": "No hand tracker is plugged in. Mouse drags and arrow keys still work.",
  "no-camera-api": "This browser has no camera API. Mouse drags and arrow keys still work.",
  insecure: "The camera needs https or http://localhost.",
  denied: "Camera permission was denied. Allow the camera for this page, then try again.",
  "not-found": "No camera was found.",
  busy: "The camera is in use by another app.",
  "tracker-failed": "The hand tracker could not start",
};
const fail = (reason: CameraFailure, extra = ""): CameraStartResult => ({ ok: false, reason, message: FAIL[reason] + (extra ? `: ${extra}` : "") });
export function createCameraPipeline(o: CameraPipelineOptions): CameraPipeline {
  const tracker = new MotionTracker({ ...(o.swipe ? { swipe: o.swipe } : {}), ...o.motion });
  const onSwipe = (g: Gesture) => {
    o.onGesture?.(g);
    if (g.name === "swipe") o.onMotion?.(swipeToMotion(g, o.motion?.fastSpeed));
  };
  const fallback = (o.pointerFallback ?? true) ? attachPointerFallback(o.stageEl, onSwipe, o.swipe ?? DEFAULT_SWIPE) : null;
  let vision: VisionAdapter | null = typeof o.vision === "function" ? null : (o.vision ?? null);
  let unHands: (() => void) | null = null;
  let video: HTMLVideoElement | null = null;
  let stream: MediaStream | null = null;
  let on = false;
  const wire = (v: VisionAdapter) => {
    unHands?.();
    unHands = v.onHands((hands, ts) => {
      if (!video) return;
      const vs = { w: video.videoWidth || 640, h: video.videoHeight || 480 };
      const ss = { w: o.stageEl.clientWidth || 1, h: o.stageEl.clientHeight || 1 };
      const mirror = o.mirror ?? true;
      const frame: HandFrame = { ts, hands: hands.map((h) => ({ ...h, landmarks: h.landmarks.map((l) => mapLandmark(l, vs, ss, mirror)) })) };
      o.onHandFrame?.(frame);
      for (const m of tracker.push(frame)) {
        if (m.gesture === "swipe" && o.onGesture) {
          const p = m.path ?? [];
          const a = p[0] ?? { x: m.x, y: m.y };
          o.onGesture({ name: "swipe", x: m.x, y: m.y, dx: m.x - a.x, dy: m.y - a.y, speed: m.speed ?? 0, path: p, ts: m.ts, input: "camera" });
        }
        o.onMotion?.(m);
      }
    });
  };
  if (vision) wire(vision);
  const pipeline: CameraPipeline = {
    get cameraOn() { return on; },
    fallback,
    async startCamera() {
      if (on) return { ok: true };
      if (!o.vision) return fail("no-tracker");
      if (globalThis.isSecureContext === false) return fail("insecure");
      if (!navigator.mediaDevices?.getUserMedia) return fail("no-camera-api");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: 640, height: 480 }, audio: false });
      } catch (e) {
        const name = (e as { name?: string })?.name ?? "";
        return fail(name === "NotAllowedError" || name === "SecurityError" ? "denied" : name === "NotFoundError" || name === "OverconstrainedError" ? "not-found" : name === "NotReadableError" ? "busy" : "denied", name);
      }
      video = document.createElement("video");
      video.muted = true; video.playsInline = true; video.srcObject = stream;
      Object.assign(video.style, {
        position: "absolute", inset: "0", width: "100%", height: "100%", objectFit: "cover",
        transform: (o.mirror ?? true) ? "scaleX(-1)" : "", opacity: o.showPreview ? String(o.previewOpacity ?? 0.3) : "0", pointerEvents: "none", zIndex: "0",
      });
      o.stageEl.prepend(video);
      await video.play().catch(() => {});
      try {
        if (!vision) { vision = await (o.vision as () => Promise<VisionAdapter>)(); wire(vision); }
        await vision.start(video, { ...(o.fps !== undefined ? { fps: o.fps } : {}), ...(o.gate ? { gate: o.gate } : {}) });
      } catch (e) {
        pipeline.stopCamera();
        return fail("tracker-failed", String((e as Error)?.message ?? e));
      }
      on = true;
      return { ok: true };
    },
    stopCamera() {
      vision?.stop();
      stream?.getTracks().forEach((t) => t.stop());
      video?.remove();
      tracker.reset();
      stream = null; video = null; on = false;
    },
    dispose() { pipeline.stopCamera(); unHands?.(); fallback?.dispose(); },
  };
  return pipeline;
}
