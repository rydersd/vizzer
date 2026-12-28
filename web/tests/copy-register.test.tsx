/** Where a kind or category came from. Story: interface-copy-register.md */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { CopyView } from "../src/views/copy/copy";
import type { CopyEntry } from "../src/views/copy/copy-table-model";

const entry = (source: "set" | "comment" | "rule" | "default"): CopyEntry => ({
  key: "Dry", text: "Dry", kind: "warning", category: "Wet", owner: null, rule: "", storyChanged: false,
  catalog: "pad", note: "Button.", alsoIn: [], languages: { en: { text: "Dry", state: "translated" } }, missing: [],
  sources: { kind: source, category: source, owner: "default", rule: "default" },
});
const page = (source: Parameters<typeof entry>[0]) => renderToStaticMarkup(
  <CopyView available entries={[entry(source)]} stories={{}} catalogs={[{ id: "pad", title: "iPad", path: "P" }]} />,
);

test("a_kind_that_came_from_a_rule_says_so", () => {
  expect(page("rule")).toContain("by rule");
  for (const source of ["set", "comment", "default"] as const) expect(page(source)).not.toContain("by rule");
});
