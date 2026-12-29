/** Story: readable-values-in-interface-text.md */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { CopyView } from "../src/views/copy/copy";
import { createCopyTable, type CopyEntry } from "../src/views/copy/copy-table-model";
import { hasNoWords, shorten, splitSlots, Words } from "../src/views/copy/slots";

const shown = (text: string) =>
  splitSlots(text).map((part) => (typeof part === "string" ? part : `[${part.label}]`)).join("");

test.each([
  ["#%@, %@", "#[text 1], [text 2]"],
  ["%2$@ von %1$@", "[text 2] von [text 1]"],
  ["%lld colors", "[number] colors"],
  ["%lld%%", "[number]%"],
  ["raw %.3f", "raw [number]"],
  ["%1$lld × %2$lld", "[number 1] × [number 2]"],
  ["You have %#@count@ remaining", "You have [number] remaining"],
  ["%*.*f %@ %@", "[number 3] [text 4] [text 5]"],
  ["Count: % d", "Count: [number]"],
  ["%jd", "[number]"],
  ["%S", "[text]"],
  ["%0$@", "%0$@"],
  ["Sensor 1 % .2f V", "Sensor 1 [number] V"],
  ["4%% of %lld%%", "4% of [number]%"],
  ["4% to 1600%", "4% to 1600%"],
  ["50 % der Breite", "50 % der Breite"],
  ["100%% sure", "100%% sure"],
])("codes_are_shown_in_words_and_prose_is_left_alone: %s", (text, expected) => {
  expect(shown(text)).toBe(expected);
});

test("a_shortened_text_keeps_percent_signs_and_whole_values", () => {
  const cut = (text: string) => shorten(splitSlots(text), 80);
  expect(cut("a".repeat(76) + "50% worldwide")).toEqual(["a".repeat(76) + "50% …"]);
  expect(cut("a".repeat(70) + " %@ and more")).toEqual(["a".repeat(70) + " ", { code: "%@", label: "text" }, " and …"]);
  expect(cut("a".repeat(78) + "%@")).toEqual(["a".repeat(78), "…"]);
  expect(cut("Short %@")).toEqual(["Short ", { code: "%@", label: "text" }]);
});

test("words_the_page_adds_stay_english_inside_a_translation", () => {
  expect(renderToStaticMarkup(<Words text="残り%lld件" language="ja" />))
    .toMatch(/^<span lang="ja">残り<span[^>]*lang="en"[^>]*>number<\/span>件<\/span>$/);
  expect(renderToStaticMarkup(<Words language="ja" />)).toBe("Missing");
});

test("only_texts_without_letters_have_no_words", () => {
  expect(["#%@, %@", "16:9", "%lld°", "8192 × 8192"].every(hasNoWords)).toBe(true);
  expect(["%lld px", "書類 %@", "Élan"].some(hasNoWords)).toBe(false);
});

const entry = (text: string, change: Partial<CopyEntry> = {}): CopyEntry => ({
  key: text, text, kind: "label", category: "Brushes", owner: null, rule: "", storyChanged: false, catalog: "pad",
  note: "", alsoIn: [], languages: { en: { text, state: "translated" } }, missing: [], ...change,
});

test("texts_without_words_come_last_in_their_category", () => {
  const rows = createCopyTable([entry("16:9"), entry("#%@, %@"), entry("Zoom"), entry("Air")], {}).getRowModel().rows;
  expect(rows[0].subRows.map((row) => row.original.key)).toEqual(["Air", "Zoom", "#%@, %@", "16:9"]);
});

test("the_table_shows_words_and_names_the_language_of_a_translation", () => {
  const html = renderToStaticMarkup(
    <CopyView
      available stories={{}} catalogs={[{ id: "pad", title: "iPad", path: "P" }]} languages={["ja"]} sourceLanguage="en"
      entries={[entry("#%@, %@", { languages: {
        en: { text: "#%@, %@", state: "translated" }, ja: { text: "#%@、%@", state: "translated" },
      } })]}
    />,
  );
  expect(html).toContain("No words to translate.");
  expect(html).toMatch(/lang="ja">#<span[^>]*>text 1<\/span>、<span[^>]*>text 2<\/span>/);
});
