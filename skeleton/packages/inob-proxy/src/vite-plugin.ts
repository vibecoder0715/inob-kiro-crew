// Vite plugin: the object host + /api/llm + /api/tts inside Vite's own dev and preview servers,
// so `vite` (npm run dev) is the only process. Objects are rescanned when /objects changes and
// the page gets an "inob:objects-changed" HMR event.
//   import { inobServerPlugin } from "@inob/proxy/vite";
//   export default defineConfig({ plugins: [inobServerPlugin({ objectsDir: "../objects" })] });
import path from "node:path";
import type { Plugin, ViteDevServer, PreviewServer } from "vite";
import { createInobServer, type InobServer, type InobServerOptions } from "./server.js";
export type InobPluginOptions = Omit<InobServerOptions, "objectsDir"> & {
  /** Folder that holds one subfolder per object. Relative paths resolve from the Vite root. */
  objectsDir: string;
};
export function inobServerPlugin(o: InobPluginOptions): Plugin {
  const start = async (root: string, watchFiles: boolean, onChange?: () => void): Promise<InobServer> => {
    const objectsDir = path.resolve(root, o.objectsDir);
    const server = await createInobServer({ ...o, objectsDir, watch: o.watch ?? watchFiles });
    if (onChange) server.registry.onChange(onChange);
    return server;
  };
  return {
    name: "inob-server",
    async configureServer(vite: ViteDevServer) {
      const s = await start(vite.config.root, true, () => vite.ws.send({ type: "custom", event: "inob:objects-changed", data: { count: s.registry.listPublicObjects().length } }));
      vite.middlewares.use(s.middleware);
      vite.httpServer?.once("close", () => s.close());
      // /objects is outside the Vite root: tell Vite not to reload the page for manifest writes there.
      vite.watcher.unwatch(path.join(s.registry.objectsDir, "**"));
    },
    async configurePreviewServer(preview: PreviewServer) {
      const s = await start(preview.config.root, false);
      preview.middlewares.use(s.middleware);
      preview.httpServer?.once("close", () => s.close());
    },
  };
}
export default inobServerPlugin;
