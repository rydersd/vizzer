/**
 * Interface-copy table acceptance.
 *
 * Story: product-spec/stories/interface-copy-inventory.md. The table model is
 * deliberately DOM-free so filtering and TanStack grouping can be tested
 * without a browser environment.
 */
import { expect, test } from "vitest";

import {
  appUnit,
  createCopyTable,
  type CopyEntry,
  type CopyTableFilters,
} from "../src/views/copy/copy-table-model";

const entries: CopyEntry[] = [
  {
    key: "document.saved",
    text: "Your document was saved to the shelf.",
    kind: "info",
    category: "document",
    owner: "story:document-saving",
    rule: "saving creates a durable document",
    storyChanged: false,
  },
  {
    key: "document.destination-required",
    text: "Choose a destination before saving.",
    kind: "error",
    category: "document",
    owner: "story:document-saving",
    rule: "saving needs a destination",
    storyChanged: false,
  },
  {
    key: "document.backups",
    text: "Document backups are retained locally.",
    kind: "info",
    category: "document",
    owner: null,
    rule: "backups remain on this Mac",
    storyChanged: false,
  },
  {
    key: "export.discards-history",
    text: "Export discards edit history.",
    kind: "warning",
    category: "export",
    owner: "story:document-saving",
    rule: "export is a boundary",
    storyChanged: false,
  },
  {
    key: "export.failed",
    text: "Export failed; the original document is unchanged.",
    kind: "error",
    category: "export",
    owner: null,
    rule: "a failed export preserves the original",
    storyChanged: false,
  },
  {
    key: "wet-media.drying-undo",
    text: "Drying wet media resets Undo history.",
    kind: "warning",
    category: "wet-media",
    owner: "story:wet-media-undo",
    rule: "drying resets undo",
    storyChanged: false,
  },
  {
    key: "wet-media.water",
    text: "Wet brushes hold water between strokes.",
    kind: "info",
    category: "wet-media",
    owner: "story:wet-media-undo",
    rule: "water persists during a stroke",
    storyChanged: false,
  },
  {
    key: "wet-media.unavailable",
    text: "Wet media is unavailable in this document.",
    kind: "error",
    category: "wet-media",
    owner: null,
    rule: "the document controls wet-media availability",
    storyChanged: false,
  },
];

function groups(filters: CopyTableFilters = {}) {
  return createCopyTable(entries, filters).getRowModel().rows.map((row) => ({
    category: row.getValue<string>("category"),
    count: row.subRows.length,
  }));
}

function matchingKeys(filters: CopyTableFilters) {
  return createCopyTable(entries, filters).getRowModel().rows
    .flatMap((row) => row.subRows.map((child) => child.original.key))
    .sort();
}

test("filters_and_groups_by_category", () => {
  expect(groups()).toEqual([
    { category: "document", count: 3 },
    { category: "export", count: 2 },
    { category: "wet-media", count: 3 },
  ]);

  expect(matchingKeys({ kind: "error" })).toEqual([
    "document.destination-required",
    "export.failed",
    "wet-media.unavailable",
  ]);
  expect(groups({ category: "wet-media" })).toEqual([
    { category: "wet-media", count: 3 },
  ]);
  expect(matchingKeys({ owner: "story:document-saving" })).toEqual([
    "document.destination-required",
    "document.saved",
    "export.discards-history",
  ]);
  expect(matchingKeys({ unowned: true })).toEqual([
    "document.backups",
    "export.failed",
    "wet-media.unavailable",
  ]);
  expect(matchingKeys({ keyword: "UNDO" })).toEqual(["wet-media.drying-undo"]);
  expect(matchingKeys({
    kind: "error",
    category: "export",
    unowned: true,
    keyword: "FAILED",
  })).toEqual([
    "export.failed",
  ]);
});

test("keyword_search_ignores_host_locale_casing", () => {
  // A Turkish-locale browser lowercases "I" to dotless "ı"; search must not.
  const original = String.prototype.toLocaleLowerCase;
  String.prototype.toLocaleLowerCase = function (this: string) {
    return original.call(this.replaceAll("I", "ı"), "en");
  };
  try {
    expect(matchingKeys({ keyword: "interface" })).toEqual([]);
    const shouted = [{ ...entries[0], key: "shout", text: "INTERFACE READY" }];
    expect(createCopyTable(shouted, { keyword: "interface" }).getRowModel().rows
      .flatMap((row) => row.subRows.map((child) => child.original.key))).toEqual(["shout"]);
  } finally {
    String.prototype.toLocaleLowerCase = original;
  }
});

test("a_plain_translation_of_a_plural_text_is_its_other_form", () => {
  const de = { text: "%lld Bilder", state: "translated" };
  const entry: CopyEntry = { ...entries[0]!, variants: ["one", "other"], languages: { de } };
  expect(appUnit(entry, "de", "other")).toBe(de);
  expect(appUnit(entry, "de", "one")).toBeUndefined();
  expect(appUnit({ ...entry, deviceForms: ["other"] }, "de", "other")).toBeUndefined();
  const phone = { ...entry, languages: { de: { ...de, forms: { iphone: de } } } };
  expect(appUnit(phone, "de", "iphone.other")).toBe(de);
  expect(appUnit(phone, "de", "iphone.one")).toBeUndefined();
});
