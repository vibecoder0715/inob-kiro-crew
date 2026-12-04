# AI brains

An object's `brain` is an ordered list. The server tries the entries in order and uses the first
one that produces a word. Once a reply has started, it is never retried on another entry.

```yaml
brain:
  - provider: ollama
    model: qwen3:8b
    base_url: http://127.0.0.1:11434/v1   # optional: the default for ollama
    think: false                          # skip reasoning tokens
    timeout_ms: 15000                     # time to the first token before trying the next entry
  - provider: gemini
    model: gemini-2.5-flash-lite
    api_key: "AIza..."                    # stays on the server
    timeout_ms: 8000
```

## Providers

| provider | default URL | key |
|---|---|---|
| `ollama` | http://127.0.0.1:11434 (native `/api/chat`) | none |
| `lmstudio`, `llamacpp`, `vllm`, `koboldcpp`, `oobabooga` | local OpenAI-compatible ports | none |
| `openai`, `groq`, `openrouter`, `nvidia`, `deepseek`, `mistral`, `gemini-openai` | cloud, OpenAI-compatible | `api_key` |
| `gemini` (native), `anthropic` | cloud | `api_key` |

Any other OpenAI-compatible server works with any provider name plus `base_url`. A `base_url` on a
LAN address (`192.168.x.x`, `10.x`, `*.local`) counts as local: it gets the longer local timeout
and the "no reasoning" switches.

## Fast replies

- **`think: false`.** Reasoning models (Qwen3, DeepSeek-R1) otherwise think for seconds before the
  first word. inob sends it in the form each server understands: Ollama's native `think` field
  (Ollama's OpenAI endpoint ignores it, so inob uses `/api/chat`), `reasoning_effort: "none"` and
  `chat_template_kwargs.enable_thinking: false` for llama.cpp / vLLM / LM Studio, and a zero
  thinking budget for Gemini Flash.
- **`<think>` never reaches the user.** If a model writes `<think>...</think>` anyway, the server
  strips it while streaming, even when a tag is split across chunks, and the sanitizer removes any
  leftover as a safety net.
- **Warm-up.** The server loads every local Ollama model when it starts (and when `/objects`
  changes), and asks Ollama to keep it in memory for 30 minutes. A cold 8B model can take a minute
  to load. If a request does arrive while the model is loading, the server notices (Ollama
  `/api/ps`), allows up to 180 s for the first token, and the page gets an `ai_loading` event.
- **Streaming speech.** Speech starts on the first full sentence while the model is still writing.
- Keep `max_tokens` around 100–150 and the persona short. On an 8 GB GPU, a voice server and an 8B
  model compete for memory: a 4B model (for example `qwen3:4b`) stays fully on the GPU.

## When it fails

`askAI()` never invents a reply. A failure emits `ai_failed` with a code and the reason for each
entry that was tried, for example:

```
ollama/qwen3:8b: connection_refused at http://127.0.0.1:11434/v1; gemini/gemini-2.5-flash-lite: no_api_key (no api_key in object.yaml)
```

| code | meaning |
|---|---|
| `connection_refused` | nothing listens at the URL (server not started, wrong port) |
| `timeout` | no first token within `timeout_ms` |
| `rate_limit` | HTTP 429 / quota; the entry cools down for 60 s |
| `auth_error` | wrong or missing key |
| `invalid_model` | the model name does not exist (`ollama pull <model>`?) |
| `no_api_key` | cloud entry with an empty `api_key` |
| `empty_reply` | the model wrote nothing speakable (often: reasoning used up `max_tokens`) |
| `ai_disabled` / `no_brain` | `ai.enabled: false`, `features.ai: false`, or no `brain` |

Handle it in your app, for example with your own offline line:

```ts
rt.on("ai_failed", ({ objectId }) => void rt.object(objectId)!.say("My brain is offline right now."));
```

## Prompt

The system prompt holds the persona, a closed menu of tags built from what the model really has
(`[action:...]`, `[face:...]`, `[part:...]`, and `[event:...]` only when you pass `events` to
`askAI`), your `addContext()` notes, the pending camera motions, and recent history. The response
validator drops any tag that is not in the menu, so the character never plays a clip it lacks.
