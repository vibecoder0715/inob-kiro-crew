#!/usr/bin/env node
// inob-scan [objectsDir] [--check]: scan /objects and print what the server will load.
// Optional: the server scans automatically on startup.
import path from "node:path";
import { scanObjectsDir, scanFolder, findObjectFolders } from "./scan-folder.js";
const args = process.argv.slice(2);
const dir = path.resolve(args.find((a) => !a.startsWith("--")) ?? "objects");
if (args.includes("--check")) {
  let bad = 0;
  for (const folder of await findObjectFolders(dir)) {
    try {
      const r = await scanFolder(folder, { check: true });
      if (r.status !== "ok") bad++;
      console.log(`${r.status.padEnd(8)} ${path.relative(process.cwd(), folder)}`);
    } catch (e) { bad++; console.log(`error    ${path.relative(process.cwd(), folder)}: ${(e as Error).message}`); }
  }
  process.exit(bad ? 1 : 0);
}
const r = await scanObjectsDir(dir, { log: (s) => console.log(s) });
console.log(`${r.objects.length} object(s) in ${dir}; ${r.errors.length} error(s)${r.skipped.length ? `; skipped: ${r.skipped.join(", ")}` : ""}`);
process.exit(r.errors.length ? 1 : 0);
