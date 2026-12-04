// Pure sprite playback math (Requirement 43): which frame shows at time t for an action.
import type { ManifestAction } from "@inob/core";

export interface SpriteFrame { name: string; x: number; y: number; w: number; h: number; duration: number }

/** Frames in file order from Aseprite (array) or TexturePacker (hash) JSON. */
export function readFrames(json: unknown): SpriteFrame[] {
  const j = json as { frames?: unknown };
  const list = Array.isArray(j?.frames)
    ? (j.frames as { filename?: string; frame?: { x: number; y: number; w: number; h: number }; duration?: number }[])
        .map((f, i) => ({ name: f.filename ?? `frame_${i}`, f }))
    : Object.entries((j?.frames ?? {}) as Record<string, { frame?: { x: number; y: number; w: number; h: number }; duration?: number }>)
        .map(([name, f]) => ({ name, f }));
  return list.map(({ name, f }) => ({
    name, x: f.frame?.x ?? 0, y: f.frame?.y ?? 0, w: f.frame?.w ?? 0, h: f.frame?.h ?? 0,
    duration: typeof f.duration === "number" && f.duration > 0 ? f.duration : 100,
  }));
}

/** Frame index sequence for an action, honoring forward / reverse / pingpong. */
export function frameSequence(a: Pick<ManifestAction, "from" | "to" | "direction">): number[] {
  const from = a.from ?? 0;
  const to = a.to ?? from;
  const fwd: number[] = [];
  for (let i = from; i <= to; i++) fwd.push(i);
  if (a.direction === "reverse") return fwd.reverse();
  if (a.direction === "pingpong" && fwd.length > 2) return [...fwd, ...fwd.slice(1, -1).reverse()];
  return fwd;
}

/** Frame to show `elapsed` ms into the action; `done` when a one-shot has finished. */
export function frameAt(seq: number[], frames: SpriteFrame[], elapsed: number, loop: boolean): { index: number; done: boolean } {
  if (!seq.length) return { index: 0, done: true };
  const total = seq.reduce((n, i) => n + (frames[i]?.duration ?? 100), 0);
  if (!loop && elapsed >= total) return { index: seq[seq.length - 1]!, done: true };
  let t = total > 0 ? (loop ? elapsed % total : elapsed) : 0;
  for (const i of seq) {
    const d = frames[i]?.duration ?? 100;
    if (t < d) return { index: i, done: false };
    t -= d;
  }
  return { index: seq[seq.length - 1]!, done: !loop };
}
