#!/usr/bin/env node
// Removes dr-bonez/, slash-it-out/, AND skeleton-tools/ so ONLY the lean core skeleton/ remains.
// Usage: node skeleton-tools/scripts/keep-skeleton-only.mjs [--yes]
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { execSync } from "node:child_process";

const root = path.resolve(import.meta.dirname, "..", "..");
process.chdir(root);

if (!process.argv.includes("--yes")) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question("This will permanently delete dr-bonez/, slash-it-out/, AND skeleton-tools/, leaving only skeleton/. Continue? [y/N] ")).trim().toLowerCase();
  rl.close();
  if (ans !== "y" && ans !== "yes") {
    console.log("Aborted.");
    process.exit(0);
  }
}

const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
pkg.workspaces = ["skeleton/packages/*", "skeleton/tools/*"];
delete pkg.scripts["dev:bonez"];
delete pkg.scripts["dev:slash"];
delete pkg.scripts["validate:all"];
delete pkg.scripts["new:object"];
delete pkg.scripts["check:boundaries"];
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");

const tsPath = path.join(root, "tsconfig.json");
writeFileSync(
  tsPath,
  JSON.stringify(
    {
      files: [],
      references: [
        { path: "skeleton/packages/inob-core" },
        { path: "skeleton/packages/inob-adapters" },
        { path: "skeleton/packages/inob-proxy" },
        { path: "skeleton/packages/inob-runtime" },
        { path: "skeleton/tools/inob-scan" },
      ],
    },
    null,
    2,
  ) + "\n",
);

const vitestPath = path.join(root, "vitest.config.ts");
writeFileSync(
  vitestPath,
  `import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    projects: [
      "skeleton/packages/inob-core/vitest.config.ts",
      "skeleton/test/vitest.config.ts",
    ],
  },
});
`,
);

for (const dir of ["dr-bonez", "slash-it-out", "skeleton-tools"]) {
  const full = path.join(root, dir);
  if (existsSync(full)) {
    rmSync(full, { recursive: true, force: true });
    console.log(`Removed ${dir}/`);
  }
}

console.log("Updated root manifests. Running build & core tests...");
execSync("npm run build && npm test && npm run validate:assets", { stdio: "inherit" });
console.log("Done! Only core skeleton/ remains.");
