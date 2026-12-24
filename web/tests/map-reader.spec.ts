import { expect, test, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";
import { outline } from "./map-outline";

// Story: product-spec/stories/react-migration-constellation.md
// and product-spec/stories/story-read-and-edit.md
// The story reader, on the page before the migration and on today's; editing, on today's.
test.use({ actionTimeout: 4_000 });
const PAGES = { before: "/legacy/map-panel.html", now: "/map-panel.html" } as const;

declare const DATA: { root: string; nodes: { id: string }[] };
declare const RENDER_ID: string;
declare function openNode(index: number): void;

const STORIES: Record<string, string> = {
  "story:full-03": "---\nstatus: ready\nowner: A & B\n---\n# Third <story>\n\nThe line is drawn. The line is kept.\n\n## Why\n\nSee [the next one](full-06.md) or [the web](https://example.com/a.md).\n",
  "story:full-06": "# Sixth\n\nIts own words.\n",
};
const saved = (id: string, extra = {}) => ({ id, status: "open", quote: "The line", heading: "Third <story>", comment: "Which <one>?", ...extra });
const click = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => (node as HTMLElement).click());

interface Sent { path: string; method: string; body: any }

async function openStory(page: Page, path: string, story = "story:full-03") {
  await openDeterministicConstellation(page, path, "light");
  const state = { sent: [] as Sent[], refuse: "", files: { ...STORIES } as Record<string, string>, edits: { revision: 4, sourceHash: "hash-1", latest: null as object | null }, comments: [saved("c1", { occurrence: 1 }), saved("c2", { status: "answered", quote: "words that left" })] as object[] };
  await page.route("**/api/**", async (route) => {
    const request = route.request(), at = decodeURIComponent(new URL(request.url()).pathname);
    if (request.method() !== "GET") {
      const body = request.postDataJSON();
      state.sent.push({ path: at, method: request.method(), body });
      if (state.refuse) return route.fulfill({ status: 409, json: { error: state.refuse } });
      if (at === "/api/story-comments") return route.fulfill({ json: { comment: { ...body, id: "c3", status: "open" } } });
      if (at === "/api/story-edits") {
        state.files[body.storyId] = body.text;
        return route.fulfill({ json: { revision: 5, status: "saved", sourcePath: `docs/${body.storyId.slice(6)}.md` } });
      }
      return route.fulfill({ json: {} });
    }
    if (at.startsWith("/api/question-story/")) {
      const id = at.slice("/api/question-story/".length);
      return state.files[id] ? route.fulfill({ json: { path: `docs/${id.slice(6)}.md`, markdown: state.files[id] } })
        : route.fulfill({ status: 404, json: { error: "No <file>." } });
    }
    if (at === "/api/story-comments") return route.fulfill({ json: { comments: state.comments, csrfToken: "token-2" } });
    if (at.startsWith("/api/story-edits/")) {
      const id = at.slice("/api/story-edits/".length);
      return route.fulfill({ json: { source: state.files[id], sourcePath: `docs/${id.slice(6)}.md`, csrfToken: "token-3", ...state.edits } });
    }
    if (at === "/api/story/capability:colour/body") return route.fulfill({ contentType: "text/markdown", body: "# Colour contract\n\nIts rules.\n" });
    const renderId = await page.evaluate(() => RENDER_ID);
    if (at === "/api/questions") return route.fulfill({ json: { renderId, csrfToken: "token-1", revision: 7, questions: [], decisions: [] } });
    return route.fulfill({ status: 404, json: { error: "off" } });
  });
  await page.reload();
  await page.clock.runFor(50);
  await page.waitForLoadState("networkidle");
  await page.evaluate((id) => openNode(DATA.nodes.findIndex((node) => node.id === id)), story);
  return state;
}

async function openReader(page: Page) {
  await page.locator("[data-open-question-story]").first().focus();
  await click(page, "[data-open-question-story]");
  await expect(page.locator(".storyreaderbody h2").first()).toContainText("Third");
  await expect(page.locator(".storycommentitem")).toHaveCount(2);
}

/** Selects the nth copy of some words in the story and lets the page notice. */
const select = (page: Page, words: string, copy = 0) => page.evaluate(([text, nth]) => {
  const body = document.querySelector(".storyreaderbody")!;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let seen = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let at = node.textContent!.indexOf(text as string); at >= 0; at = node.textContent!.indexOf(text as string, at + 1)) {
      if (seen++ !== nth) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + (text as string).length);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      return;
    }
  }
  throw new Error(`no copy ${nth} of ${text}`);
}, [words, copy] as const);

test("the_reader_keeps_its_content", async ({ context }) => {
  const pages = [await context.newPage(), await context.newPage()];
  await openStory(pages[0], PAGES.before);
  await openStory(pages[1], PAGES.now);
  for (const page of pages) await openReader(page);
  await pages[1].locator("[data-story-reader-edit]").evaluate((node) => node.remove()); // new since
  const reader = await outline(pages[0], ".storyreader");
  expect(reader.split("\n").length).toBeGreaterThan(40);
  expect(await outline(pages[1], ".storyreader")).toBe(reader);
});

test("reader_and_editor_are_drawn_by_react", async ({ page }) => {
  await openStory(page, PAGES.now);
  const byReact = (selector: string) => page.locator(selector).evaluate((node) =>
    Object.keys(node).some((key) => key.startsWith("__reactFiber$")));
  await openReader(page);
  expect.soft(await byReact(".storyreader"), "reader").toBe(true);
  await click(page, "[data-story-reader-back]");
  await click(page, "[data-edit-story]");
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  expect.soft(await byReact(".questioneditor"), "editor").toBe(true);
});

for (const [name, path] of Object.entries(PAGES)) {
  test.describe(name, () => {
    test("a_question_opens_its_story_and_returns_to_the_same_place", async ({ page }) => {
      await page.setViewportSize({ width: 1200, height: 520 });
      await openStory(page, path);
      await page.locator("[data-open-question-story]").first().focus();
      const place = await page.locator("#dbody").evaluate((node) => node.scrollTop);
      expect(place).toBeGreaterThan(0);
      await openReader(page);
      await expect(page.locator("[data-story-reader-back]")).toBeFocused();
      await expect(page.locator(".storyreaderpath")).toHaveText("docs/full-03.md");
      await click(page, ".storyreaderbody [data-md-story]");
      await expect(page.locator(".storyreaderbody h2").first()).toHaveText("Sixth");
      await click(page, "[data-story-reader-prev]");
      await expect(page.locator(".storyreaderbody h2").first()).toHaveText("Third <story>");
      await expect(page.locator("[data-story-reader-prev]")).toBeHidden();
      await page.keyboard.press("Escape");
      await expect(page.locator(".storyreader")).toHaveCount(0);
      await expect(page.locator("html")).toHaveClass(/dossier-open/);
      expect(await page.locator("#dbody").evaluate((node) => node.scrollTop)).toBe(place);
      await expect(page.locator("[data-open-question-story]").first()).toBeFocused();
    });

    test("a_missing_story_says_so_and_can_be_tried_again", async ({ page }) => {
      await openStory(page, path, "story:full-09");
      await expect(page.locator(".questionstorystatus").first()).toHaveText("Story file not found. No <file>. Open to try again.");
      await click(page, "[data-open-question-story]");
      await expect(page.locator(".storyreaderbody [role=alert]")).toHaveText("full-09 could not be opened. No <file>.");
      await expect(page.locator(".storycommentitem")).toHaveCount(0);
    });

    test("comments_mark_their_words_and_the_right_copy", async ({ page }) => {
      await openStory(page, path);
      await openReader(page);
      const marks = page.locator("mark.storycommentmark");
      await expect(marks).toHaveCount(1);
      expect(await marks.evaluate((mark) => mark.previousSibling?.textContent)).toBe("The line is drawn. ");
      await expect(page.locator(".storycommentloose")).toHaveCount(1);
      await expect(page.locator("[data-delete-story-comment]")).toHaveCount(1);
    });

    test("a_damaged_comment_leaves_the_story_readable", async ({ page }) => {
      const state = await openStory(page, path);
      state.comments = [{ id: "c1", status: {}, quote: {}, heading: ["x"], comment: { a: 1 } }, { id: "c2" }, saved("c3")];
      await page.locator("[data-open-question-story]").first().focus();
      await click(page, "[data-open-question-story]");
      await expect(page.locator(".storycommentitem")).toHaveCount(3);
      await expect(page.locator(".storyreaderbody")).toContainText("The line is drawn.");
      await expect(page.locator(".storycommentitem").nth(2)).toContainText("Which <one>?");
    });

    test("chosen_words_get_a_comment", async ({ page }) => {
      const state = await openStory(page, path);
      await openReader(page);
      await select(page, "is", 1);
      await page.clock.runFor(20);
      await click(page, ".storycommentadd");
      const area = page.locator(".storycommentform textarea");
      await expect(area).toBeFocused();
      await area.fill("  Kept <where>?  ");
      state.refuse = "Out of date";
      await click(page, ".storycommentform [type=submit]");
      await expect(page.locator(".storycommentform [role=alert]")).toHaveText("Out of date");
      await expect(area).toHaveValue("  Kept <where>?  ");
      state.refuse = "";
      await click(page, ".storycommentform [type=submit]");
      await expect(page.locator(".storycommentitem")).toHaveCount(3);
      await expect(page.locator(".storycommentform")).toHaveCount(0);
      expect(state.sent.at(-1)!.body).toMatchObject({ storyId: "story:full-03", path: "docs/full-03.md",
        questionId: "question:synthetic-01", quote: "is", heading: "Third <story>", comment: "Kept <where>?", occurrence: 1 });
    });

    test("the_title_and_front_matter_take_comments_too", async ({ page }) => {
      const state = await openStory(page, path);
      state.comments = [saved("c4", { quote: "Third", occurrence: 1 }), saved("c5", { quote: "A & B" })];
      await openReader(page);
      const place = (id: string) => page.locator(`mark[data-comment-id="${id}"]`).evaluate((mark) => mark.parentElement!.className || mark.parentElement!.tagName);
      expect(await place("c4")).toContain("mdh");
      expect(await place("c5")).toBe("DD");
      await select(page, "Third");
      await page.clock.runFor(20);
      await click(page, ".storycommentadd");
      await page.locator(".storycommentform textarea").fill("Rename");
      await click(page, ".storycommentform [type=submit]");
      await expect(page.locator(".storycommentitem")).toHaveCount(3);
      expect(state.sent.at(-1)!.body).toMatchObject({ quote: "Third", heading: "Third <story>" });
      expect(state.sent.at(-1)!.body.occurrence).toBeUndefined();
    });

    test("a_comment_form_closes_when_another_story_opens", async ({ page }) => {
      await openStory(page, path);
      await openReader(page);
      await select(page, "drawn");
      await page.clock.runFor(20);
      await click(page, ".storycommentadd");
      await click(page, ".storyreaderbody [data-md-story]");
      await expect(page.locator(".storyreaderbody h2").first()).toHaveText("Sixth");
      await expect(page.locator(".storycommentform")).toHaveCount(0);
    });

    test("escape_closes_the_comment_before_the_reader", async ({ page }) => {
      await openStory(page, path);
      await openReader(page);
      await select(page, "drawn");
      await page.clock.runFor(20);
      await click(page, ".storycommentadd");
      await page.keyboard.press("Escape");
      await expect(page.locator(".storycommentform")).toHaveCount(0);
      await expect(page.locator(".storyreader")).toHaveCount(1);
      await page.keyboard.press("Escape");
      await expect(page.locator(".storyreader")).toHaveCount(0);
    });

    test("a_comment_is_deleted_or_says_why_not", async ({ page }) => {
      const state = await openStory(page, path);
      await openReader(page);
      state.refuse = "Already answered";
      await click(page, "[data-delete-story-comment]");
      await expect(page.locator(".storycomments [role=alert]")).toHaveText("Already answered");
      await expect(page.locator(".storycommentitem")).toHaveCount(2);
      state.refuse = "";
      await click(page, "[data-delete-story-comment]");
      await expect(page.locator(".storycommentitem")).toHaveCount(1);
      await expect(page.locator("mark.storycommentmark")).toHaveCount(0);
      expect(state.sent.at(-1)).toMatchObject({ path: "/api/story-comments/c1", method: "DELETE" });
    });
  });
}

const source = (page: Page) => page.locator("#story-editor-text");
const status = (page: Page) => page.locator("[data-edit-status]");
async function write(page: Page, words: string) {
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  if (await source(page).isHidden()) await click(page, ".markdownmode button");
  await source(page).evaluate((node, next) => {
    (node as HTMLTextAreaElement).value = next;
    node.dispatchEvent(new Event("input", { bubbles: true }));
  }, words);
}

test("a_story_opens_here_and_is_edited_where_it_is_read", async ({ page }) => {
  const state = await openStory(page, PAGES.now);
  await click(page, "[data-read-item]");
  await expect(page.locator(".storyreadertitle")).toHaveText("Third <story>");
  await expect(page.locator("[data-story-reader-back]")).toHaveText("← Back");
  await click(page, "[data-story-reader-edit]");
  await expect(status(page)).toHaveText("Save writes to docs/full-03.md.");
  await expect(page.locator("[data-edit-save]")).toBeDisabled();
  // One sentence is reworded in the formatted editor; the rest of the file is not touched.
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  await expect(source(page)).toBeHidden();
  const body = page.locator(".markdownsurface [contenteditable]").first();
  await expect(body).not.toContainText("status: ready");
  await body.getByText("Why", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" now");
  await page.clock.runFor(300); // the editor reports a moment after the last key
  await click(page, "[data-edit-save]");
  await expect(page.locator(".storyreadernotice")).toContainText("Saved to docs/full-03.md.");
  await expect(page.locator(".storyreaderbody")).toContainText("Why now");
  expect(state.sent.map((sent) => sent.path)).toEqual(["/api/story-edits"]); // nothing opened outside
  expect(state.sent[0].body).toEqual({ storyId: "story:full-03", expectedSourceHash: "hash-1", expectedRevision: 4,
    text: STORIES["story:full-03"].replace("## Why", "## Why now") });
});

test("unsaved_words_are_kept_and_a_refused_save_loses_nothing", async ({ page }) => {
  const state = await openStory(page, PAGES.now);
  await click(page, "[data-edit-story]");
  await write(page, "# Third\n\nNew text.\n");
  await click(page, "[data-edit-back]");
  await expect(page.locator(".storyreadernotice")).toContainText("Your unsaved changes are kept");
  await page.keyboard.press("Escape");
  await expect(page.locator(".storyreader")).toHaveCount(0);
  await click(page, "[data-edit-story]");
  await expect(source(page)).toHaveValue("# Third\n\nNew text.\n");
  await expect(status(page)).toContainText("Your unsaved draft.");
  state.refuse = "The story file changed";
  await click(page, "[data-edit-save]");
  await expect(status(page)).toHaveText("The story file changed");
  await expect(source(page)).toHaveValue("# Third\n\nNew text.\n");
  await click(page, "[data-edit-discard]");
  await expect(source(page)).toHaveValue(STORIES["story:full-03"]);
  await expect(page.locator("[data-edit-discard]")).toHaveCount(0);
});

test("a_draft_older_than_the_file_says_so", async ({ page }) => {
  const state = await openStory(page, PAGES.now);
  await click(page, "[data-edit-story]");
  await write(page, "# Third\n\nMine.\n");
  await click(page, "[data-edit-back]");
  state.edits.sourceHash = "hash-2";
  await click(page, "[data-story-reader-edit]");
  await expect(status(page)).toContainText("docs/full-03.md changed after this draft was started");
  await click(page, "[data-edit-save]");
  await expect.poll(() => state.sent.length).toBe(1);
  expect(state.sent[0].body.expectedSourceHash).toBe("hash-1"); // so the server refuses it
});

test("a_contract_opens_in_the_reader_without_an_edit_button", async ({ page }) => {
  const state = await openStory(page, PAGES.now);
  await page.evaluate(() => (window as any).openStoryReader("capability:colour", document.body));
  await expect(page.locator(".storyreadertitle")).toHaveText("Colour contract");
  await expect(page.locator("[data-story-reader-edit]")).toHaveCount(0);
  await page.evaluate(() => (window as any).openStoryReader("capability:none", document.body));
  await expect(page.locator(".storyreaderbody [role=alert]")).toContainText("could not be opened");
  expect(state.sent).toEqual([]);
});
