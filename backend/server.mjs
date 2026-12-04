#!/usr/bin/env node
// Pure-Node HTTP backend + agentTools host for the inob Builder Kiro Crew App.
// Zero external npm dependencies so it boots reliably immediately after clone.
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const DEFAULT_ROOT = path.resolve(import.meta.dirname, "..");
const MAX_BODY_BYTES = 64 * 1024;
const OBJECT_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** Summarize top-level traits from an object.yaml or sample.yaml without third-party parsers. */
export function parseObjectSummary(yamlText, fallbackId, kind) {
  const cleanVal = (raw) => raw.replace(/\s+#.*$/, "").trim().replace(/^['"]|['"]$/g, "");
  let name = fallbackId;
  let id = fallbackId;
  let model = "";
  let idleAction = "";
  let voiceProvider = "";
  let aiEnabled = true;
  let inVoice = false;
  let inAi = false;
  let brainCount = 0;

  for (const line of yamlText.split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^[a-zA-Z0-9_]+:/.test(line)) {
      const idx = line.indexOf(":");
      const key = line.slice(0, idx).trim();
      const val = cleanVal(line.slice(idx + 1));
      inVoice = key === "voice";
      inAi = key === "ai";
      if (key === "name" && val) name = val;
      else if (key === "id" && val) id = val;
      else if (key === "model" && val) model = val;
      else if (key === "idle_action" && val) idleAction = val;
      continue;
    }
    if (inVoice && /^\s+provider:/.test(line)) {
      voiceProvider = cleanVal(line.split(":").slice(1).join(":"));
    } else if (inAi && /^\s+enabled:/.test(line)) {
      aiEnabled = cleanVal(line.split(":").slice(1).join(":")) !== "false";
    } else if (/^\s*-\s*provider:/.test(line)) {
      brainCount += 1;
    }
  }

  return {
    id,
    name,
    model: model || "(unset)",
    idleAction: idleAction || null,
    voiceProvider: voiceProvider || "none",
    aiEnabled,
    brainProviders: brainCount,
    kind,
  };
}

function scanWorkspacePackages(root) {
  const groups = [
    { rel: "skeleton/packages", kind: "skeleton" },
    { rel: "skeleton/tools", kind: "skeleton" },
    { rel: "skeleton-tools/packages", kind: "tools" },
  ];
  const out = [];
  for (const group of groups) {
    const dir = path.join(root, group.rel);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgDir = path.join(dir, entry.name);
      const pkgFile = path.join(pkgDir, "package.json");
      if (!existsSync(pkgFile)) continue;
      try {
        const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
        out.push({
          name: pkg.name ?? entry.name,
          version: pkg.version ?? "0.1.0",
          description: pkg.description ?? "",
          kind: group.kind,
          path: `${group.rel}/${entry.name}`,
          built: existsSync(path.join(pkgDir, "dist")),
        });
      } catch {
        // Skip malformed package manifests gracefully.
      }
    }
  }
  return out;
}

export function listObjects(root, { includeSample = true } = {}) {
  const objectsDir = path.join(root, "skeleton", "objects");
  const results = [];
  if (existsSync(objectsDir)) {
    for (const entry of readdirSync(objectsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name === "sample") {
        if (!includeSample) continue;
        const samplePath = path.join(objectsDir, "sample", "sample.yaml");
        if (existsSync(samplePath)) {
          results.push({
            ...parseObjectSummary(readFileSync(samplePath, "utf8"), "sample", "blueprint"),
            file: "skeleton/objects/sample/sample.yaml",
          });
        }
        continue;
      }
      const yamlPath = path.join(objectsDir, entry.name, "object.yaml");
      if (existsSync(yamlPath)) {
        results.push({
          ...parseObjectSummary(readFileSync(yamlPath, "utf8"), entry.name, "object"),
          file: `skeleton/objects/${entry.name}/object.yaml`,
        });
      }
    }
  }
  return results;
}

export function createObject(root, { id, displayName }) {
  const cleanId = typeof id === "string" ? id.trim() : "";
  if (!OBJECT_ID_RE.test(cleanId) || cleanId === "sample") {
    return {
      ok: false,
      status: 400,
      error: `id "${cleanId}" must match ${OBJECT_ID_RE.source} and not be "sample"`,
    };
  }

  const objectsRoot = path.resolve(root, "skeleton", "objects");
  const destDir = path.resolve(objectsRoot, cleanId);
  if (!destDir.startsWith(objectsRoot + path.sep)) {
    return { ok: false, status: 400, error: "invalid object path" };
  }
  if (existsSync(destDir)) {
    return { ok: false, status: 409, error: `skeleton/objects/${cleanId} already exists` };
  }

  const samplePath = path.join(objectsRoot, "sample", "sample.yaml");
  if (!existsSync(samplePath)) {
    return { ok: false, status: 500, error: "missing skeleton/objects/sample/sample.yaml" };
  }

  const cleanName = typeof displayName === "string" ? displayName.trim() : "";
  const label = cleanName || cleanId.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
  const yaml = readFileSync(samplePath, "utf8")
    .replace(/^name: .*$/m, `name: ${JSON.stringify(label)}`)
    .replace(/^id: .*$/m, `id: ${cleanId}`);

  mkdirSync(destDir, { recursive: true });
  writeFileSync(path.join(destDir, "object.yaml"), yaml, "utf8");
  return {
    ok: true,
    status: 201,
    id: cleanId,
    displayName: label,
    file: `skeleton/objects/${cleanId}/object.yaml`,
  };
}

async function runNodeScript(root, relScript, args = []) {
  const scriptPath = path.resolve(root, relScript);
  if (!existsSync(scriptPath)) {
    return { ok: false, exitCode: 1, output: `Missing script: ${relScript}` };
  }
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [scriptPath, ...args], {
      cwd: root,
      timeout: 30_000,
      windowsHide: true,
    });
    return {
      ok: true,
      exitCode: 0,
      output: `${stdout}${stderr}`.trim() || "ok",
    };
  } catch (err) {
    return {
      ok: false,
      exitCode: typeof err?.code === "number" ? err.code : 1,
      output: `${err?.stdout ?? ""}${err?.stderr ?? ""}`.trim() || String(err?.message ?? err),
    };
  }
}

export async function runCheckBoundaries(root) {
  return runNodeScript(root, "skeleton-tools/scripts/check-boundaries.mjs", [root]);
}

export async function runValidateAssets(root) {
  const binValidate = path.join("skeleton", "tools", "inob-scan", "dist", "bin-validate.js");
  if (!existsSync(path.join(root, binValidate))) {
    return {
      ok: false,
      built: false,
      exitCode: 1,
      output: "TypeScript packages are not compiled yet. Run `npm install && npm run build` inside the app root first.",
    };
  }
  const res = await runNodeScript(root, binValidate, [path.join("skeleton", "objects")]);
  return { ...res, built: true };
}

export function getWorkspaceStatus(root, appName = "inob-builder") {
  const packages = scanWorkspacePackages(root);
  const objects = listObjects(root, { includeSample: true });
  const skillsDir = path.join(root, "skills", "inob-dev", "references");
  const references = existsSync(skillsDir)
    ? readdirSync(skillsDir).filter((f) => f.endsWith(".md")).sort()
    : [];

  return {
    status: "ok",
    app: appName,
    version: "0.1.0",
    root,
    nodeVersion: process.version,
    nodeModulesPresent: existsSync(path.join(root, "node_modules")),
    distBuilt: packages.length > 0 && packages.every((p) => p.built),
    packages,
    objects,
    references,
  };
}

export async function executeAgentTool(root, tool, rawArgs = {}) {
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  switch (tool) {
    case "inob_builder_list_objects": {
      const includeSample = args.includeSample !== false;
      const objects = listObjects(root, { includeSample });
      return { status: 200, body: { ok: true, count: objects.length, objects } };
    }
    case "inob_builder_create_object": {
      const res = createObject(root, { id: args.id, displayName: args.displayName });
      const { status, ...rest } = res;
      return { status, body: rest };
    }
    case "inob_builder_check_boundaries": {
      const res = await runCheckBoundaries(root);
      return { status: 200, body: res };
    }
    case "inob_builder_validate_assets": {
      const res = await runValidateAssets(root);
      return { status: 200, body: res };
    }
    default:
      return { status: 400, body: { ok: false, error: `Unknown agent tool: ${String(tool)}` } };
  }
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Payload too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8").trim();
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

export function createAppBackend({ root = DEFAULT_ROOT, appName = process.env.KIROCREW_APP_NAME || "inob-builder" } = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const pathname = url.pathname;
    try {
      if (req.method === "GET" && pathname === "/health") {
        return sendJson(res, 200, { status: "ok", app: appName });
      }
      if (req.method === "GET" && pathname === "/api/status") {
        return sendJson(res, 200, getWorkspaceStatus(root, appName));
      }
      if (req.method === "GET" && pathname === "/api/objects") {
        const includeSample = url.searchParams.get("includeSample") !== "false";
        return sendJson(res, 200, { objects: listObjects(root, { includeSample }) });
      }
      if (req.method === "POST" && pathname === "/api/objects") {
        const body = await readJsonBody(req);
        const created = createObject(root, body);
        const { status, ...rest } = created;
        return sendJson(res, status, rest);
      }
      if (req.method === "POST" && pathname === "/api/boundaries") {
        const result = await runCheckBoundaries(root);
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/validate") {
        const result = await runValidateAssets(root);
        return sendJson(res, 200, result);
      }
      if (req.method === "POST" && pathname === "/api/agent-tools") {
        const body = await readJsonBody(req);
        const result = await executeAgentTool(root, body?.tool, body?.arguments);
        return sendJson(res, result.status, result.body);
      }
      return sendJson(res, 404, { error: "not found" });
    } catch (err) {
      const status = typeof err?.status === "number" ? err.status : 500;
      return sendJson(res, status, { error: String(err?.message ?? err) });
    }
  });
}

export async function startAppBackend({
  root = DEFAULT_ROOT,
  appName = process.env.KIROCREW_APP_NAME || "inob-builder",
  host = "127.0.0.1",
  port = Number(process.env.PORT ?? 9100),
} = {}) {
  const server = createAppBackend({ root, appName });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve());
  });
  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    port: actualPort,
    close: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isEntry) {
  const { port } = await startAppBackend();
  console.log(`inob-builder backend listening on http://127.0.0.1:${port}`);
}
