// @inob/runtime public API.
export {
  createRuntime, DEFAULT_FEATURES,
  type Runtime, type RuntimeOptions, type StageHost, type Features, type MicOptions, type LoadResult,
} from "./runtime.js";
export { ObjectHandle, splitSentences, type AskOptions, type SayOptions, type AiResult, type Turn } from "./object-handle.js";
export { Emitter, type RuntimeEvents, type RuntimeEventName, type SpeechKind, type SpeechEndReason } from "./events.js";
export { FakeClock, systemClock, type Clock } from "./clock.js";
export { SpeechArbiter, type SpeechPriority, type SpeechJob } from "./speech-arbiter.js";
export { UtteranceTracker } from "./utterance-tracker.js";
export { HeadlessRenderer, type RenderCall } from "./headless-renderer.js";
export { startLipSync, type FrameScheduler, type LipTarget } from "./lip-sync.js";
export { htmlAudioSink, type AudioSink, type LlmTransport, type TtsFactory, type TtsContext, type ObjectSource, type RuntimeTransports } from "./transports.js";
export {
  MotionPromptBuffer, describeMotion,
  type MotionBufferOptions, type MotionSummary, type TargetedMotion, type MotionClock,
} from "./motion-buffer.js";
export type {
  SttError, SttAdapter, VadAdapter, Landmark, HandObservation, HandFrame,
  Gesture, PoseName, MotionGesture, SwipeDirection, MotionEvent,
} from "./input-types.js";
