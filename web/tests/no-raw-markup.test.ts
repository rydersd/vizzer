import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test } from "vitest";

// The map page's React must draw elements, not turn strings of HTML into them.
// Rendered Markdown is the one exception, in one component.
test("the map views turn no HTML text into elements outside the Markdown component", () => {
  const folder = resolve(__dirname, "../src/views/constellation");
  const raw: string[] = [];
  let markdown = 0;
  const files = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) => /\.(tsx?|js)$/.test(name));
  expect(files).toContain("engine/canvas.js");
  for (const name of files) {
    const source = readFileSync(resolve(folder, name), "utf8");
    markdown += source.split("dangerouslySetInnerHTML").length - 1;
    for (const way of ["DOMParser", "createContextualFragment", ".innerHTML", ".outerHTML", "insertAdjacentHTML", "createElement(\"template\")"]) {
      if (source.includes(way)) raw.push(`${name}: ${way}`);
    }
  }
  // The engine writes its hover label and prerequisite tags itself, every word escaped.
  expect(raw).toEqual(["engine/canvas.js: .innerHTML"]);
  expect(markdown).toBeLessThanOrEqual(1);
});
