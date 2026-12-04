import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  classifyBodyDodge, bodyBaseline, mapBodyPose, POSE_LANDMARKS, type BodyPoseObservation, type BodyDodgeState,
} from "@inob/tools/vision";

/** A 33-landmark pose with the shoulders at (cx ± w/2, sy) and the nose at (cx, ny). */
function pose(cx: number, sy: number, ny: number, w = 0.2, vis = 1): BodyPoseObservation {
  const lm = Array.from({ length: 33 }, () => ({ x: cx, y: sy, z: 0, visibility: vis }));
  lm[POSE_LANDMARKS.NOSE] = { x: cx, y: ny, z: 0, visibility: vis };
  lm[POSE_LANDMARKS.LEFT_SHOULDER] = { x: cx + w / 2, y: sy, z: 0, visibility: vis };
  lm[POSE_LANDMARKS.RIGHT_SHOULDER] = { x: cx - w / 2, y: sy, z: 0, visibility: vis };
  return { landmarks: lm };
}
const base = bodyBaseline(pose(0.5, 0.6, 0.45))!;

describe("classifyBodyDodge", () => {
  it("calibrates a baseline from the shoulders and nose", () => {
    expect(base.x).toBeCloseTo(0.5);
    expect(base.y).toBeCloseTo(0.45);
    expect(base.shoulderWidth).toBeCloseTo(0.2);
  });

  it("standing still is the center lane, not ducking", () => {
    expect(classifyBodyDodge(pose(0.5, 0.6, 0.45), base)).toMatchObject({ lane: "center", ducking: false, tracked: true });
  });

  it("leaning past the threshold picks the left or right lane", () => {
    expect(classifyBodyDodge(pose(0.5 - 0.2 * 0.6, 0.6, 0.45), base).lane).toBe("left");
    expect(classifyBodyDodge(pose(0.5 + 0.2 * 0.6, 0.6, 0.45), base).lane).toBe("right");
  });

  it("dropping the head counts as a duck", () => {
    expect(classifyBodyDodge(pose(0.5, 0.7, 0.45 + 0.2 * 0.5), base).ducking).toBe(true);
  });

  it("hysteresis keeps a lane inside the dead zone", () => {
    const left = classifyBodyDodge(pose(0.5 - 0.2 * 0.6, 0.6, 0.45), base);
    const nearEdge = pose(0.5 - 0.2 * 0.48, 0.6, 0.45);
    expect(classifyBodyDodge(nearEdge, base).lane).toBe("center");
    expect(classifyBodyDodge(nearEdge, base, { previous: left }).lane).toBe("left");
  });

  it("missing shoulders keep the previous state, marked untracked", () => {
    const prev: BodyDodgeState = { lane: "right", ducking: false, leanX: 0.7, dropY: 0, tracked: true };
    const r = classifyBodyDodge(pose(0.5, 0.6, 0.45, 0.2, 0.1), base, { previous: prev });
    expect(r).toMatchObject({ lane: "right", tracked: false });
    expect(classifyBodyDodge({ landmarks: [] }, base).lane).toBe("center");
  });

  it("mirroring the stage swaps left and right", () => {
    const leanScreenRight = pose(0.62, 0.6, 0.45);
    const mirrored = mapBodyPose(leanScreenRight, { w: 640, h: 480 }, { w: 640, h: 480 }, true);
    const mirroredBase = bodyBaseline(mapBodyPose(pose(0.5, 0.6, 0.45), { w: 640, h: 480 }, { w: 640, h: 480 }, true))!;
    expect(classifyBodyDodge(leanScreenRight, base).lane).toBe("right");
    expect(classifyBodyDodge(mirrored, mirroredBase).lane).toBe("left");
  });

  it("property: the lane follows the sign of the lean and leanX is in shoulder widths", () => {
    fc.assert(fc.property(fc.double({ min: -0.3, max: 0.3, noNaN: true }), fc.double({ min: -0.1, max: 0.2, noNaN: true }), (dx, dy) => {
      const r = classifyBodyDodge(pose(0.5 + dx, 0.6 + dy, 0.45 + dy), base);
      expect(r.leanX).toBeCloseTo(dx / 0.2, 6);
      if (r.lane === "left") expect(dx).toBeLessThan(0);
      if (r.lane === "right") expect(dx).toBeGreaterThan(0);
      if (Math.abs(dx) < 0.2 * 0.55 - 1e-9) expect(r.lane).toBe("center");
      if (Math.abs(dy / 0.2 - 0.45) > 1e-6) expect(r.ducking).toBe(dy / 0.2 > 0.45);
    }));
  });
});
