import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { checkChange, applyChanges, changedWords, storyMarks, unwrapped, type OpenStoryChange } from "../src/views/constellation/story-changes";

const cases = JSON.parse(readFileSync(resolve(__dirname, "../../tests/fixtures/story_chat_changes.json"), "utf8")) as { name: string; text: string; old: string; new: string; expected: string }[];
for (const row of cases) test(row.name, () => expect(checkChange(row.text, row.old, row.new)).toBe(row.expected));

const change = (old: string, replacement: string, id = "c1"): OpenStoryChange => ({ messageId: "answer", id, old, new: replacement, why: "Clarity", state: "ok" });
test("accept all checks the progressively edited story", () => {
  const first = change("detail", "example"), second = change("detail.", "other.", "c2");
  expect(applyChanges("## Intent\nOne detail.", [first, second])).toEqual({ text: "## Intent\nOne example.", accepted: [first] });
});
test("acceptance retains original line endings and locates Unicode text", () => {
  const original = "---\r\nstatus: ready\r\n---\r\n## Intent\r\n🎨 One detail.\r\n";
  const proposal = change("One detail.\n", "One example.\n\nAnother.\n");
  expect(applyChanges(original, [proposal])).toEqual({
    text: "---\r\nstatus: ready\r\n---\r\n## Intent\r\n🎨 One example.\r\n\r\nAnother.\r\n",
    accepted: [proposal],
  });
});
test("cards keep the surrounding words", () => {
  expect(changedWords("The line is drawn.", "The line is kept.")).toEqual({ before: "The line is ", removed: "drawn", added: "kept", after: "." });
});

// A simple subsequence for these fixtures: the rendered words are unchanged
// except for the Markdown syntax and whitespace at block boundaries.
const align = (a: string[], b: string[]) => {
  let cursor = 0;
  return a.map(word => word === b[cursor] || (/^\s/.test(word) && /^\s/.test(b[cursor] || "")) ? cursor++ : -1);
};
test("marks an inline replacement, a list item, and a paragraph insertion", () => {
  const source = "First line.\n\n- Old item\n\nLast paragraph.";
  const displayed = "First line.\nOld item\nLast paragraph.";
  const marks = storyMarks(source, displayed, [change("First line.", "First sentence."), change("- Old item", "", "c2"), change("Last paragraph.", "Last paragraph.\n\nNew paragraph.", "c3")], align);
  expect(marks.map(mark => [displayed.slice(mark.start, mark.end), mark.added])).toEqual([["line", "sentence"], ["Old item", ""], ["", "\n\nNew paragraph."]]);
});

test("a paragraph over several lines is shown as one, a list keeps its lines", () => {
  expect(unwrapped("one\n  two\nthree\n- four\n1. five\n\nsix")).toBe("one two three\n- four\n1. five\n\nsix");
  expect(unwrapped("```\na\nb\n```")).toBe("```\na\nb\n```");
});
