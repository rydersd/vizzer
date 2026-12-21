import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const defaultOutput = fileURLToPath(new URL("./dist", import.meta.url));
const viewEntries = {
  "agent-ops": fileURLToPath(new URL("./src/views/agent-ops/entry.tsx", import.meta.url)),
  copy: fileURLToPath(new URL("./src/views/copy/entry.tsx", import.meta.url)),
  vision: fileURLToPath(new URL("./src/views/vision/entry.tsx", import.meta.url)),
};
const requestedView = process.env.VIZZER_VIEW;

if (requestedView !== undefined && !(requestedView in viewEntries)) {
  throw new Error(`unknown Vizzer React view: ${requestedView}`);
}

const input = requestedView === undefined
  ? viewEntries
  : { [requestedView]: viewEntries[requestedView as keyof typeof viewEntries] };

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: process.env.VIZZER_BUILD_OUT_DIR ?? defaultOutput,
    // The first view starts a clean aggregate output directory; later views
    // append their own bundles for sync-bundles.mjs.
    emptyOutDir: requestedView === "agent-ops",
    cssCodeSplit: true,
    sourcemap: false,
    rollupOptions: {
      input,
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name].js",
        assetFileNames: "[name][extname]",
      },
    },
  },
});
