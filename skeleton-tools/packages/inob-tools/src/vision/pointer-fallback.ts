// Pointer and keyboard fallback (Requirement 52): mouse/touch drags and arrow keys become the same
// swipe gestures the camera produces, so apps work without a camera.
import { SwipeDetector, DEFAULT_SWIPE, type SwipeConfig } from "./gesture-detector.js";
import type { Gesture } from "./vision-adapter.js";

export interface PointerFallback {
  setKeyboardAnchor(nx: number, ny: number): void;
  dispose(): void;
}

const KEY_DIRS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

export function attachPointerFallback(
  el: HTMLElement, onGesture: (g: Gesture) => void, cfg: SwipeConfig = DEFAULT_SWIPE,
  opts: { keyboard?: boolean; now?: () => number } = {},
): PointerFallback {
  const now = opts.now ?? (() => performance.now());
  let anchor = { x: 0.5, y: 0.5 };
  let det: SwipeDetector | null = null;
  const norm = (e: PointerEvent) => {
    const r = el.getBoundingClientRect();
    return { x: (e.clientX - r.left) / Math.max(1, r.width), y: (e.clientY - r.top) / Math.max(1, r.height), t: now() };
  };
  const down = (e: PointerEvent) => {
    det = new SwipeDetector(cfg, e.pointerType === "touch" ? "touch" : "mouse");
    det.push(norm(e));
  };
  const move = (e: PointerEvent) => { if (!det) return; const g = det.push(norm(e)); if (g) onGesture(g); };
  const up = () => { det = null; };
  const key = (e: KeyboardEvent) => {
    const d = KEY_DIRS[e.key];
    if (!d) return;
    const el = e.target as { tagName?: string; isContentEditable?: boolean } | null;
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName ?? ""))) return;   // typing, not swiping
    const len = Math.max(cfg.minDistance * 1.5, 0.2);
    const t = now();
    const from = { ...anchor };
    const to = { x: Math.min(1, Math.max(0, from.x + d[0] * len)), y: Math.min(1, Math.max(0, from.y + d[1] * len)) };
    onGesture({ name: "swipe", x: to.x, y: to.y, dx: to.x - from.x, dy: to.y - from.y, speed: len / 0.1, path: [from, to], ts: t, input: "keyboard" });
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  globalThis.addEventListener("pointerup", up);
  if (opts.keyboard ?? true) globalThis.addEventListener("keydown", key);
  return {
    setKeyboardAnchor(nx, ny) { anchor = { x: Math.min(1, Math.max(0, nx)), y: Math.min(1, Math.max(0, ny)) }; },
    dispose() {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      globalThis.removeEventListener("pointerup", up);
      globalThis.removeEventListener("keydown", key);
    },
  };
}
