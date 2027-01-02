import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, minifySync, type Plugin } from "vite";

const defaultOutput = fileURLToPath(new URL("./dist", import.meta.url));
const viewEntries = {
  "agent-ops": fileURLToPath(new URL("./src/views/agent-ops/entry.tsx", import.meta.url)),
  copy: fileURLToPath(new URL("./src/views/copy/entry.tsx", import.meta.url)),
  "developer-flow": fileURLToPath(new URL("./src/views/developer-flow/entry.tsx", import.meta.url)),
  "release-guide": fileURLToPath(new URL("./src/views/release-guide/entry.tsx", import.meta.url)),
  testing: fileURLToPath(new URL("./src/views/testing/entry.tsx", import.meta.url)),
  constellation: fileURLToPath(new URL("./src/views/constellation/entry.tsx", import.meta.url)),
  "constellation-engine": fileURLToPath(new URL("./src/views/constellation/engine/bootstrap.js", import.meta.url)),
  "constellation-boot": fileURLToPath(new URL("./src/views/constellation/boot.ts", import.meta.url)),
  "hub-appearance": fileURLToPath(new URL("./src/views/hub/appearance.ts", import.meta.url)),
  radar: fileURLToPath(new URL("./src/views/radar/entry.tsx", import.meta.url)),
  "story-map": fileURLToPath(new URL("./src/views/story-map/entry.tsx", import.meta.url)),
  vision: fileURLToPath(new URL("./src/views/vision/entry.tsx", import.meta.url)),
  feedback: fileURLToPath(new URL("./src/views/feedback/entry.tsx", import.meta.url)),
};
const requestedView = process.env.VIZZER_VIEW;

if (requestedView !== undefined && !(requestedView in viewEntries)) {
  throw new Error(`unknown Vizzer React view: ${requestedView}`);
}

/** Pages that write their script into the HTML itself need one file with no imports. */
const inlined = ["constellation", "constellation-boot", "constellation-engine", "hub-appearance"].includes(requestedView ?? "");
const input = requestedView === undefined
  ? viewEntries
  : { [requestedView]: viewEntries[requestedView as keyof typeof viewEntries] };

/** ELK's worker as text, minified: the bundler does not look inside a string. */
function elkWorker(): Plugin {
  const id = "virtual:elk-worker";
  return {
    name: "vizzer-elk-worker",
    resolveId: (source) => (source === id ? `\0${id}` : null),
    load(loaded) {
      if (loaded !== `\0${id}`) return null;
      const file = fileURLToPath(new URL("./node_modules/elkjs/lib/elk-worker.min.js", import.meta.url));
      const { code } = minifySync(file, readFileSync(file, "utf8"));
      return `export default ${JSON.stringify(code)}`;
    },
  };
}

export default defineConfig({
  plugins: [elkWorker(), react(), tailwindcss()],
  build: {
    outDir: process.env.VIZZER_BUILD_OUT_DIR ?? defaultOutput,
    emptyOutDir: requestedView === "copy",
    cssCodeSplit: true,
    sourcemap: false,
    rollupOptions: {
      input,
      output: {
        format: inlined ? "iife" : "es",
        inlineDynamicImports: inlined,
        entryFileNames: "[name].js",
        chunkFileNames: "chunks/[name].js",
        assetFileNames: "[name][extname]",
      },
    },
  },
});
