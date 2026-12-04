#!/usr/bin/env node
// Package boundary check. Plain Node, no build step. Exit 1 on any violation.
//   node skeleton-tools/scripts/check-boundaries.mjs [root]
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SKIP = new Set(["node_modules", "dist", "fixtures", ".git", "coverage", "skills", "blender", "cache", "test-results"]);
const EXT = /\.(ts|tsx|js|mjs)$/;
const IMPORT_RE = /(?:^|[^\w.])(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|(?:^|[^\w.])import\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
const NODE_BUILTIN = /^(node:|fs$|fs\/|path$|crypto$|os$|url$|child_process$|stream$|buffer$|http$|https$|zlib$)/;
const DOM_GLOBAL = /\b(window|document|navigator|HTMLElement|localStorage|requestAnimationFrame)\b/;
const CORE_TIME = /\b(setTimeout|setInterval|requestAnimationFrame|Date\.now|performance\.now|Math\.random)\b/;

// Apps built on the skeleton (workspace folders at the repo root).
export const APPS = ["dr-bonez", "slash-it-out", "project-1", "project-2"];
const APP_RE = new RegExp(`^(${APPS.join("|")})/`);
const APP_SPEC_RE = new RegExp(`(^|/)(${APPS.join("|")}|project-[^/]+)(/|$)`);

// Allowed @inob edges between skeleton & skeleton-tools packages.
const EDGES = {
  "inob-core": [],
  "inob-adapters": ["@inob/core"],
  "inob-proxy": ["@inob/core", "@inob/adapters/llm", "@inob/scan"],
  "inob-runtime": ["@inob/core", "@inob/adapters/render", "@inob/adapters/tts", "@inob/proxy/client"],
  "inob-scan": ["@inob/core"],
  "inob-tools": ["@inob/core", "@inob/adapters", "@inob/runtime"],
};

export function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith(".")) continue;
    const p = path.join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (EXT.test(name) && !name.endsWith(".d.ts")) yield p;
  }
}

export function importsOf(text) {
  const out = [];
  text.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*(\/\/|\*)/.test(line)) return;
    IMPORT_RE.lastIndex = 0;
    let m;
    while ((m = IMPORT_RE.exec(line))) out.push({ spec: m[1] ?? m[2] ?? m[3], line: i + 1 });
  });
  return out;
}

const stripComments = (l) => l.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "").replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');

/** Pure check over a list of { file (posix, repo-relative), text }. Returns violations. */
export function checkFiles(files) {
  const v = [];
  const report = (file, line, msg) => v.push(`${file}:${line} ${msg}`);
  for (const { file, text } of files) {
    const pkg = /(?:skeleton|skeleton-tools)\/(?:packages|tools)\/([^/]+)\/src\//.exec(file)?.[1];
    const project = APP_RE.exec(file)?.[1];
    const inSkeleton = file.startsWith("skeleton/");
    const inTools = file.startsWith("skeleton-tools/");
    const appSource = !!project && /^[^/]+\/src\//.test(file);
    for (const { spec, line } of importsOf(text)) {
      if ((inSkeleton || inTools) && APP_SPEC_RE.test(spec)) report(file, line, `${spec} -> skeleton/tools must not import from projects (2.1)`);
      if (inSkeleton && (spec.startsWith("@inob/tools") || /skeleton-tools/.test(spec))) report(file, line, `${spec} -> core skeleton must stay independent of skeleton-tools`);
      if (project && (/^(\.\.\/)+(?:skeleton|skeleton-tools\/packages)\//.test(spec) || /(?:skeleton|skeleton-tools)\/(?:packages|tools)/.test(spec))) report(file, line, `${spec} -> projects import skeleton/tools code only through package names (2.2)`);
      if (appSource && /^(three|pixi\.js)(\/|$)/.test(spec)) report(file, line, `${spec} -> apps render through @inob/adapters/render, never three / pixi.js directly`);
      if (spec.startsWith("@inob/") && /\/(src|dist)\//.test(spec)) report(file, line, `${spec} -> deep import; use a package export (2.2)`);
      if (!pkg || !(pkg in EDGES)) continue;
      if (spec.startsWith("@inob/")) {
        const ok = EDGES[pkg].some((a) => spec === a || spec.startsWith(a + "/"));
        if (!ok) report(file, line, `${spec} -> illegal edge from ${pkg} (2.7)`);
      }
      if (pkg === "inob-core" && /^(three|pixi\.js)/.test(spec)) report(file, line, `${spec} -> core must not import rendering libraries (2.3)`);
      if (pkg === "inob-core" && NODE_BUILTIN.test(spec)) report(file, line, `${spec} -> core must not import Node built-ins (2.3)`);
      if (/inob-proxy\/src\/(client|types)\.ts$/.test(file) && (NODE_BUILTIN.test(spec) || /^\.\/(handler|dev-server|server|node-adapter|vite-plugin|object-registry|brain-chain|tts-upstream|rate-limiter|cors|schema)/.test(spec) || spec.startsWith("@inob/scan") || spec === "vite")) report(file, line, `${spec} -> proxy client must stay browser-safe (2.8)`);
      if (/inob-scan\/src\/(browser|checks|sprite-core|manifest-core|hash-web|procedural|findings)\.ts$/.test(file) && NODE_BUILTIN.test(spec)) report(file, line, `${spec} -> Node built-in in @inob/scan/browser graph (2.11)`);
    }
    const lines = text.split(/\r?\n/);
    lines.forEach((raw, i) => {
      const l = stripComments(raw);
      if (pkg === "inob-core") {
        if (DOM_GLOBAL.test(l)) report(file, i + 1, `${l.match(DOM_GLOBAL)[1]} -> DOM global in core (2.3)`);
        if (CORE_TIME.test(l)) report(file, i + 1, `${l.match(CORE_TIME)[1]} -> clock/random in core; core must stay pure (98.14)`);
        if (/\beval\s*\(|new\s+Function\s*\(/.test(l)) report(file, i + 1, "eval / new Function in core (20.2)");
      }
      if (/inob-adapters\/src\/llm\//.test(file) && /\b(window|document|HTMLElement)\b/.test(l)) report(file, i + 1, "DOM global in @inob/adapters/llm (2.9)");
      if (/inob-proxy\/src\/(client|types)\.ts$/.test(file) && /process\.env/.test(l)) report(file, i + 1, "env reader in the proxy client (2.8)");
      if (/(?:inob-(?:core|adapters|runtime|tools))\/src\//.test(file) && /\bapi_key\s*:\s*["'][^"']{8,}/.test(raw)) report(file, i + 1, "hard-coded api_key in browser code (60)");
    });
  }
  return v;
}

/** Projects must depend on skeleton modules (Requirement 3). Missing project folders are skipped. */
export function checkProjects(root) {
  const v = [];
  const warn = [];
  for (const p of APPS) {
    const pj = path.join(root, p, "package.json");
    if (!existsSync(pj)) { if (!p.startsWith("project-")) warn.push(`${p}: no package.json yet, skipped`); continue; }
    const deps = { ...(JSON.parse(readFileSync(pj, "utf8")).dependencies ?? {}) };
    for (const m of ["@inob/core", "@inob/runtime", "@inob/adapters", "@inob/proxy", "@inob/scan", "@inob/tools"]) {
      if (!deps[m]) v.push(`${p}/package.json missing dependency ${m} (3.1)`);
    }
  }
  return { v, warn };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const root = path.resolve(process.argv[2] ?? ".");
  const files = [];
  for (const top of ["skeleton", "skeleton-tools", ...APPS]) {
    const d = path.join(root, top);
    if (!existsSync(d)) continue;
    for (const f of walk(d)) files.push({ file: path.relative(root, f).split(path.sep).join("/"), text: readFileSync(f, "utf8") });
  }
  const v = checkFiles(files.filter((f) => !/\/test\//.test(f.file)));
  const proj = checkProjects(root);
  for (const w of proj.warn) console.log(`warning ${w}`);
  for (const x of [...v, ...proj.v]) console.log(`error ${x}`);
  console.log(`checked ${files.length} files: ${v.length + proj.v.length} violation(s)`);
  process.exit(v.length + proj.v.length ? 1 : 0);
}
