// Procedural actions as a pure transform function (Requirement 44). No three.js, no browser.
export interface Transform { px: number; py: number; pz: number; rx: number; ry: number; rz: number; sx: number; sy: number; sz: number }
export const IDENTITY: Readonly<Transform> = Object.freeze({ px: 0, py: 0, pz: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 });

export const PROCEDURAL_DURATIONS: Readonly<Record<string, number>> = Object.freeze({
  lunge: 400, shake: 350, hop: 450, spin: 600, squash: 300, "idle-bob": 2000,
});
export const isProcedural = (action: string): boolean => Object.prototype.hasOwnProperty.call(PROCEDURAL_DURATIONS, action);

const easeOutBack = (t: number) => { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; };
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Pure function of (action, elapsed ms, reducedMotion). One-shots return IDENTITY at elapsed >= duration (44.2). */
export function proceduralTransform(action: string, elapsed: number, reducedMotion = false): Transform {
  const dur = PROCEDURAL_DURATIONS[action];
  if (dur === undefined || !Number.isFinite(elapsed) || elapsed < 0) return { ...IDENTITY };
  const loop = action === "idle-bob";
  if (!loop && elapsed >= dur) return { ...IDENTITY };
  const scale = reducedMotion ? 0.3 : 1;                    // 44.4
  const t = loop ? (elapsed % dur) / dur : elapsed / dur;
  const T: Transform = { ...IDENTITY };
  switch (action) {
    case "lunge": T.pz = Math.sin(Math.min(1, easeOutBack(t)) * Math.PI) * 0.3 * scale; break;
    case "shake": T.px = Math.sin(t * Math.PI * 8) * (1 - t) * 0.1 * scale; break;
    case "hop": T.py = Math.sin(t * Math.PI) * 0.4 * scale; break;
    case "spin": T.ry = easeInOut(t) * Math.PI * 2 * scale; break;
    case "squash": { const s = Math.sin(t * Math.PI); T.sy = 1 - 0.3 * s * scale; T.sx = 1 + 0.2 * s * scale; T.sz = T.sx; break; }
    case "idle-bob": T.py = Math.sin(t * Math.PI * 2) * 0.03 * scale; break;
  }
  return T;
}

/** Small stateful player around proceduralTransform for renderers. */
export class ProceduralPlayer {
  private action: string | null = null;
  private elapsed = 0;
  constructor(private reducedMotion: () => boolean = () => false) {}
  play(action: string): void { this.action = action; this.elapsed = 0; }
  stop(): void { this.action = null; this.elapsed = 0; }
  get current(): string | null { return this.action; }
  /** Advance by dt seconds; returns the transform, or null when nothing plays. */
  update(dt: number): Transform | null {
    if (!this.action) return null;
    this.elapsed += dt * 1000;
    const tr = proceduralTransform(this.action, this.elapsed, this.reducedMotion());
    const dur = PROCEDURAL_DURATIONS[this.action] ?? 0;
    if (this.action !== "idle-bob" && this.elapsed >= dur) this.action = null;
    return tr;
  }
}
