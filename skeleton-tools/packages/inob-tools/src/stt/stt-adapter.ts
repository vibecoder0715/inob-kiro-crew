import type { SttError } from "@inob/runtime";
export type { SttError, SttAdapter, VadAdapter } from "@inob/runtime";

/** Tiny listener set used by adapters. */
export class Listeners<T extends unknown[]> {
  private fns = new Set<(...a: T) => void>();
  add(fn: (...a: T) => void): () => void { this.fns.add(fn); return () => this.fns.delete(fn); }
  emit(...a: T): void { for (const fn of [...this.fns]) { try { fn(...a); } catch (e) { console.error(e); } } }
  get size(): number { return this.fns.size; }
}

const MESSAGES: Record<string, [SttError["code"], string, boolean]> = {
  "not-allowed": ["not-allowed", "Microphone permission was denied. Allow the microphone for this page (lock icon in the address bar), then press Mic again.", true],
  "service-not-allowed": ["service-not-allowed", "This browser blocks its speech service here. Use Chrome or Edge on http://localhost or https, or type instead.", true],
  "audio-capture": ["audio-capture", "No microphone was found, or another app is using it.", true],
  network: ["network", "The browser's speech service could not be reached (Chrome needs internet for it). Type instead, or use a local Whisper server.", true],
  "language-not-supported": ["language-not-supported", "This language is not supported by the browser's speech recognition.", true],
};

/** Map a Web Speech error string to an SttError. */
export function sttError(raw: string): SttError {
  const m = MESSAGES[raw];
  if (m) return { code: m[0], message: m[1], fatal: m[2] };
  return { code: "unknown", message: `speech recognition error: ${raw}`, fatal: false };
}
