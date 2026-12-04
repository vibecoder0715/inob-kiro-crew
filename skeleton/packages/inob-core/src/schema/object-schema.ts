// object.yaml schema: pure, declarative object traits. No rules, no state, no timers.
// App and game logic lives in the developer's TypeScript code.
import { z } from "zod";
import { ID_RE, TAG_RE, SOUND_NAME_RE, VOICE_PROVIDERS } from "./reserved.js";
const nonEmpty = z.string().min(1);
const timeoutMs = z.number().int().min(500).max(120_000);
// ---- brain: ordered fallback chain ----
const BrainEntry = z.object({
  provider: nonEmpty,
  model: nonEmpty,
  /** API key value. Stays on the server; never sent to the browser. Empty string = not set. */
  api_key: z.string().optional(),
  /** Custom endpoint (local server, LAN GPU box, OpenAI-compatible host). Server-side only. */
  base_url: z.string().url().optional(),
  /** false: ask the model not to reason (Ollama `think`, OpenAI-compatible `reasoning_effort`). */
  think: z.boolean().optional(),
  /** Time to the first token before the chain moves to the next entry. */
  timeout_ms: timeoutMs.optional(),
  temperature: z.number().min(0).max(2).optional(),
  max_tokens: z.number().int().min(16).max(4096).optional(),
}).strict();
export type BrainEntryConfig = z.infer<typeof BrainEntry>;
// ---- ai: optional overrides ----
const AiBlock = z.object({
  /** Default: true when `brain` has entries. false = a puppet driven only by TypeScript. */
  enabled: z.boolean().optional(),
  max_tokens: z.number().int().min(16).max(4096).optional(),
  history: z.number().int().min(0).max(50).optional(),
  temperature: z.number().min(0).max(2).optional(),
  /** Allow-lists. Omit to let the AI use everything the model has. */
  actions: z.array(nonEmpty).optional(),
  expressions: z.array(nonEmpty).optional(),
  parts: z.array(nonEmpty).optional(),
}).strict();
export type AiConfig = z.infer<typeof AiBlock>;
// ---- voice ----
export const VOICE_PRESETS = ["boy", "girl", "man", "woman", "old", "robot"] as const;
const Fallback = z.union([
  z.literal(false),
  z.object({
    preset: z.enum(VOICE_PRESETS).optional(),
    pitch: z.number().min(0).max(2).optional(),
    rate: z.number().min(0.1).max(10).optional(),
    lang: z.string().optional(),
    name_hint: z.string().optional(),
  }).strict(),
]);
const VoiceBlock = z.object({
  provider: z.enum(VOICE_PROVIDERS),
  /** Voice server URL (GPT-SoVITS, AllTalk, Kokoro-FastAPI, OpenAI-compatible TTS). Server-side only. */
  base_url: z.string().url().optional(),
  /** ElevenLabs / OpenAI key. Server-side only. */
  api_key: z.string().optional(),
  /** GPT-SoVITS reference clip, relative to the object folder. */
  ref_audio: z.string().optional(),
  /** Reference transcript: inline text, or a relative .txt file in the object folder. */
  ref_text: z.string().optional(),
  text_lang: z.string().optional(),
  prompt_lang: z.string().optional(),
  kokoro_voice: z.string().optional(),
  /** ElevenLabs voice id, OpenAI voice name, or AllTalk voice file. */
  voice_id: z.string().optional(),
  /** TTS model id (OpenAI `gpt-4o-mini-tts`, ElevenLabs `eleven_flash_v2_5`, ...). */
  model: z.string().optional(),
  speed: z.number().min(0.25).max(4).optional(),
  /** Browser voice used when the primary voice is unreachable. `false` = stay silent instead. */
  fallback: Fallback.optional(),
}).strict();
export type VoiceConfig = z.infer<typeof VoiceBlock>;
export type VoiceFallbackConfig = Exclude<VoiceConfig["fallback"], false | undefined>;
const Voice = z.union([z.literal("none"), VoiceBlock]);
const keyed = <V extends z.ZodTypeAny>(re: RegExp, v: V) =>
  z.record(z.string(), v).superRefine((obj, ctx) => {
    for (const k of Object.keys(obj)) {
      if (!re.test(k)) ctx.addIssue({ code: "custom", message: `invalid name "${k}"`, path: [k] });
    }
  });
export const ObjectSchema = z.object({
  name: z.string().min(1).max(80),
  id: z.string().regex(ID_RE, "id must be lowercase letters, digits, and dashes").optional(),
  model: nonEmpty,
  tags: z.array(z.string().regex(TAG_RE)).optional(),
  idle_action: z.string().optional(),
  /** Add hop / spin / shake / lunge / squash / idle-bob even when the model has clips. */
  procedural: z.boolean().default(false),
  /** Friendly name -> clip name in the model. */
  alias: z.record(z.string(), z.string()).optional(),
  /** Inline personality text, or a relative .md/.txt file in the object folder. */
  persona: z.string().optional(),
  brain: z.array(BrainEntry).optional(),
  ai: AiBlock.optional(),
  voice: Voice.optional(),
  sounds: keyed(SOUND_NAME_RE, z.string().regex(/\.(ogg|mp3|wav)$/i, "sound files must be .wav, .mp3, or .ogg")).optional(),
}).strict();
export type ObjectConfig = z.infer<typeof ObjectSchema>;
