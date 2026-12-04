// What the browser may see of an object.yaml: no API keys and no server URLs.
import type { ObjectConfig, VoiceConfig } from "./object-schema.js";
export interface PublicBrainEntry {
  provider: string;
  model: string;
  think?: boolean;
  /** An api_key is set (the value itself stays on the server). */
  has_key: boolean;
  /** A custom base_url is set (the URL itself stays on the server). */
  custom_url: boolean;
}
export type PublicVoiceConfig = Omit<VoiceConfig, "api_key" | "base_url"> & { has_key: boolean; has_base_url: boolean };
export type PublicObjectConfig = Omit<ObjectConfig, "brain" | "voice"> & {
  brain?: PublicBrainEntry[];
  voice?: PublicVoiceConfig | "none";
};
/** Strip every api_key and base_url. Safe to send to any browser client. Pure, never mutates `cfg`. */
export function sanitizePublicConfig(cfg: ObjectConfig): PublicObjectConfig {
  const { brain, voice, ...rest } = cfg;
  const out: PublicObjectConfig = { ...structuredCloneSafe(rest) };
  if (brain) {
    out.brain = brain.map((b) => {
      const e: PublicBrainEntry = { provider: b.provider, model: b.model, has_key: !!b.api_key, custom_url: !!b.base_url };
      if (b.think !== undefined) e.think = b.think;
      return e;
    });
  }
  if (voice !== undefined) {
    if (voice === "none") out.voice = "none";
    else {
      const { api_key, base_url, ...v } = voice;
      out.voice = { ...structuredCloneSafe(v), has_key: !!api_key, has_base_url: !!base_url };
    }
  }
  return out;
}
/** JSON round trip: config values are plain JSON, so this is a deep copy with no shared references. */
function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
