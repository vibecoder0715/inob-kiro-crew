// @inob/adapters/stt
export { Listeners, sttError, type SttAdapter, type SttError, type VadAdapter } from "./stt-adapter.js";
export { WebSpeechStt, isWebSpeechSttSupported } from "./webspeech-stt.js";
export { createSileroVad, type VadWebModule } from "./silero-vad.js";
export { VadSegmentStt, HttpWhisperStt, httpWhisperTranscriber, encodeWav, type Transcriber, type HttpWhisperOptions } from "./whisper-stt.js";
