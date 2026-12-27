import { describe, expect, test } from "vitest";

import { keepUntouched, splitFrontMatter } from "../src/views/constellation/keep-markdown";

// Story: product-spec/stories/story-read-and-edit.md
const ORIGINAL = "# Title\n> Status: ready\n\nWrapped text\nover *two* lines.\n- one\n- two\n* * *\n\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```sh\n# not a heading\n\nrun\n```\n\nLast.\n";
const NORMALIZED = "# Title\n\n> Status: ready\n\nWrapped text\nover *two* lines.\n\n- one\n- two\n* * *\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```sh\n# not a heading\n\nrun\n```\n\nLast.\n";

describe("only what was changed differs in the file", () => {
  const keep = keepUntouched(ORIGINAL, NORMALIZED)!;
  test("nothing changed gives the same bytes", () => expect(keep(NORMALIZED)).toBe(ORIGINAL));
  test("one reworded line changes one line", () => {
    expect(keep(NORMALIZED.replace("- two", "- second"))).toBe(ORIGINAL.replace("- two", "- second"));
    expect(keep(NORMALIZED.replace("Last.", "The end."))).toBe(ORIGINAL.replace("Last.", "The end."));
    expect(keep(NORMALIZED.replace("| 1 |", "| 9 |"))).toBe(ORIGINAL.replace("| 1 |", "| 9 |"));
  });
  test("a new paragraph and a removed one leave the rest alone", () => {
    expect(keep(NORMALIZED.replace("Last.\n", "New.\n\nLast.\n"))).toBe(ORIGINAL.replace("Last.\n", "New.\n\nLast.\n"));
    expect(keep(NORMALIZED.replace("\n\nLast.", ""))).toBe(ORIGINAL.replace("\n\nLast.", ""));
  });
  test("a layout that cannot be lined up is refused, not guessed", () => {
    expect(keepUntouched("a\n\nb\n", "a b\n")).toBeNull();
    expect(keepUntouched("a\n\nb\n", "a\n\nc\n")).toBeNull();
  });
  test("front matter stays out of the formatted editor", () => {
    expect(splitFrontMatter("---\nstatus: ready\n---\n# T\n")).toEqual(["---\nstatus: ready\n---\n", "# T\n"]);
    expect(splitFrontMatter("# T\n---\n")).toEqual(["", "# T\n---\n"]);
  });
});
