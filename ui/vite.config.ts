import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export const HOST_MODULES = [
  "react",
  "react-dom",
  "react/jsx-runtime",
  "lucide-react",
  "@tanstack/react-query",
  "@kirocrew/app-sdk",
  "@kirocrew/app-sdk/ui",
];

export default defineConfig({
  plugins: [react()],
  build: {
    lib: {
      entry: "src/App.tsx",
      formats: ["es"],
      fileName: () => "index.mjs",
    },
    outDir: "dist",
    emptyOutDir: true,
    minify: false,
    sourcemap: false,
    rollupOptions: {
      external: HOST_MODULES,
    },
  },
});
