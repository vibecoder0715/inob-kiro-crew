/** Per-sentence voice switch, e.g. a sad reference clip for a sad line. Paths are inside the object folder. */
export interface VoiceOverride {
  refAudio?: string | undefined;
  refText?: string | undefined;
  voiceId?: string | undefined;
  textLang?: string | undefined;
}
export interface SpeakOptions {
  onStart?(): void;
  /** Word boundary (Web Speech), used for boundary lip sync when there is no audio node. */
  onBoundary?(charIndex: number): void;
  onEnd?(): void;
  onError?(e: unknown): void;
  /** Audio node carrying the voice, for volume lip sync (null when the adapter has none). */
  onAudioNode?(n: AudioNode | null): void;
  voiceOverride?: VoiceOverride | undefined;
}
export interface TtsAdapter {
  readonly name: string;
  /** How long the chain waits for this adapter to start before trying the next one. */
  readonly startTimeoutMs?: number;
  isAvailable(): boolean;
  /** Resolves when the sentence finished playing; rejects on failure. */
  speak(text: string, opts: SpeakOptions, signal?: AbortSignal): Promise<void>;
  /** Start synthesizing ahead of time so speak() of the same text starts with no gap. */
  prefetch?(text: string, override?: VoiceOverride): void;
  stop(): void;
  pause?(): void;
  resume?(): void;
}
export interface TtsChain {
  /** Speak one sentence through the chain. displayOnly: every adapter failed, show the subtitle only. */
  speakSentence(text: string, opts: SpeakOptions, signal?: AbortSignal): Promise<{ displayOnly: boolean; adapter?: string }>;
  /** Synthesize a later sentence while the current one plays. */
  prefetch(text: string, override?: VoiceOverride): void;
  stop(): void;
  pause(): void;
  resume(): void;
  readonly adapters: readonly string[];
}
