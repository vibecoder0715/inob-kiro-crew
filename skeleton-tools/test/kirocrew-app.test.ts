import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { startAppBackend } from "../../backend/server.mjs";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const HOST_MODULES = new Set([
  "react",
  "react-dom",
  "react/jsx-runtime",
  "lucide-react",
  "@tanstack/react-query",
  "@kirocrew/app-sdk",
  "@kirocrew/app-sdk/ui",
]);

describe("Kiro Crew App contract & backend", () => {
  it("ships a valid app.json referencing real agent, skill, icon, backend, and built UI", () => {
    const manifest = JSON.parse(readFileSync(path.join(ROOT, "app.json"), "utf8"));
    expect(manifest.name).toBe("inob-builder");
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+/);
    expect(existsSync(path.join(ROOT, manifest.iconPath))).toBe(true);
    expect(manifest.agents.every((a: string) => existsSync(path.join(ROOT, a)))).toBe(true);
    expect(manifest.skills.every((s: string) => existsSync(path.join(ROOT, s, "SKILL.md")))).toBe(true);
    expect(existsSync(path.join(ROOT, manifest.backend.entryPoint))).toBe(true);

    const uiEntry = path.join(ROOT, "ui", manifest.ui.entry);
    expect(existsSync(uiEntry)).toBe(true);
    const bundle = readFileSync(uiEntry, "utf8");
    const imports = [...bundle.matchAll(/import\s+[^'"]*?from\s*["']([^"']+)["']/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    for (const spec of imports) {
      expect(HOST_MODULES.has(spec)).toBe(true);
    }

    for (const tool of manifest.agentTools.tools) {
      expect(tool.name.startsWith("inob_builder_")).toBe(true);
    }
    expect(existsSync(path.join(ROOT, "dr-bonez"))).toBe(false);
    expect(existsSync(path.join(ROOT, "slash-it-out"))).toBe(false);
  });

  it("serves /health, /api/status, and agent-tools safely over HTTP", async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "inob-kc-"));
    try {
      mkdirSync(path.join(tmp, "skeleton", "objects", "sample"), { recursive: true });
      writeFileSync(
        path.join(tmp, "skeleton", "objects", "sample", "sample.yaml"),
        readFileSync(path.join(ROOT, "skeleton", "objects", "sample", "sample.yaml"), "utf8"),
      );

      const srv = await startAppBackend({ root: tmp, host: "127.0.0.1", port: 0 });
      const base = `http://127.0.0.1:${srv.port}`;
      try {
        const health = await fetch(`${base}/health`).then((r) => r.json() as Promise<{ status: string; app: string }>);
        expect(health).toEqual({ status: "ok", app: "inob-builder" });

        const listRes = await fetch(`${base}/api/agent-tools`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tool: "inob_builder_list_objects", arguments: { includeSample: true } }),
        }).then((r) => r.json() as Promise<{ ok: boolean; count: number; objects: { id: string }[] }>);
        expect(listRes.ok).toBe(true);
        expect(listRes.objects.some((o) => o.id === "hu-tao")).toBe(true);

        const badCreate = await fetch(`${base}/api/agent-tools`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tool: "inob_builder_create_object", arguments: { id: "sample" } }),
        });
        expect(badCreate.status).toBe(400);

        const created = await fetch(`${base}/api/agent-tools`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tool: "inob_builder_create_object", arguments: { id: "test-buddy", displayName: "Test Buddy" } }),
        });
        expect(created.status).toBe(201);
        expect(existsSync(path.join(tmp, "skeleton", "objects", "test-buddy", "object.yaml"))).toBe(true);
      } finally {
        await srv.close();
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
