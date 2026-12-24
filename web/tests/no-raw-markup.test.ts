import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test } from "vitest";

// The map page's React must draw elements, not turn strings of HTML into them.
// Rendered Markdown is the one exception, in one component.
test("the map views turn no HTML text into elements outside the Markdown component", () => {
  const folder = resolve(__dirname, "../src/views/constellation");
  const raw: string[] = [];
  let markdown = 0;
  for (const name of readdirSync(folder)) {
    const source = readFileSync(resolve(folder, name), "utf8");
    markdown += source.split("dangerouslySetInnerHTML").length - 1;
    for (const way of ["DOMParser", "createContextualFragment", ".innerHTML", ".outerHTML", "insertAdjacentHTML", "createElement(\"template\")"]) {
      if (source.includes(way)) raw.push(`${name}: ${way}`);
    }
  }
  expect(raw).toEqual([]);
  expect(markdown).toBeLessThanOrEqual(1);
});
