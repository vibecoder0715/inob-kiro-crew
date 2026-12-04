#!/usr/bin/env node
// inob-validate [objectsDir] [--json] [--fix-manifests]: the validate:assets diagnostic.
import { existsSync } from "node:fs";
import path from "node:path";
import { validateTree } from "./validate.js";
import { formatLine } from "./findings.js";
const args = process.argv.slice(2);
const root = path.resolve(args.find((a) => !a.startsWith("--")) ?? "objects");
const json = args.includes("--json");
const fix = args.includes("--fix-manifests");
if (!existsSync(root)) {
  if (json) console.log("[]");
  else console.log(`${root} does not exist: nothing to validate (copy objects/sample/sample.yaml to objects/<name>/object.yaml)`);
  process.exit(0);
}
const { findings, errors, warnings, folders } = await validateTree(root, { fix, repoRoot: process.cwd() });
if (json) console.log(JSON.stringify(findings, null, 2));
else {
  for (const f of findings) console.log(formatLine(f));
  console.log(`${folders.length} object folder(s): ${errors} error(s), ${warnings} warning(s)`);
}
process.exit(errors > 0 ? 1 : 0);
