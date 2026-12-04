// Pure hand pose + motion classification over the 21 MediaPipe hand landmarks.
// Same input -> same output. No camera, no clock: timestamps come with each frame.
import { SwipeDetector, DEFAULT_SWIPE, type SwipeConfig } from "./gesture-detector.js";
import type { Gesture, HandFrame, Landmark, MotionEvent, PoseName, SwipeDirection } from "./vision-adapter.js";
const WRIST = 0, THUMB_TIP = 4, INDEX_TIP = 8, MIDDLE_MCP = 9;
const FINGERS: [pip: number, tip: number][] = [[6, 8], [10, 12], [14, 16], [18, 20]];
const dist = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, (a.z - b.z) * 0.5);
/** Which of index, middle, ring, pinky are straight (tip clearly farther from the wrist than the middle joint). */
export function extendedFingers(lm: Landmark[]): boolean[] {
  const w = lm[WRIST]!;
  return FINGERS.map(([pip, tip]) => dist(lm[tip]!, w) > dist(lm[pip]!, w) * 1.12);
}
/** Static hand pose, or null when unclear. Needs 21 landmarks. */
export function classifyPose(lm: Landmark[]): PoseName | null {
  if (lm.length < 21) return null;
  const size = dist(lm[WRIST]!, lm[MIDDLE_MCP]!);
  if (!(size > 1e-4)) return null;
  const [index, middle, ring, pinky] = extendedFingers(lm);
  const pinchGap = dist(lm[THUMB_TIP]!, lm[INDEX_TIP]!) / size;
  if (pinchGap < 0.28 && (middle || ring || pinky || !index)) return "pinch";
  const n = [index, middle, ring, pinky].filter(Boolean).length;
  if (n === 4) return "open_palm";
  if (index && middle && !ring && !pinky) return "peace";
  if (index && !middle && !ring && !pinky) return "point";
  if (n === 0) return "fist";
  return null;
}
export function swipeDirection(dx: number, dy: number): SwipeDirection {
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "right" : "left") : (dy >= 0 ? "down" : "up");
}
export interface MotionTrackerOptions {
  swipe?: SwipeConfig;
  /** Stage widths per second above which a swipe is "fast". */
  fastSpeed?: number;
  /** A pose must stay this long (and the hand mostly still) before it counts. */
  holdMs?: number;
  /** Wave: this many left/right turns of the wrist within waveWindowMs. */
  waveTurns?: number;
  waveWindowMs?: number;
  waveMinSwing?: number;
  /** The same gesture is not reported again this soon. */
  cooldownMs?: number;
  /** Landmark that draws swipes (default 8: index finger tip). */
  landmark?: number;
}
export const DEFAULT_MOTION: Required<Omit<MotionTrackerOptions, "swipe">> = {
  fastSpeed: 2.2, holdMs: 350, waveTurns: 3, waveWindowMs: 1500, waveMinSwing: 0.035, cooldownMs: 1200, landmark: INDEX_TIP,
};
/** Convert a swipe Gesture (camera or pointer) to a MotionEvent. */
export function swipeToMotion(g: Gesture, fastSpeed = DEFAULT_MOTION.fastSpeed): MotionEvent {
  return {
    gesture: "swipe", ts: g.ts, x: g.x, y: g.y, direction: swipeDirection(g.dx, g.dy), speed: g.speed,
    speedLabel: g.speed >= fastSpeed ? "fast" : "slow", path: g.path, input: g.input,
  };
}
/** Turns hand frames into MotionEvents: swipes, waves, and held poses. */
export class MotionTracker {
  private o: Required<Omit<MotionTrackerOptions, "swipe">>;
  private swipes: SwipeDetector;
  private wrist: { x: number; y: number; t: number }[] = [];
  private pose: { name: PoseName | null; since: number; x: number; y: number; reported: boolean } = { name: null, since: 0, x: 0, y: 0, reported: false };
  private last = new Map<string, number>();
  constructor(o: MotionTrackerOptions = {}) {
    this.o = { ...DEFAULT_MOTION, ...o };
    this.swipes = new SwipeDetector(o.swipe ?? DEFAULT_SWIPE, "camera");
  }
  reset(): void {
    this.swipes.reset();
    this.wrist = [];
    this.pose = { name: null, since: 0, x: 0, y: 0, reported: false };
  }
  private cool(kind: string, t: number): boolean {
    const prev = this.last.get(kind);
    if (prev !== undefined && t - prev < this.o.cooldownMs) return false;
    this.last.set(kind, t);
    return true;
  }
  /** Feed one frame (landmarks in stage coordinates); returns the motions it completes. */
  push(frame: HandFrame): MotionEvent[] {
    const hand = frame.hands[0];
    const t = frame.ts;
    if (!hand || hand.landmarks.length < 21) { this.reset(); return []; }
    const out: MotionEvent[] = [];
    const lm = hand.landmarks;
    const tip = lm[this.o.landmark] ?? lm[INDEX_TIP]!;
    const g = this.swipes.push({ x: tip.x, y: tip.y, t });
    if (g) {
      const m = swipeToMotion(g, this.o.fastSpeed);
      m.hand = hand.handedness;
      out.push(m);
    }
    // Wave: the wrist swings left/right several times with fingers open.
    const w = lm[WRIST]!;
    this.wrist.push({ x: w.x, y: w.y, t });
    while (this.wrist.length && t - this.wrist[0]!.t > this.o.waveWindowMs) this.wrist.shift();
    const open = extendedFingers(lm).filter(Boolean).length >= 3;
    if (open && this.countTurns() >= this.o.waveTurns && this.cool("wave", t)) {
      out.push({ gesture: "wave", ts: t, x: w.x, y: w.y, hand: hand.handedness, input: "camera" });
      this.wrist = [];
    }
    // Held poses: reported once per hold, only while the hand is mostly still.
    const pose = classifyPose(lm);
    if (pose !== this.pose.name) this.pose = { name: pose, since: t, x: w.x, y: w.y, reported: false };
    else if (pose && !this.pose.reported && t - this.pose.since >= this.o.holdMs) {
      const still = Math.hypot(w.x - this.pose.x, w.y - this.pose.y) < 0.06;
      if (still && this.cool(pose, t)) {
        const at = pose === "point" || pose === "pinch" ? tip : w;
        out.push({ gesture: pose, ts: t, x: at.x, y: at.y, hand: hand.handedness, input: "camera" });
      }
      this.pose.reported = true;
    }
    return out;
  }
  private countTurns(): number {
    let turns = 0;
    let dir = 0;
    let anchor = this.wrist[0]?.x ?? 0;
    for (const p of this.wrist) {
      const d = p.x - anchor;
      if (Math.abs(d) < this.o.waveMinSwing) continue;
      const s = Math.sign(d);
      if (dir !== 0 && s !== dir) turns++;
      dir = s;
      anchor = p.x;
    }
    return turns;
  }
}
