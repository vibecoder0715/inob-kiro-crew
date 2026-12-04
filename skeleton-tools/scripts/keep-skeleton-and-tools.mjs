#!/usr/bin/env node
// Removes the two showcase apps (dr-bonez/ and slash-it-out/) so only skeleton/ and skeleton-tools/ remain.
// Usage: node skeleton-tools/scripts/keep-skeleton-and-tools.mjs [--yes]
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { execSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..", "..");
process.chdir(root);

if (!process.argv.includes("--yes")) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question("This will permanently delete dr-bonez/ and slash-it-out/, keeping skeleton/ and skeleton-tools/. Continue? [y/N] ")).trim().toLowerCase();
  rl.close();
  if (ans !== "y" && ans !== "yes") {
    console.log("Aborted.");
    process.exit(0);
  }
}

for (const dir of ["dr-bonez", "slash-it-out"]) {
  const full = path.join(root, dir);
  if (existsSync(full)) {
    rmSync(full, { recursive: true, force: true });
    console.log(`Removed ${dir}/`);
  }
}

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
pkg.workspaces = ["skeleton/packages/*", "skeleton/tools/*", "skeleton-tools/packages/*"];
delete pkg.scripts["dev:bonez"];
delete pkg.scripts["dev:slash"];
delete pkg.scripts["validate:all"];
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

const vitestPath = path.join(root, "vitest.config.ts");
writeFileSync(
  vitestPath,
  `import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    projects: [
      "skeleton/packages/inob-core/vitest.config.ts",
      "skeleton/test/vitest.config.ts",
      "skeleton-tools/test/vitest.config.ts",
    ],
  },
});
`,
);

console.log("Updated package.json and vitest.config.ts. Running build & tests...");
execSync("npm run build && npm test && npm run validate:assets", { stdio: "inherit" });
console.log("Done! Only skeleton/ and skeleton-tools/ remain.");
