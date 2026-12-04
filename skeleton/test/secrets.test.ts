import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_LIMITS, MemoryRateStore, checkLimits, createHandler, createObjectRegistry,
  resolveSecret, resolveSecretPool, runBrainChain, type ChainEvent,
} from "@inob/proxy";
import { sanitizePublicConfig, parseObjectYaml } from "@inob/core";

const collect = async (gen: AsyncGenerator<ChainEvent>) => { const out: ChainEvent[] = []; for await (const e of gen) out.push(e); return out; };

describe("resolveSecret ($ENV_VAR api keys)", () => {
  it("expands $NAME from the environment and leaves plain values alone", () => {
    expect(resolveSecret("$MY_KEY", { MY_KEY: "abc123" })).toBe("abc123");
    expect(resolveSecret("$MY_KEY", {})).toBe("");
    expect(resolveSecret("plain-key", { MY_KEY: "x" })).toBe("plain-key");
    expect(resolveSecret("", {})).toBe("");
    expect(resolveSecret(undefined, {})).toBe("");
    expect(resolveSecret("$lowercase", { lowercase: "x" })).toBe("$lowercase");
  });

  it("a cloud entry whose variable is unset is skipped with no_api_key", async () => {
    delete process.env["INOB_TEST_MISSING_KEY"];
    const events = await collect(runBrainChain(
      [{ provider: "gemini", model: "gemini-2.5-flash-lite", api_key: "$INOB_TEST_MISSING_KEY" }],
      [{ role: "user", content: "hi" }], { maxTokens: 32 },
      { fetch: async () => { throw new Error("must not be called"); }, now: () => 0, cooldown: new Map() }, new AbortController().signal,
    ));
    expect(events[0]).toMatchObject({ kind: "skip", attempt: { code: "no_api_key" } });
    expect(events.at(-1)).toMatchObject({ kind: "error", code: "no_api_key" });
  });

  it("the resolved key is sent upstream but never appears in events", async () => {
    process.env["INOB_TEST_KEY"] = "sk-test-secret-987654";
    let auth = "";
    const events = await collect(runBrainChain(
      [{ provider: "openai", model: "gpt-x", api_key: "$INOB_TEST_KEY" }],
      [{ role: "user", content: "hi" }], { maxTokens: 32 },
      {
        fetch: async (_url, init) => {
          auth = String((init?.headers as Record<string, string> | undefined)?.["authorization"] ?? (init?.headers as Record<string, string> | undefined)?.["Authorization"] ?? "");
          return new Response(JSON.stringify({ error: { message: "bad key sk-test-secret-987654" } }), { status: 401 });
        },
        now: () => 0, cooldown: new Map(),
      }, new AbortController().signal,
    ));
    delete process.env["INOB_TEST_KEY"];
    expect(auth).toContain("sk-test-secret-987654");
    expect(JSON.stringify(events)).not.toContain("sk-test-secret-987654");
    expect(events.at(-1)).toMatchObject({ kind: "error", code: "auth_error" });
  });

  it("public configs never carry api_key values", () => {
    const r = parseObjectYaml(`name: T\nmodel: m.glb\nbrain:\n  - provider: gemini\n    model: g\n    api_key: "$GEMINI_API_KEY"\n`);
    expect(r.ok).toBe(true);
    if (r.ok) expect(JSON.stringify(sanitizePublicConfig(r.value))).not.toContain("GEMINI_API_KEY");
  });

  it("rotates cleanly across GEMINI_API_KEY / api_key_2..5 on quota (429) without leaking keys", async () => {
    const prev = { ...process.env };
    delete process.env["GEMINI_API_KEY"];
    process.env["api_key"] = "AIza-first-quota-key-1111";
    process.env["api_key_2"] = "AIza-second-working-key-2222";
    const pool = resolveSecretPool("$GEMINI_API_KEY", process.env, "gemini");
    expect(pool).toEqual(["AIza-first-quota-key-1111", "AIza-second-working-key-2222"]);

    const seenKeys: string[] = [];
    const sse = 'data: {"candidates":[{"content":{"parts":[{"text":"Hello from key 2!"}]}}]}\n\n';
    const events = await collect(runBrainChain(
      [
        { provider: "ollama", model: "qwen3:8b" },
        { provider: "gemini", model: "gemini-2.5-flash-lite", api_key: "$GEMINI_API_KEY" },
      ],
      [{ role: "user", content: "hi" }],
      { maxTokens: 64, skipLocal: true },
      {
        fetch: async (_url, init) => {
          const k = String((init?.headers as Record<string, string>)?.["x-goog-api-key"] ?? "");
          seenKeys.push(k);
          if (k === "AIza-first-quota-key-1111") {
            return new Response(JSON.stringify({ error: { message: "Quota exceeded for AIza-first-quota-key-1111" } }), { status: 429 });
          }
          return new Response(sse, { status: 200, headers: { "content-type": "text/event-stream" } });
        },
        now: () => 1000,
        cooldown: new Map(),
      },
      new AbortController().signal,
    ));

    for (const k of ["api_key", "api_key_2"]) { if (prev[k] !== undefined) process.env[k] = prev[k]; else delete process.env[k]; }
    if (prev["GEMINI_API_KEY"] !== undefined) process.env["GEMINI_API_KEY"] = prev["GEMINI_API_KEY"];

    expect(seenKeys).toEqual(["AIza-first-quota-key-1111", "AIza-second-working-key-2222"]);
    expect(events.some((e) => e.kind === "delta" && e.text.includes("Hello from key 2!"))).toBe(true);
    expect(events.at(-1)).toMatchObject({ kind: "done", provider: "gemini", model: "gemini-2.5-flash-lite" });
    expect(JSON.stringify(events)).not.toContain("AIza-first-quota-key-1111");
    expect(JSON.stringify(events)).not.toContain("AIza-second-working-key-2222");
  });

  it("enforces 100 req/user/day strictly on /llm while exempting asset GET requests", async () => {
    expect(DEFAULT_LIMITS.daily).toBe(100);
    const store = new MemoryRateStore(() => Date.parse("2026-12-04T12:00:00Z"));
    const limits = { perMinute: 500, daily: 100 };
    for (let i = 0; i < 100; i++) {
      expect(await checkLimits(store, "1.1.1.1", limits)).toEqual({ ok: true });
    }
    expect(await checkLimits(store, "1.1.1.1", limits)).toEqual({ ok: false, kind: "daily_cap" });
    // Different user IP still has its own independent 100/day allowance
    expect(await checkLimits(store, "2.2.2.2", limits)).toEqual({ ok: true });

    const dir = mkdtempSync(path.join(os.tmpdir(), "inob-rl-"));
    try {
      writeFileSync(path.join(dir, "sample.txt"), "ok");
      const registry = createObjectRegistry({ objectsDir: dir, writeManifest: false });
      await registry.ready();
      const handler = createHandler({ registry, store, limits: { perMinute: 500, daily: 100 } });
      for (let i = 0; i < 120; i++) {
        const res = await handler({ method: "GET", path: "/objects", headers: {}, body: new Uint8Array(), ip: "1.1.1.1" });
        expect(res.status).toBe(200);
      }
      registry.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
