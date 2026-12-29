/** Several catalogs and languages. Story: interface-copy-many-catalogs.md */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { CopyView } from "../src/views/copy/copy";
import { createCopyTable, type CopyEntry } from "../src/views/copy/copy-table-model";

function entry(index: number, change: Partial<CopyEntry> = {}): CopyEntry {
  return {
    key: `Key ${index}`, text: `Text ${index}`, kind: "label", category: `Panel ${index % 40}`,
    owner: null, rule: "", storyChanged: false, catalog: index % 2 ? "mac" : "pad", note: "Panel: button.",
    alsoIn: [], languages: { en: { text: `Text ${index}`, state: "translated" } }, missing: ["de"], ...change,
  };
}

const catalogs = [{ id: "mac", title: "Mac", path: "Mac.xcstrings" }, { id: "pad", title: "iPad", path: "Pad.xcstrings" }];
const keys = (entries: CopyEntry[], filters = {}) => createCopyTable(entries, filters).getRowModel().rows
  .flatMap((group) => group.subRows.map((row) => `${row.original.catalog}/${row.original.key}`));

test("the_same_key_in_two_catalogs_keeps_both_rows", () => {
  const both = [entry(1, { key: "Back" }), entry(2, { key: "Back" })];
  expect(keys(both).sort()).toEqual(["mac/Back", "pad/Back"]);
  expect(keys(both, { catalog: "mac" })).toEqual(["mac/Back"]);
});

test("filters_to_entries_missing_a_language", () => {
  const done = entry(1, { missing: [] });
  expect(keys([done, entry(2)], { missing: "de" })).toEqual(["pad/Key 2"]);
});

test("search_finds_translations_notes_and_keys", () => {
  const free = entry(1, {
    key: "pie.free", note: "Style pie.",
    languages: { en: { text: "Free", state: "translated" }, de: { text: "Frei", state: "translated" } },
  });
  for (const keyword of ["frei", "style pie", "pie.free"]) {
    expect(keys([free, entry(2)], { keyword })).toEqual(["mac/pie.free"]);
  }
});

test("four_thousand_entries_render_one_bounded_page", () => {
  const entries = Array.from({ length: 4000 }, (_, index) => entry(index));
  const html = renderToStaticMarkup(
    <CopyView available entries={entries} stories={{}} catalogs={catalogs} languages={["de"]} sourceLanguage="en"
      gitRef={{ name: "origin/main", commit: "7c1d010a6fffffffffffffffffffffffffffffff", date: "2026-12-28T10:00:00Z" }} />,
  );
  expect(html.match(/data-copy-entry/g)?.length).toBe(50);
  expect(html).toContain("4,000");
  expect(html).toContain("7c1d010a6");
  expect(html).toContain("origin/main");
});

test("the_catalog_state_is_never_called_approved", () => {
  const html = renderToStaticMarkup(
    <CopyView available entries={[entry(1)]} stories={{}} catalogs={catalogs} languages={["de"]} sourceLanguage="en" />,
  );
  expect(html).toContain("Missing");
  expect(html.toLowerCase()).not.toContain("approved");
});

test("every_source_plural_form_is_shown", () => {
  const plural = entry(1, {
    text: "%lld images", variants: ["one", "other"],
    languages: { en: { text: "%lld images", state: "translated", forms: {
      one: { text: "%lld image", state: "translated" }, other: { text: "%lld images", state: "translated" },
    } } },
  });
  const html = renderToStaticMarkup(
    <CopyView available entries={[plural]} stories={{}} catalogs={catalogs} languages={["de"]} sourceLanguage="en" />,
  );
  expect(html).toContain("number</span> image<");
  expect(html).toContain("number</span> images<");
});

test("filtering_four_thousand_entries_leaves_room_in_sixty_milliseconds", () => {
  const entries = Array.from({ length: 4000 }, (_, index) => entry(index));
  const filters = ["", "t", "te", "tex", "text 3", "zzz", "text 39", "", "text"].map((keyword) => ({ keyword }));
  keys(entries, filters[0]);
  const best = filters.map((filter) => Math.min(...[1, 2, 3].map(() => {
    const start = performance.now();
    createCopyTable(entries, filter).getRowModel();
    return performance.now() - start;
  })));
  expect(Math.max(...best)).toBeLessThan(30); // best of three each, so a busy machine does not decide it
});
