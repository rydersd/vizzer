import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(
  process.env.VIZZER_BUILD_OUT_DIR ?? resolve(webRoot, "dist"),
);
const vite = resolve(webRoot, "node_modules", "vite", "bin", "vite.js");

await rm(outputDir, { force: true, recursive: true });

for (const view of ["copy", "agent-ops", "developer-flow", "radar", "vision", "story-map", "release-guide", "testing", "feedback", "constellation-boot", "constellation", "constellation-engine", "hub-appearance"]) {
  const result = spawnSync(process.execPath, [vite, "build"], {
    cwd: webRoot,
    env: { ...process.env, VIZZER_VIEW: view },
    stdio: "inherit",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
