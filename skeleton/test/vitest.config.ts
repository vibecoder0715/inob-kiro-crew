import { defineConfig } from "vitest/config";
// Skeleton integration tests: they import the built packages by name (npm test builds first).
export default defineConfig({
  test: { name: "skeleton", include: ["*.test.ts"], setupFiles: ["./setup.ts"] },
});
