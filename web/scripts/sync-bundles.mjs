import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = resolve(webRoot, "..");
const outputDir = resolve(
  process.env.VIZZER_BUILD_OUT_DIR ?? resolve(webRoot, "dist"),
);
const committedDir = resolve(
  process.env.VIZZER_COMMITTED_BUNDLE_DIR
    ?? resolve(repoRoot, "src/vizzer/render/web"),
);

const lockfile = JSON.parse(
  await readFile(resolve(webRoot, "package-lock.json"), "utf8"),
);
const dependencies = Object.entries(lockfile.packages)
  // Only runtime packages ship in the bundle; build tools and their
  // platform-specific binaries would make the notices differ per OS.
  .filter(([packagePath, metadata]) =>
    packagePath.includes("node_modules/") && !metadata.dev && !metadata.optional)
  .map(([packagePath, metadata]) => ({
    packagePath,
    name: packagePath.slice(packagePath.lastIndexOf("node_modules/") + 13),
    version: metadata.version,
    license: metadata.license,
  }))
  .sort((left, right) => {
    const leftKey = `${left.name}\u0000${left.version}`;
    const rightKey = `${right.name}\u0000${right.version}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });

const notices = [
  "THIRD-PARTY NOTICES FOR VIZZER REACT VIEWS",
  "",
  "Generated from the licences and licence metadata in the pinned lockfile.",
  "",
];

for (const dependency of dependencies) {
  const packageDir = resolve(webRoot, dependency.packagePath);
  let licenseFile;
  try {
    licenseFile = (await readdir(packageDir))
      .filter((entry) => /^licen[cs]e(?:\.|$)/i.test(entry))
      .sort()[0];
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const license = licenseFile === undefined
    ? `Licence declared by package metadata: ${dependency.license}`
    : (await readFile(resolve(packageDir, licenseFile), "utf8")).trim();
  notices.push(
    `===== ${dependency.name} ${dependency.version} =====`,
    "",
    license,
    "",
  );
}

await mkdir(outputDir, { recursive: true });
await writeFile(
  resolve(outputDir, "THIRD_PARTY_NOTICES.txt"),
  `${notices.join("\n")}\n`,
  "utf8",
);

if (process.env.VIZZER_SKIP_COMMITTED_SYNC !== "1") {
  await mkdir(committedDir, { recursive: true });
  for (const filename of [
    "agent-ops.js",
    "agent-ops.css",
    "copy.js",
    "copy.css",
    "developer-flow.js",
    "developer-flow.css",
    "release-guide.js",
    "release-guide.css",
    "testing.js",
    "testing.css",
    "constellation.js",
    "constellation-boot.js",
    "constellation-engine.js",
    "hub-appearance.js",
    "radar.js",
    "radar.css",
    "story-map.js",
    "story-map.css",
    "vision.js",
    "vision.css",
    "feedback.js",
    "feedback.css",
    "THIRD_PARTY_NOTICES.txt",
  ]) {
    await copyFile(resolve(outputDir, filename), resolve(committedDir, filename));
  }
}
