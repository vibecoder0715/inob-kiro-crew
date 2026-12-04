import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "skeleton/packages/inob-core/vitest.config.ts",
      "skeleton/test/vitest.config.ts",
      "skeleton-tools/test/vitest.config.ts",
    ],
  },
});
