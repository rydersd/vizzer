import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineConfig } from "@playwright/test";

const fixtureDir = mkdtempSync(join(tmpdir(), "vizzer-web-fixtures-"));
const fixtureScript = resolve("../scripts/render_web_fixtures.py");
const port = 4178;

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export default defineConfig({
  testDir: "./tests",
  projects: [
    { name: "vision" },
    { name: "radar" },
  ],
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
  },
  webServer: {
    command: [
      "python3",
      shellQuote(fixtureScript),
      shellQuote(fixtureDir),
      "&&",
      "python3 -m http.server",
      String(port),
      "--bind 127.0.0.1 --directory",
      shellQuote(fixtureDir),
    ].join(" "),
    url: `http://127.0.0.1:${port}/vision.html`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
