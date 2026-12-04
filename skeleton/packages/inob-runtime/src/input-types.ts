// Structural interfaces for optional microphone (STT/VAD) and motion/vision inputs.
// Concrete implementations live in @inob/tools (skeleton-tools); keeping only the interfaces
// here keeps the core skeleton self-contained.

export interface SttError {
  code:
    | "not-allowed"
    | "service-not-allowed"
    | "audio-capture"
    | "network"
    | "not-supported"
    | "language-not-supported"
    | "transcribe-failed"
    | "unknown";
  message: string;
  fatal: boolean;
}

export interface SttAdapter {
  readonly name: string;
  isAvailable(): boolean;
  start(): Promise<void>;
  stop(): void;
  setMuted?(muted: boolean): void;
  onPartial(cb: (text: string) => void): () => void;
  onFinal(cb: (text: string) => void): () => void;
  onError(cb: (e: SttError) => void): () => void;
}

export interface VadAdapter {
  start(): Promise<void>;
  stop(): void;
  onSpeechStart(cb: () => void): () => void;
  onSpeechEnd(cb: (audio: Float32Array) => void): () => void;
}

export interface Landmark { x: number; y: number; z: number }
export interface HandObservation { handedness: "left" | "right"; score: number; landmarks: Landmark[] }
export interface HandFrame { ts: number; hands: HandObservation[] }

export interface Gesture {
  name: "swipe" | "tap";
  x: number;
  y: number;
  dx: number;
  dy: number;
  speed: number;
  path: { x: number; y: number }[];
  ts: number;
  input: "camera" | "mouse" | "touch" | "keyboard";
}

export type PoseName = "open_palm" | "point" | "pinch" | "fist" | "peace";
export type MotionGesture = "swipe" | "wave" | PoseName;
export type SwipeDirection = "left" | "right" | "up" | "down";

export interface MotionEvent {
  gesture: MotionGesture;
  ts: number;
  x: number;
  y: number;
  direction?: SwipeDirection;
  speed?: number;
  speedLabel?: "slow" | "fast";
  path?: { x: number; y: number }[];
  hand?: "left" | "right";
  input: Gesture["input"];
}
