// @inob/adapters/tts
export type { SpeakOptions, TtsAdapter, TtsChain, VoiceOverride } from "./tts-adapter.js";
export { VOICE_PRESET_DEFS, rankVoice, resolveVoice, type VoicePresetDef, type ResolvedVoice } from "./voice-presets.js";
export { WebSpeechTts, isWebSpeechTtsSupported } from "./webspeech-tts.js";
export { AudioTts, audioContext, setAudioContext, type AudioSource, type AudioCtxLike, type AudioTtsOptions } from "./audio-tts.js";
export {
  buildVoiceChain, chainOf, START_TIMEOUT_MS, SERVER_VOICES,
  type VoiceChainOptions, type ServerTtsRequest, type ServerTtsTransport,
} from "./voice-chain.js";
