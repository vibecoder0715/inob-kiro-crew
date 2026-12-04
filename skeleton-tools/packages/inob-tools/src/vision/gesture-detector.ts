// Pure windowed swipe detector (Requirement 51): same input -> same gestures; cooldown respected.
import type { Gesture } from "./vision-adapter.js";

export interface SwipeConfig {
  windowMs: number;     // points older than this are dropped
  minDistance: number;  // normalized stage units
  minSpeed: number;     // stage units per second
  cooldownMs: number;   // no new swipe this soon after the previous one
}
export const DEFAULT_SWIPE: SwipeConfig = { windowMs: 200, minDistance: 0.12, minSpeed: 0.8, cooldownMs: 350 };

export interface TrackPoint { x: number; y: number; t: number }

export class SwipeDetector {
  private pts: TrackPoint[] = [];
  private lastSwipe = -Infinity;
  constructor(private cfg: SwipeConfig = DEFAULT_SWIPE, private input: Gesture["input"] = "camera") {}

  reset(): void { this.pts = []; }

  /** Feed one point; returns a swipe when the window shows a fast, long enough stroke. */
  push(p: TrackPoint): Gesture | null {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.t)) return null;
    const last = this.pts[this.pts.length - 1];
    if (last && p.t < last.t) this.pts = [];             // time went backwards: restart
    this.pts.push(p);
    while (this.pts.length && p.t - this.pts[0]!.t > this.cfg.windowMs) this.pts.shift();
    if (p.t - this.lastSwipe < this.cfg.cooldownMs) return null;
    const first = this.pts[0]!;
    const dt = (p.t - first.t) / 1000;
    if (dt <= 0) return null;
    const dx = p.x - first.x;
    const dy = p.y - first.y;
    const dist = Math.hypot(dx, dy);
    const speed = dist / dt;
    if (dist < this.cfg.minDistance || speed < this.cfg.minSpeed) return null;
    this.lastSwipe = p.t;
    const path = this.pts.map(({ x, y }) => ({ x, y }));
    this.pts = [p];
    return { name: "swipe", x: p.x, y: p.y, dx, dy, speed, path, ts: p.t, input: this.input };
  }
}

/** Run a whole point list (handy for tests and replays). */
export function detectSwipes(points: TrackPoint[], cfg: SwipeConfig = DEFAULT_SWIPE): Gesture[] {
  const d = new SwipeDetector(cfg);
  const out: Gesture[] = [];
  for (const p of points) { const g = d.push(p); if (g) out.push(g); }
  return out;
}

/** Map a video-normalized landmark to the stage when the preview uses object-fit: cover (mirror for selfie view). */
export function mapLandmark(p: { x: number; y: number; z: number }, video: { w: number; h: number }, stage: { w: number; h: number }, mirror: boolean) {
  const scale = Math.max(stage.w / video.w, stage.h / video.h);
  const dw = video.w * scale;
  const dh = video.h * scale;
  const ox = (stage.w - dw) / 2;
  const oy = (stage.h - dh) / 2;
  let nx = (ox + p.x * dw) / stage.w;
  const ny = (oy + p.y * dh) / stage.h;
  if (mirror) nx = 1 - nx;
  return { x: nx, y: ny, z: p.z };
}
