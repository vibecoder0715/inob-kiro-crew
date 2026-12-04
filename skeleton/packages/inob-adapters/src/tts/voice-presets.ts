// Web Speech voice presets (Requirement 47). Pure: no browser access here.
export interface VoicePresetDef { pitch: number; rate: number; nameHints: string[] }

export const VOICE_PRESET_DEFS: Readonly<Record<string, VoicePresetDef>> = {
  boy: { pitch: 1.5, rate: 1.1, nameHints: ["child", "kid", "boy"] },
  girl: { pitch: 1.6, rate: 1.1, nameHints: ["child", "kid", "girl", "female"] },
  man: { pitch: 0.9, rate: 1.0, nameHints: ["male", "man", "guy", "david", "fred"] },
  woman: { pitch: 1.2, rate: 1.0, nameHints: ["female", "woman", "samantha", "victoria", "zira"] },
  old: { pitch: 0.8, rate: 0.85, nameHints: ["male", "senior"] },
  robot: { pitch: 0.5, rate: 0.9, nameHints: ["robot", "zarvox", "trinoids"] },
};

/** Index of the best voice for a language and hints, or -1 to use the browser default (47.3). */
export function rankVoice(voices: { name: string; lang: string }[], lang: string, hints: string[]): number {
  let best = -1;
  let bestScore = -1;
  const want = lang.toLowerCase();
  voices.forEach((v, i) => {
    const vl = v.lang.toLowerCase().replace("_", "-");
    if (want && !vl.startsWith(want.slice(0, 2))) return;
    let score = vl === want ? 0.5 : 0;
    for (const h of hints) if (v.name.toLowerCase().includes(h.toLowerCase())) score += 1;
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
}

export interface ResolvedVoice { pitch: number; rate: number; lang: string; hints: string[] }

/** Merge preset defaults with explicit fallback fields from object.yaml. */
export function resolveVoice(fallback?: { preset?: string | undefined; pitch?: number | undefined; rate?: number | undefined; lang?: string | undefined; name_hint?: string | undefined }): ResolvedVoice {
  const p = (fallback?.preset && VOICE_PRESET_DEFS[fallback.preset]) || { pitch: 1, rate: 1, nameHints: [] };
  return {
    pitch: fallback?.pitch ?? p.pitch,
    rate: fallback?.rate ?? p.rate,
    lang: fallback?.lang ?? "en-US",
    hints: [...(fallback?.name_hint ? [fallback.name_hint] : []), ...p.nameHints],
  };
}
