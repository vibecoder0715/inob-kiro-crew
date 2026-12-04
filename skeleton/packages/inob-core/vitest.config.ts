import { defineConfig } from "vitest/config";
export default defineConfig({
  test: { name: "inob-core", include: ["test/**/*.test.ts"], setupFiles: ["../../test/setup.ts"] },
});
