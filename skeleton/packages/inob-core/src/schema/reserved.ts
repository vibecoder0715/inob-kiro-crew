// Shared name rules for object.yaml.
export const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const TAG_RE = /^[a-z0-9][a-z0-9-]{0,31}$/;
export const SOUND_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/;
export const EVENT_NAME_RE = /^[a-z][a-z0-9_.]{0,63}$/;
/** Providers that run on the user's machine and need no API key. */
export const LOCAL_PROVIDERS = new Set(["ollama", "lmstudio", "llamacpp", "koboldcpp", "oobabooga", "vllm"]);
/** Voice providers. `none` is silent, `webspeech` runs in the browser, the rest go through the server. */
export const VOICE_PROVIDERS = ["none", "webspeech", "gpt-sovits", "kokoro", "alltalk", "elevenlabs", "openai"] as const;
export type VoiceProvider = (typeof VOICE_PROVIDERS)[number];
/** Top-level keys from the old YAML rules engine. App logic now lives in TypeScript. */
export const REMOVED_KEYS: Readonly<Record<string, string>> = {
  on: "event handlers moved to TypeScript: rt.on(\"click\", ...) in your app",
  when: "guards moved to TypeScript: plain if/else in your app",
  state: "state moved to TypeScript: keep HP, scores, and flags in your app",
  timers: "timers moved to TypeScript: setInterval in your app",
  decide: "intent questions moved to TypeScript (or let the AI handle the text)",
  decider: "the YAML decider was removed",
  replies: "canned replies moved to TypeScript: obj.say(\"...\") on ai_failed",
  barks: "barks moved to TypeScript: obj.say(\"...\")",
  fanout: "automatic others.* fan-out was removed: use rt.broadcast() or obj.addContext()",
};
