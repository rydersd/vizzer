import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { defineConfig } from "@playwright/test";

const fixtureDir = mkdtempSync(join(tmpdir(), "vizzer-web-fixtures-"));
// The runner and every worker load this file, so each removes the folder it made.
process.on("exit", () => rmSync(fixtureDir, { recursive: true, force: true }));
const fixtureScript = resolve("../scripts/render_web_fixtures.py");
const port = Number(process.env.VIZZER_WEB_PORT ?? 4178); // two checkouts can test at once

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'"'"'`)}'`;
}

export default defineConfig({
  testDir: "./tests",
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
    url: `http://127.0.0.1:${port}/release-guide.html`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
