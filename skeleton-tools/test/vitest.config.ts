import path from "node:path";
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { name: "skeleton-tools", include: ["*.test.ts"], setupFiles: [path.resolve(import.meta.dirname, "../../skeleton/test/setup.ts")] },
});
