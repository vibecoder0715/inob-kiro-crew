// Asset validator: schema, folder isolation, model cross references, voice and brain hints, sizes.
// Optional diagnostic: the server already scans /objects on startup.
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { parseObjectYaml, locateYamlPath } from "@inob/core";
import { runChecks } from "./checks.js";
import { CODES, sortFindings, type Finding } from "./findings.js";
import { findObjectFolders, listFiles, scanFolder, toPosix, ScanError } from "./scan-folder.js";
import { isInside } from "./paths.js";
export interface ValidateOptions {
  /** Write manifest.json for every folder (the server does this on startup anyway). */
  fix?: boolean;
  /** Paths in findings are relative to this folder. */
  repoRoot?: string;
}
export async function validateFolder(folder: string, opts: ValidateOptions = {}): Promise<Finding[]> {
  const repoRoot = path.resolve(opts.repoRoot ?? folder);
  const rel = (p: string) => toPosix(path.relative(repoRoot, path.join(folder, p))) || p;
  const yamlFile = rel("object.yaml");
  const text = await readFile(path.join(folder, "object.yaml"), "utf8");
  const findings: Finding[] = [];
  const add = (f: Omit<Finding, "file"> & { file?: string }) => findings.push({ ...f, file: f.file ?? yamlFile });
  const parsed = parseObjectYaml(text);
  if (!parsed.ok) {
    for (const e of parsed.errors) add({ severity: "error", line: e.line ?? 0, column: e.column ?? 0, path: e.path, code: e.code, message: e.message });
    return findings;
  }
  const cfg = parsed.value;
  // Symlinks that leave the object folder.
  const files = await listFiles(folder);
  const real = await realpath(folder);
  for (const f of files.filter((x) => x.symlink)) {
    let target = "";
    try { target = await realpath(path.join(folder, f.path)); } catch { /* dangling */ }
    if (!target || !isInside(real, target)) {
      add({ severity: "error", file: rel(f.path), line: 0, column: 0, path: "", code: CODES.OUTSIDE_FOLDER, message: `${f.path} is a link that leaves the object folder` });
    }
  }
  // Fresh scan in memory (or written with --fix-manifests), then cross references against it.
  try {
    const r = await scanFolder(folder, { config: cfg, write: !!opts.fix });
    for (const f of runChecks(cfg, r.manifest, files.filter((x) => !x.symlink).map(({ path: p, size }) => ({ path: p, size })))) {
      const loc = f.path ? locateYamlPath(text, f.path) : undefined;
      add({ ...f, file: f.file === "object.yaml" ? yamlFile : f.file, line: loc?.line ?? 0, column: loc?.column ?? 0 });
    }
  } catch (e) {
    const se = e instanceof ScanError ? e : new ScanError(folder, "", String(e));
    const loc = locateYamlPath(text, "model");
    add({ severity: "error", line: loc?.line ?? 0, column: loc?.column ?? 0, path: "model", code: se.code, message: se.message });
  }
  return findings;
}
export async function validateTree(root: string, opts: ValidateOptions = {}): Promise<{ findings: Finding[]; errors: number; warnings: number; folders: string[] }> {
  const repoRoot = path.resolve(opts.repoRoot ?? root);
  const folders = await findObjectFolders(root);
  const findings: Finding[] = [];
  for (const folder of folders) findings.push(...await validateFolder(folder, { ...opts, repoRoot }));
  const sorted = sortFindings(findings);
  return {
    findings: sorted,
    errors: sorted.filter((f) => f.severity === "error").length,
    warnings: sorted.filter((f) => f.severity === "warning").length,
    folders,
  };
}
