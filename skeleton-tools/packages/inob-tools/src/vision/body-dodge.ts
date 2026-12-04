// Pure body-dodge classification over BlazePose landmarks (MediaPipe Pose, 33 points).
// Same input -> same output. No camera, no clock, no DOM.
import { mapLandmark } from "./gesture-detector.js";

/** One BlazePose landmark; `visibility` is 0..1 when the tracker reports it. */
export interface BodyLandmark { x: number; y: number; z: number; visibility?: number }
/** One tracked body: 33 landmarks, normalized (video or stage coordinates). */
export interface BodyPoseObservation { landmarks: BodyLandmark[] }
/** Landmark indices used by inob (BlazePose topology). */
export const POSE_LANDMARKS = Object.freeze({
  NOSE: 0, LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12, LEFT_WRIST: 15, RIGHT_WRIST: 16, LEFT_INDEX: 19, RIGHT_INDEX: 20,
});
export type BodyLane = "left" | "center" | "right";
/** Where the player stands relative to their calibrated neutral pose. */
export interface BodyBaseline { x: number; y: number; shoulderWidth: number }
export interface BodyDodgeState {
  lane: BodyLane;
  ducking: boolean;
  /** Sideways offset from the baseline, in shoulder widths (negative = toward screen left). */
  leanX: number;
  /** Downward head offset from the baseline, in shoulder widths (positive = lower). */
  dropY: number;
  /** false when the shoulders were not visible in this frame (the previous lane is kept). */
  tracked: boolean;
}
export interface BodyDodgeOptions {
  /** Lean (shoulder widths) that enters the left/right lane. Default 0.55. */
  lean?: number;
  /** Head drop (shoulder widths) that counts as ducking. Default 0.45. */
  duck?: number;
  /** Dead zone so the lane does not flicker at the threshold. Default 0.15. */
  hysteresis?: number;
  /** Landmarks below this visibility are treated as missing. Default 0.5. */
  minVisibility?: number;
  /** The previous result (enables hysteresis). */
  previous?: BodyDodgeState;
}
export const CENTER_DODGE: Readonly<BodyDodgeState> = Object.freeze({ lane: "center", ducking: false, leanX: 0, dropY: 0, tracked: false });

const visible = (l: BodyLandmark | undefined, min: number): l is BodyLandmark =>
  !!l && Number.isFinite(l.x) && Number.isFinite(l.y) && (l.visibility === undefined || l.visibility >= min);

/** Body center x and head y, or null when the shoulders are not visible. */
export function bodyAnchor(pose: BodyPoseObservation, minVisibility = 0.5): { x: number; y: number; shoulderWidth: number } | null {
  const lm = pose.landmarks;
  const ls = lm[POSE_LANDMARKS.LEFT_SHOULDER];
  const rs = lm[POSE_LANDMARKS.RIGHT_SHOULDER];
  if (!visible(ls, minVisibility) || !visible(rs, minVisibility)) return null;
  const shoulderWidth = Math.hypot(ls.x - rs.x, ls.y - rs.y);
  if (!(shoulderWidth > 1e-3)) return null;
  const nose = lm[POSE_LANDMARKS.NOSE];
  const midY = (ls.y + rs.y) / 2;
  return { x: (ls.x + rs.x) / 2, y: visible(nose, minVisibility) ? nose.y : midY - shoulderWidth * 0.6, shoulderWidth };
}

/** Calibrate: the neutral standing pose, or null when the shoulders are not visible. */
export function bodyBaseline(pose: BodyPoseObservation, minVisibility = 0.5): BodyBaseline | null {
  return bodyAnchor(pose, minVisibility);
}

/** Lane (left / center / right) and duck state for one pose against a baseline. */
export function classifyBodyDodge(pose: BodyPoseObservation, baseline: BodyBaseline, opts: BodyDodgeOptions = {}): BodyDodgeState {
  const lean = opts.lean ?? 0.55;
  const duck = opts.duck ?? 0.45;
  const hyst = Math.max(0, Math.min(opts.hysteresis ?? 0.15, Math.min(lean, duck)));
  const prev = opts.previous;
  const a = bodyAnchor(pose, opts.minVisibility ?? 0.5);
  if (!a || !(baseline.shoulderWidth > 1e-3)) return { ...(prev ?? CENTER_DODGE), tracked: false };
  const leanX = (a.x - baseline.x) / baseline.shoulderWidth;
  const dropY = (a.y - baseline.y) / baseline.shoulderWidth;
  let lane: BodyLane = "center";
  if (prev?.lane === "left" && leanX < -(lean - hyst)) lane = "left";
  else if (prev?.lane === "right" && leanX > lean - hyst) lane = "right";
  else if (leanX <= -lean) lane = "left";
  else if (leanX >= lean) lane = "right";
  const ducking = prev?.ducking ? dropY > duck - hyst : dropY >= duck;
  return { lane, ducking, leanX, dropY, tracked: true };
}

/** Map every landmark from video-normalized to stage-normalized coordinates (object-fit: cover, optional mirror). */
export function mapBodyPose(pose: BodyPoseObservation, video: { w: number; h: number }, stage: { w: number; h: number }, mirror: boolean): BodyPoseObservation {
  return {
    landmarks: pose.landmarks.map((l) => {
      const m = mapLandmark(l, video, stage, mirror);
      return l.visibility === undefined ? m : { ...m, visibility: l.visibility };
    }),
  };
}
