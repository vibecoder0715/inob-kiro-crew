// Pure stage geometry (no three.js): slot layout and coordinate conversion (Requirement 92).
import type { StageRect } from "./render-adapter.js";

/** Even horizontal slots for n objects, with a margin. Deterministic. */
export function layoutSlots(n: number, size: { w: number; h: number }, margin = 0.05): StageRect[] {
  if (n <= 0) return [];
  const mx = size.w * margin;
  const w = (size.w - 2 * mx) / n;
  return Array.from({ length: n }, (_, i) => ({ x: mx + i * w, y: size.h * margin, w, h: size.h * (1 - 2 * margin) }));
}

export const toPixels = (nx: number, ny: number, size: { w: number; h: number }) => ({ x: nx * size.w, y: ny * size.h });
export const toNormalized = (px: number, py: number, size: { w: number; h: number }) =>
  ({ x: size.w ? px / size.w : 0, y: size.h ? py / size.h : 0 });

/** Bounding rect of projected points in Stage_Pixels, clipped to the stage; null when nothing is visible. */
export function boundsOf(points: { x: number; y: number }[], size: { w: number; h: number }, margin = 0): StageRect | null {
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (!pts.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin);
  x1 = Math.min(size.w, x1 + margin); y1 = Math.min(size.h, y1 + margin);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Tray position for a detached part: beside the model's bounding box, stacked by slot (40.9). */
export function trayPosition(box: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }, slot: number) {
  const s = Math.max(0, Math.min(15, Math.floor(slot)));
  const height = box.max.y - box.min.y || 1;
  const width = box.max.x - box.min.x || 1;
  const row = s % 4;
  const col = Math.floor(s / 4);
  return { x: box.max.x + width * (0.35 + col * 0.35), y: box.max.y - height * (0.15 + row * 0.25), z: (box.min.z + box.max.z) / 2 };
}

export interface PickCandidate { id: string; layer: "2d" | "3d"; hit: boolean; part: string | null; distance?: number | undefined; order?: number | undefined }
/**
 * The object under the pointer: 2D sprites first (they are drawn over the 3D scene), front-most
 * draw order wins; otherwise the 3D object with the nearest raycast hit. Insertion order never
 * decides. Pure.
 */
export function pickFront(candidates: PickCandidate[]): PickCandidate | null {
  const hits = candidates.filter((c) => c.hit);
  const flat = hits.filter((c) => c.layer === "2d").sort((a, b) => (b.order ?? -1) - (a.order ?? -1));
  if (flat[0]) return flat[0];
  const deep = hits.filter((c) => c.layer !== "2d").sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
  return deep[0] ?? null;
}
