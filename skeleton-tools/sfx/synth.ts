// Tiny deterministic sound synthesizer for the apps' procedural sound effects.
// Everything is seeded (no Math.random, no clock), so running a make-sounds script twice writes
// byte-identical WAV files. Output: mono 16-bit PCM WAV.
//
// Usage: build a Float32Array with `render(seconds, (t, i) => sample)` or the helpers below,
// then `writeWav(path, samples)`.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export const SR = 22050;
const TAU = Math.PI * 2;

/** Seeded PRNG (mulberry32): returns floats in [0, 1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const buffer = (seconds: number): Float32Array => new Float32Array(Math.max(1, Math.round(seconds * SR)));

export function render(seconds: number, fn: (t: number, i: number) => number): Float32Array {
  const out = buffer(seconds);
  for (let i = 0; i < out.length; i++) out[i] = fn(i / SR, i);
  return out;
}

/** Attack / decay envelope: linear attack, exponential-ish decay to zero at `len`. */
export function env(t: number, attack: number, len: number, curve = 3): number {
  if (t < 0 || t > len) return 0;
  if (t < attack) return t / attack;
  const k = (t - attack) / Math.max(1e-6, len - attack);
  return Math.pow(1 - k, curve);
}

/** Phase-accumulating oscillator, so frequency can glide without clicks. */
export function osc(freq: (t: number) => number, shape: "sine" | "saw" | "square" | "tri", seconds: number): Float32Array {
  const out = buffer(seconds);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    ph = (ph + freq(t) / SR) % 1;
    out[i] = shape === "sine" ? Math.sin(ph * TAU)
      : shape === "saw" ? 2 * ph - 1
      : shape === "square" ? (ph < 0.5 ? 1 : -1)
      : 1 - 4 * Math.abs(ph - 0.5);
  }
  return out;
}

/** Two-operator FM voice: carrier `fc(t)`, modulator ratio and index envelope. */
export function fm(fc: (t: number) => number, ratio: number, index: (t: number) => number, seconds: number): Float32Array {
  const out = buffer(seconds);
  let pc = 0;
  let pm = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const f = fc(t);
    pm = (pm + (f * ratio) / SR) % 1;
    pc = (pc + f / SR) % 1;
    out[i] = Math.sin(pc * TAU + index(t) * Math.sin(pm * TAU));
  }
  return out;
}

export function noise(seconds: number, seed: number): Float32Array {
  const r = rng(seed);
  const out = buffer(seconds);
  for (let i = 0; i < out.length; i++) out[i] = r() * 2 - 1;
  return out;
}

/** Biquad filter (RBJ cookbook). `freq` may vary over time. */
export function biquad(x: Float32Array, type: "lp" | "hp" | "bp", freq: (t: number) => number, q = 0.707): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const f = Math.min(SR * 0.45, Math.max(20, freq(i / SR)));
    const w = (TAU * f) / SR;
    const cs = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    let b0: number, b1: number, b2: number;
    if (type === "lp") { b0 = (1 - cs) / 2; b1 = 1 - cs; b2 = (1 - cs) / 2; }
    else if (type === "hp") { b0 = (1 + cs) / 2; b1 = -(1 + cs); b2 = (1 + cs) / 2; }
    else { b0 = al; b1 = 0; b2 = -al; }
    const a0 = 1 + al, a1 = -2 * cs, a2 = 1 - al;
    const xi = x[i]!;
    const yi = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi;
    y[i] = yi;
  }
  return y;
}

/** Multiply a signal by an envelope function of time. */
export function shape(x: Float32Array, f: (t: number) => number): Float32Array {
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i]! * f(i / SR);
  return y;
}

/** Soft clipping (tanh drive). */
export function drive(x: Float32Array, amount: number): Float32Array {
  const y = new Float32Array(x.length);
  const n = Math.tanh(amount);
  for (let i = 0; i < x.length; i++) y[i] = Math.tanh(x[i]! * amount) / n;
  return y;
}

/** Mix signals into a buffer of `seconds`, each at an offset (s) and gain. */
export function mix(seconds: number, parts: { x: Float32Array; at?: number; gain?: number }[]): Float32Array {
  const out = buffer(seconds);
  for (const p of parts) {
    const o = Math.round((p.at ?? 0) * SR);
    const g = p.gain ?? 1;
    for (let i = 0; i < p.x.length && o + i < out.length; i++) if (o + i >= 0) out[o + i]! += p.x[i]! * g;
  }
  return out;
}

/** Simple feedback delay for a sense of space. */
export function echo(x: Float32Array, delayS: number, feedback: number, wet: number, tailS = 0): Float32Array {
  const d = Math.max(1, Math.round(delayS * SR));
  const y = new Float32Array(x.length + Math.round(tailS * SR));
  const buf = new Float32Array(d);
  for (let i = 0; i < y.length; i++) {
    const xi = i < x.length ? x[i]! : 0;
    const dl = buf[i % d]!;
    buf[i % d] = xi + dl * feedback;
    y[i] = xi + dl * wet;
  }
  return y;
}

/** Peak-normalize to `peak`, add 4 ms fades at both ends (no clicks). */
export function finish(x: Float32Array, peak = 0.85): Float32Array {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  const g = m > 0 ? peak / m : 0;
  const y = new Float32Array(x.length);
  const fade = Math.round(0.004 * SR);
  for (let i = 0; i < x.length; i++) {
    const f = Math.min(1, i / fade, (x.length - 1 - i) / fade);
    y[i] = x[i]! * g * f;
  }
  return y;
}

export function wavBytes(x: Float32Array): Uint8Array {
  const n = x.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVE");
  str(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i]!)) * 32767), true);
  return new Uint8Array(buf);
}

export function writeWav(path: string, x: Float32Array): number {
  mkdirSync(dirname(path), { recursive: true });
  const bytes = wavBytes(finish(x));
  writeFileSync(path, bytes);
  return bytes.length;
}
