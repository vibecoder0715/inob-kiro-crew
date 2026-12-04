// Load local .env secrets when not running in cloud-injected env, plus cloud-mode detection.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

/** Populate unset environment variables from a local .env file (cwd or ancestor folders). Never overwrites existing env vars. */
export function loadEnvFile(startDir = process.cwd(), env: Record<string, string | undefined> = process.env): string | null {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 4; i++) {
    const candidate = path.join(dir, ".env");
    if (existsSync(candidate)) {
      const raw = readFileSync(candidate, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const s = line.trim();
        if (!s || s.startsWith("#")) continue;
        const eq = s.indexOf("=");
        if (eq <= 0) continue;
        const key = s.slice(0, eq).trim();
        let val = s.slice(eq + 1).trim();
        if ((val.startsWith("\"") && val.endsWith("\"")) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (key && !(env[key] ?? "").trim()) env[key] = val;
      }
      return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

/** True when deployed in a cloud container (Render or explicit INOB_CLOUD=1), so local 127.0.0.1 services are skipped cleanly. */
export function isCloudMode(env: Record<string, string | undefined> = process.env): boolean {
  return env["RENDER"] === "true" || env["INOB_CLOUD"] === "1" || env["INOB_CLOUD"] === "true";
}
