// Pure sprite scanning shared by Node and browser (Requirements 15, 96).
import type { ManifestAction, ManifestMouth } from "@inob/core";

export const UNSUPPORTED_SPRITE = "only Aseprite JSON and TexturePacker JSON are supported";
const TP_RE = /^(.+?)[_-]?(\d+)(\.\w+)?$/;

export interface SpriteScan {
  actions: ManifestAction[];
  mouth: ManifestMouth[];
  image: string;
  frameCount: number;
  warnings: string[];
}

type Frame = { filename: string; duration?: number };
type Tag = { name: string; from: number; to: number; direction?: string };

export function scanSpriteJson(json: unknown): SpriteScan {
  const j = json as { frames?: unknown; meta?: { image?: unknown; frameTags?: Tag[] } } | null;
  if (!j || typeof j !== "object" || !j.frames || typeof j.frames !== "object" || !j.meta || typeof j.meta.image !== "string") {
    throw new Error(UNSUPPORTED_SPRITE);
  }
  const frames: Frame[] = Array.isArray(j.frames)
    ? (j.frames as Frame[]).map((f, i) => ({ ...f, filename: String(f?.filename ?? `frame_${i}`) }))
    : Object.entries(j.frames as Record<string, { duration?: number }>).map(([filename, f]) => ({ ...f, filename }));
  const durations = frames.map((f) => (typeof f.duration === "number" && f.duration > 0 ? f.duration : 100));
  const actions: ManifestAction[] = [];
  const warnings: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(j.meta.frameTags) && j.meta.frameTags.length) {              // Aseprite (15.1)
    for (const t of j.meta.frameTags) {
      if (!t || typeof t.name !== "string") continue;
      if (seen.has(t.name)) { warnings.push(`duplicate sprite tag "${t.name}" ignored`); continue; }
      seen.add(t.name);
      const from = Math.max(0, Math.min(t.from | 0, frames.length - 1));
      const to = Math.max(from, Math.min(t.to | 0, frames.length - 1));
      const dir = t.direction === "reverse" || t.direction === "pingpong" ? t.direction : "forward";
      const dur = durations.slice(from, to + 1).reduce((a, b) => a + b, 0);
      actions.push({ name: t.name, source: "sprite-tag", from, to, direction: dir, duration_ms: dur });
    }
  } else {                                                                        // TexturePacker (15.2)
    const groups = new Map<string, { n: number; i: number }[]>();
    frames.forEach((f, i) => {
      const m = TP_RE.exec(f.filename);
      if (!m) return;
      const g = groups.get(m[1]!) ?? [];
      g.push({ n: Number(m[2]), i });
      groups.set(m[1]!, g);
    });
    if (groups.size === 0) throw new Error(UNSUPPORTED_SPRITE);
    for (const [name, g] of groups) {
      g.sort((a, b) => a.n - b.n);
      actions.push({
        name, source: "sprite-tag", from: g[0]!.i, to: g[g.length - 1]!.i, direction: "forward",
        duration_ms: g.reduce((a, x) => a + durations[x.i]!, 0),
      });
    }
  }
  const mouthAct = actions.find((a) => a.name === "mouth_open") ?? actions.find((a) => a.name === "talk");
  const mouth: ManifestMouth[] = mouthAct ? [{ shape: "open", meshes: [], action: mouthAct.name }] : [];
  return { actions, mouth, image: j.meta.image, frameCount: frames.length, warnings };
}
