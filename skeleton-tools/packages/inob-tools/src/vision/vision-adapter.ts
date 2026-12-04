import type { HandObservation } from "@inob/runtime";

export type {
  Landmark, HandObservation, HandFrame, Gesture,
  PoseName, MotionGesture, SwipeDirection, MotionEvent,
} from "@inob/runtime";

export interface VisionStartOptions {
  /** Fixed detection rate. Omit for an adaptive 15-20 FPS that keeps rendering smooth. */
  fps?: number;
  /** Return false to skip detection for a frame (e.g. while paused). */
  gate?: () => boolean;
}

/** Camera hand tracker (default plug: MediaPipe Hands). */
export interface VisionAdapter {
  start(video: HTMLVideoElement, opts?: VisionStartOptions): Promise<void>;
  stop(): void;
  onHands(cb: (hands: HandObservation[], ts: number) => void): () => void;
}
