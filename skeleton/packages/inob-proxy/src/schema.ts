// Request bodies. Strict: unknown fields are rejected, so a browser can never send a key, a URL,
// or a provider. Those come only from object.yaml on the server.
import { z } from "zod";
const relPath = z.string().min(1).max(200);
export const LlmBody = z.object({
  objectId: z.string().min(1).max(64),
  messages: z.array(z.object({ role: z.enum(["system", "user", "assistant"]), content: z.string() }).strict()).min(1).max(128),
  max_tokens: z.number().int().min(16).max(4096).optional(),
  brainOverride: z.object({
    entries: z.array(z.number().int().min(0).max(31)).min(1).max(32).optional(),
    temperature: z.number().min(0).max(2).optional(),
    think: z.boolean().optional(),
  }).strict().optional(),
}).strict();
export type LlmBodyT = z.infer<typeof LlmBody>;
export const TtsBody = z.object({
  objectId: z.string().min(1).max(64),
  text: z.string().min(1).max(1000),
  voiceOverride: z.object({
    refAudio: relPath.optional(),
    refText: z.string().min(1).max(1000).optional(),
    voiceId: z.string().min(1).max(120).optional(),
    textLang: z.string().min(1).max(16).optional(),
  }).strict().optional(),
}).strict();
export type TtsBodyT = z.infer<typeof TtsBody>;
export const MAX_MESSAGE_CHARS = 48_000;
export const MAX_BODY_BYTES = 256 * 1024;
