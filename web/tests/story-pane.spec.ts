import { expect, test, type Page } from "@playwright/test";
import { click, openStory, openReader, select, STORIES } from "./map-reader-helpers";

declare const DATA: { nodes: { id: string; oq?: unknown[] }[] };
declare const P: { x: number; y: number; on: boolean }[];
declare function openNode(index: number): void;
declare function refreshDossier(): void;
declare const hover: number;
declare const sel: number;
declare const rx: number, ry: number, zoom: number, panX: number, panY: number;

const path = "/map-panel.html";
const reader = (page: Page) => page.locator(".storyreader");
const body = (page: Page) => page.locator(".storyreaderbody");
const source = (page: Page) => page.locator("#story-editor-text");
const back = (page: Page) => page.locator("[data-story-reader-back]");
const scroll = (page: Page) => page.locator("#dbody").evaluate(node => node.scrollTop);
const longStory = "# Third <story>\n\n" + ["First", "Repeated", "Repeated", "Last"].map((heading, i) =>
  `${i === 2 ? "###" : "##"} ${heading}\n\n${Array.from({length: 100}, (_, n) => `Section ${i} paragraph ${n}. The line is drawn.\n\n`).join("")}`).join("");

async function longReader(page: Page, realTime = false) {
  const state = await openStory(page, path, "story:full-03", realTime);
  state.files["story:full-03"] = longStory;
  await openReader(page);
  return state;
}

async function editSource(page: Page) {
  await click(page, "[data-story-reader-edit]");
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  if (await source(page).isHidden()) await click(page, ".markdownmode button");
  await expect(source(page)).toBeVisible();
}

async function jump(page: Page, heading: string, copy = 0, realTime = false) {
  const menu = reader(page).getByRole("button", { name: "Sections", exact: true });
  if (await menu.isVisible()) await menu.click();
  await reader(page).getByRole("navigation", { name: "Sections" }).getByRole("button", { name: heading, exact: true }).nth(copy).click();
  if (!realTime) await page.clock.runFor(32);
}

test.use({ viewport: { width: 1320, height: 720 }, actionTimeout: 4000 });

test("a_story_opens_in_the_pane_and_back_returns_to_the_same_place", async ({ page }) => {
  await openStory(page, path);
  const opener = page.locator("[data-read-item]").first();
  await opener.focus();
  const before = await scroll(page);
  expect(before).toBeGreaterThan(0);
  const camera = await page.evaluate(() => [rx, ry, zoom, panX, panY]);
  await click(page, "[data-read-item]");
  await expect(page.locator("#dossier .storyreader")).toBeVisible();
  await expect(reader(page)).not.toHaveAttribute("aria-modal", "true");
  await expect(back(page)).toHaveText("Back to details");
  await expect(back(page)).toBeFocused();
  expect(await page.evaluate(() => [rx, ry, zoom, panX, panY])).toEqual(camera);
  // Outside the pane Escape leaves the reader open.
  await page.locator("#cv").focus();
  await page.keyboard.press("Escape");
  await expect(reader(page)).toBeVisible();
  await back(page).click();
  await expect(reader(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
  expect(await scroll(page)).toBe(before);
  await click(page, "[data-read-item]");
  await page.keyboard.press("Escape");
  await expect(reader(page)).toHaveCount(0);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await expect(opener).toBeFocused();
  expect(await scroll(page)).toBe(before);
  await click(page, "[data-read-item]");
  await expect(back(page)).toBeFocused();
  await back(page).evaluate(node => (node as HTMLElement).blur());
  await page.keyboard.press("Escape");
  await expect(reader(page)).toHaveCount(0);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await click(page, "#close");
  await page.evaluate(() => (window as any).openStoryReader("story:full-03", document.body));
  await expect(reader(page)).toHaveAttribute("aria-modal", "true");
  await expect(page.locator("#dossier .storyreader")).toHaveCount(0);
});

test("a_question_keeps_its_choice_while_its_story_is_read", async ({ page }) => {
  await openStory(page, path);
  const form = page.locator('form[data-question-id="question:synthetic-10"]');
  const choice = form.locator("[data-question-option][value=wash]");
  await choice.evaluate(node => (node as HTMLElement).click());
  await form.locator("[data-question-feedback]").evaluate(node => (node as HTMLElement).click());
  const comment = form.locator("[data-question-comment]");
  await comment.fill("Unsent words");
  const opener = page.locator("[data-open-question-story]").first();
  await opener.focus();
  const before = await scroll(page);
  await openReader(page);
  await expect(back(page)).toHaveText("Back to question");
  await click(page, ".storyreaderbody [data-md-story]");
  await expect(reader(page)).toBeVisible();
  await expect(page.locator(".storyreadertitle")).toHaveText("Sixth");
  await click(page, "[data-story-reader-prev]");
  await expect(page.locator(".storyreadertitle")).toHaveText("Third <story>");
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(await scroll(page)).toBe(before);
  await expect(choice).toBeChecked();
  await expect(comment).toHaveValue("Unsent words");
  await expect(page.locator("#dossier")).toHaveClass(/open/);
});

test("the_index_jumps_to_sections_and_follows_the_reading", async ({ page }) => {
  await longReader(page);
  await jump(page, "Repeated", 1);
  const headings = body(page).locator(".storyfull > .mdh");
  await expect(headings.nth(3)).toBeFocused();
  await expect(headings.nth(2)).not.toBeFocused();
  await reader(page).getByRole("button", { name: "Sections", exact: true }).click();
  const nav = reader(page).getByRole("navigation", { name: "Sections" });
  await expect(nav.getByRole("button", { name: "Repeated", exact: true }).nth(1)).toHaveAttribute("aria-current", "true");
  const indent = await nav.locator("li").evaluateAll(nodes => nodes.map(node => parseFloat(getComputedStyle(node).paddingLeft)));
  expect(indent[2]).toBeGreaterThan(indent[1]);
  const navTop = (await nav.boundingBox())!.y;
  await headings.nth(4).evaluate(node => node.scrollIntoView({ block: "start" }));
  // The browser sends the scroll event in its own time, so the page clock moves until it has arrived.
  await expect.poll(async () => {
    await page.clock.runFor(32);
    return nav.getByRole("button", { name: "Last", exact: true }).getAttribute("aria-current");
  }).toBe("true");
  expect((await nav.boundingBox())!.y).toBe(navTop);
});

test("widen_and_narrow_keep_the_place_and_are_remembered", async ({ page }) => {
  await longReader(page);
  await jump(page, "Repeated", 1);
  await reader(page).getByRole("button", { name: "Widen" }).click();
  await expect(reader(page)).toHaveAttribute("aria-modal", "true");
  // Drawings behind a story that fills the page stand still by this mark.
  const covers = () => page.evaluate(() => document.documentElement.hasAttribute("data-story-page"));
  expect(await covers()).toBe(true);
  expect((await reader(page).getByRole("navigation").boundingBox())!.x).toBeLessThan((await body(page).boundingBox())!.x);
  await expect(reader(page).getByRole("navigation").getByRole("button", { name: "Repeated", exact: true }).nth(1)).toHaveAttribute("aria-current", "true");
  await reader(page).getByRole("button", { name: "Narrow" }).click();
  await expect(page.locator("#dossier .storyreader")).toBeVisible();
  expect(await covers()).toBe(false);
  await reader(page).getByRole("button", { name: "Sections", exact: true }).click();
  await expect(reader(page).getByRole("navigation").getByRole("button", { name: "Repeated", exact: true }).nth(1)).toHaveAttribute("aria-current", "true");
  await reader(page).getByRole("button", { name: "Widen" }).click();
  expect(await covers()).toBe(true);
  await back(page).click();
  expect(await covers()).toBe(false);
  await page.reload();
  await page.clock.runFor(50);
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => openNode(DATA.nodes.findIndex(node => node.id === "story:full-03")));
  await openReader(page);
  await expect(reader(page)).toHaveAttribute("aria-modal", "true");
  expect(await page.evaluate(() => localStorage.getItem("vizzer:story-place"))).toBe("page");
  await reader(page).getByRole("button", { name: "Narrow" }).click();
  expect(await page.evaluate(() => localStorage.getItem("vizzer:story-place"))).toBe("pane");
});

test("the_story_beside_follows_what_is_written", async ({ page }) => {
  const state = await longReader(page, true);
  await jump(page, "Repeated", 1, true);
  await editSource(page);
  await expect(body(page)).toBeVisible();
  expect((await source(page).boundingBox())!.x).toBeLessThan((await body(page).boundingBox())!.x);
  const next = longStory.replace("Section 3 paragraph 0.", "Changed final paragraph.");
  const timing = await source(page).evaluate(async (node, value) => {
    const area = node as HTMLTextAreaElement;
    area.value = value;
    const at = value.indexOf("Changed final paragraph.") + 24;
    area.setSelectionRange(at, at);
    const start = performance.now();
    const updated = new Promise<number>((resolve, reject) => {
      const preview = document.querySelector(".storyreaderbody")!;
      const observer = new MutationObserver(() => {
        if (!preview.textContent?.includes("Changed final paragraph.")) return;
        observer.disconnect();
        resolve(performance.now() - start);
      });
      observer.observe(preview, { childList: true, subtree: true, characterData: true });
      setTimeout(() => { observer.disconnect(); reject(new Error("Preview exceeded 250 ms")); }, 250);
    });
    area.dispatchEvent(new Event("input", { bubbles: true }));
    const input = performance.now() - start;
    return { input, preview: await updated };
  }, next);
  expect(timing.input).toBeLessThan(60);
  expect(timing.preview).toBeLessThanOrEqual(250);
  expect(await body(page).textContent()).toContain("Changed final paragraph.");
  const heading = body(page).locator(".storyfull > .mdh").last();
  expect(await heading.evaluate(node => {
    const rect = node.getBoundingClientRect(), bounds = node.closest(".storyreaderbody")!.getBoundingClientRect();
    return rect.top >= bounds.top - 2 && rect.bottom <= bounds.bottom;
  })).toBe(true);
  await click(page, "[data-edit-save]");
  await expect(page.locator(".storyreadernotice")).toContainText("Saved");
  await expect(page.locator("#dossier .storyreader")).toBeVisible();
  expect(state.files["story:full-03"]).toBe(next);
  await reader(page).getByRole("button", { name: "Sections", exact: true }).click();
  await expect(reader(page).getByRole("navigation").getByRole("button", { name: "Repeated", exact: true }).nth(1)).toHaveAttribute("aria-current", "true");

  // The formatted editor also owes the same deadline, including its own
  // Markdown serialization delay. Use a real keystroke and the real clock.
  await click(page, "[data-story-reader-edit]");
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  await expect(source(page)).toBeHidden();
  const formatted = page.locator(".markdownsurface [contenteditable]").first();
  await formatted.getByText("Changed final paragraph. The line is drawn.", { exact: true }).click();
  await page.keyboard.press("End");
  await page.evaluate(() => {
    (window as any).formattedTiming = new Promise<{ input: number; preview: number }>((resolve, reject) => {
      const preview = document.querySelector(".storyreaderbody")!;
      let start = 0, input = 0;
      const observer = new MutationObserver(() => {
        if (!start || !preview.textContent?.includes("Changed final paragraph. The line is drawn.!")) return;
        observer.disconnect();
        resolve({ input, preview: performance.now() - start });
      });
      observer.observe(preview, { childList: true, subtree: true, characterData: true });
      document.addEventListener("keydown", () => {
        start = performance.now();
        requestAnimationFrame(() => { input = performance.now() - start; });
        setTimeout(() => { observer.disconnect(); reject(new Error("Formatted preview exceeded 400 ms")); }, 400);
      }, { once: true, capture: true });
    });
  });
  await page.keyboard.type("!");
  const formattedTiming = await page.evaluate(() => (window as any).formattedTiming);
  expect(formattedTiming.input).toBeLessThan(60);
  expect(formattedTiming.preview).toBeLessThanOrEqual(400); // the editor itself waits 200 ms
});

test("one_column_on_a_narrow_window", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await openStory(page, path);
  await openReader(page);
  await editSource(page);
  await expect(source(page)).toBeVisible();
  await expect(body(page)).toBeHidden();
  const draft = STORIES["story:full-03"] + "\nNew narrow words.\n";
  await source(page).fill(draft);
  await page.clock.runFor(250);
  await reader(page).getByRole("button", { name: "Read", exact: true }).click();
  await expect(body(page)).toBeVisible();
  await expect(body(page)).toContainText("New narrow words.");
  await expect(source(page)).toBeHidden();
  await reader(page).getByRole("button", { name: "Write", exact: true }).click();
  await expect(source(page)).toHaveValue(draft);
  await page.setViewportSize({ width: 700, height: 700 });
  const switcher = reader(page).getByRole("group", { name: "Story columns" });
  for (const button of await switcher.getByRole("button").all()) {
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
});

test("comments_work_in_the_pane_and_while_writing", async ({ page }) => {
  const state = await openStory(page, path);
  await openReader(page);
  const add = async (quote: string, comment: string) => {
    await select(page, quote);
    await page.clock.runFor(20);
    await reader(page).getByRole("button", { name: "Comment", exact: true }).click();
    await page.getByRole("textbox", { name: "Your comment" }).fill(comment);
    await click(page, ".storycommentform [type=submit]");
    await expect(page.locator(".storycommentform")).toHaveCount(0);
  };
  await expect(body(page).locator(".storycomments")).toBeVisible();
  await add("drawn", "Pane comment");
  await expect(page.locator(".storycommentitem").last()).toContainText("Pane comment");
  await reader(page).getByRole("button", { name: "Widen" }).click();
  expect((await page.locator(".storycomments").boundingBox())!.x).toBeGreaterThan((await body(page).boundingBox())!.x);
  await add("kept", "Wide comment");
  await click(page, "[data-story-reader-edit]");
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  await add("Why", "Writing comment");
  expect(state.sent.map(item => item.body.comment)).toEqual(["Pane comment", "Wide comment", "Writing comment"]);
  // A heading is shown in capitals; its comment has the words of the file and finds them again.
  expect(state.sent.at(-1)!.body.quote).toBe("Why");
  await expect(page.locator(".storycommentitem").last()).not.toContainText("unanchored");
});

test("another_story_on_the_map_closes_the_reader_and_keeps_the_draft", async ({ page }) => {
  await page.setViewportSize({ width: 1900, height: 1000 }); // room beside the work queue, which covers part of the map
  await openStory(page, path);
  await openReader(page);
  // Without its question: beside an open question the other stories are hidden.
  await page.evaluate(() => { DATA.nodes.find(node => node.id === "story:full-03")!.oq = []; });
  await editSource(page);
  await source(page).fill("# Third\n\nMy unsaved words.\n");
  await click(page, "[data-edit-back]");
  await expect(page.locator("#dossier .storyreader")).toBeVisible();
  await page.clock.runFor(250);
  const candidates = await page.evaluate(() => {
    const bounds = document.getElementById("cv")!.getBoundingClientRect();
    const pane = document.getElementById("dossier")!.getBoundingClientRect();
    return DATA.nodes.flatMap((node, i) => node.id !== "story:full-03" &&
      P[i]?.on && P[i].x > bounds.left && P[i].x < pane.left && P[i].y > bounds.top && P[i].y < bounds.bottom
      ? [{ x: P[i].x, y: P[i].y, index: i }] : []);
  });
  let target = -1;
  for (const at of candidates) {
    await page.mouse.move(at.x, at.y);
    if (await page.evaluate(() => hover) !== at.index) continue;
    target = at.index;
    await page.mouse.click(at.x, at.y);
    break;
  }
  expect(target).toBeGreaterThanOrEqual(0);
  expect(await page.evaluate(() => sel)).toBe(target);
  await expect(reader(page)).toHaveCount(0);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.evaluate(() => openNode(DATA.nodes.findIndex(node => node.id === "story:full-03")));
  await click(page, "[data-edit-story]");
  await expect(source(page)).toHaveValue("# Third\n\nMy unsaved words.\n");
});

test("a_comment_stays_on_its_words_while_the_story_is_rewritten", async ({ page }) => {
  const state = await openStory(page, path);
  await openReader(page); // "The line is drawn. The line is kept.", with a comment on the second copy
  await editSource(page);
  const marked = () => body(page).locator("mark.storycommentmark").first().evaluate(mark => mark.nextSibling?.textContent);
  expect(await marked()).toContain("is kept");
  await source(page).fill((await source(page).inputValue()).replace("The line is drawn.", "The line is new. The line is drawn."));
  await page.clock.runFor(400);
  await expect(body(page)).toContainText("The line is new.");
  expect(await marked()).toContain("is kept");
  // What is chosen in the draft is counted in the file, where the new copy does not exist yet.
  await select(page, "The line", 2);
  await page.clock.runFor(20);
  await reader(page).getByRole("button", { name: "Comment", exact: true }).click();
  await page.getByRole("textbox", { name: "Your comment" }).fill("Same words");
  await click(page, ".storycommentform [type=submit]");
  await expect.poll(() => state.sent.at(-1)?.body.occurrence).toBe(1);
  await expect(page.locator(".storycommentform")).toHaveCount(0);
  await select(page, "is new");
  await page.clock.runFor(20);
  await expect(reader(page).getByRole("button", { name: "Comment", exact: true })).toHaveCount(0);
  await expect(reader(page)).toContainText("Save first to comment on words you just wrote.");
});

test("escape_in_the_story_beside_keeps_the_last_words", async ({ page }) => {
  await openStory(page, path);
  await openReader(page);
  await click(page, "[data-story-reader-edit]");
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  const words = page.locator(".questioneditor .ProseMirror p").filter({ hasText: "is kept" });
  await words.click();
  await page.keyboard.type("Lastwords"); // the editor hands its words over a moment later
  await expect(words).toContainText("Lastwords");
  await body(page).focus();
  await page.keyboard.press("Escape");
  await expect(reader(page).getByRole("button", { name: "Edit", exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.values(localStorage).join())).toContain("Lastwords");
});

for (const [way, leave] of [
  ["choosing_another_story", () => openNode(DATA.nodes.findIndex(node => node.id === "story:full-04"))],
  ["leaving_the_page", () => void window.dispatchEvent(new PageTransitionEvent("pagehide"))],
] as const) {
  test(`${way}_keeps_the_last_words`, async ({ page }) => {
    await openStory(page, path);
    await openReader(page);
    await click(page, "[data-story-reader-edit]");
    await expect(page.locator(".markdownmode button")).toBeEnabled();
    const words = page.locator(".questioneditor .ProseMirror p").filter({ hasText: "is kept" });
    await words.click();
    await page.keyboard.type("Lastwords");
    await expect(words).toContainText("Lastwords");
    expect(await page.evaluate(() => DATA.nodes.some(node => node.id === "story:full-04"))).toBe(true);
    await page.evaluate(leave);
    expect(await page.evaluate(() => Object.values(localStorage).join())).toContain("Lastwords");
  });
}

test("the_pane_follows_a_choice_and_fresh_data_while_a_story_is_read", async ({ page }) => {
  await openStory(page, path);
  await openReader(page);
  // Fresh data is drawn under the reader, which stays.
  await page.evaluate(() => { (DATA.nodes.find(node => node.id === "story:full-03") as any).t = "Renamed meanwhile"; refreshDossier(); });
  await expect(reader(page)).toBeVisible();
  await expect(page.locator("#dossieridentity h2")).toContainText("Renamed meanwhile");
  // Another story was opened by a link; choosing the first one on the map shows its details again.
  await body(page).locator("[data-md-story]").first().click();
  await expect(reader(page).getByRole("button", { name: "Previous story" })).toBeVisible();
  await page.evaluate(() => openNode(DATA.nodes.findIndex(node => node.id === "story:full-03")));
  await expect(reader(page)).toHaveCount(0);
  expect(await page.locator("#dbody").evaluate(node => (node as HTMLElement).inert)).toBe(false);
});

test("two_headings_need_no_index_and_escape_returns_to_the_text", async ({ page }) => {
  const state = await openStory(page, path);
  state.files["story:full-03"] = "## Third one\n\nWords here.\n\n## Second\n\nMore words.\n";
  await click(page, "[data-open-question-story]");
  await expect(body(page)).toContainText("More words.");
  await expect(reader(page).getByRole("navigation", { name: "Sections" })).toHaveCount(0);
  await select(page, "More words");
  await page.clock.runFor(20);
  await reader(page).getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Your comment" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(body(page)).toBeFocused();
  await expect(reader(page)).toBeVisible();
});

test("a_draft_keeps_its_revision_even_if_the_story_returns_to_its_original_text", async ({ page }) => {
  const id = "story:full-03", original = STORIES[id];
  const state = await openStory(page, path, id, true);
  await openReader(page); await editSource(page);
  const draft = original + "\nMy draft.\n";
  await source(page).fill(draft);
  await click(page, "[data-edit-back]");
  // Another editor saved a different version, then restored the original bytes.
  state.edits.revision += 2;
  state.refuse = "The story changed meanwhile.";
  await editSource(page);
  await expect(source(page)).toHaveValue(draft);
  await expect(page.locator("[data-edit-status]")).toContainText("changed after this draft was started");
  await click(page, "[data-edit-save]");
  await expect(page.locator("[data-edit-status]")).toContainText(state.refuse);
  expect(state.sent.at(-1)?.body).toMatchObject({ expectedSourceHash: "hash-1", expectedRevision: 4, text: draft });
  expect(state.files[id]).toBe(original);
});

test("two_tabs_keep_both_drafts_until_a_choice_and_a_save_keeps_a_newer_draft", async ({ page, context }) => {
  const id = "story:full-03", original = STORIES[id];
  const first = await openStory(page, path, id, true);
  const other = await context.newPage();
  await openStory(other, path, id, true);
  await openReader(page); await openReader(other);
  await editSource(page);
  const mine = original + "\nWords in tab A.\n", theirs = mine + "\nWords in tab B.\n";
  await source(page).fill(mine);
  // B has no local edits yet, so it follows A's draft.
  await editSource(other);
  await expect(source(other)).toHaveValue(mine);
  await source(other).fill(theirs);
  await expect(reader(page)).toContainText("Another tab has changed this draft too.");
  await expect(page.locator("[data-edit-save]")).toBeDisabled();
  await expect(source(page)).toHaveValue(mine);
  await expect(source(other)).toHaveValue(theirs);
  await page.reload();
  await page.evaluate(id => openNode(DATA.nodes.findIndex(node => node.id === id)), id);
  await openReader(page); await editSource(page);
  await expect(source(page)).toHaveValue(mine);
  await expect(reader(page)).toContainText("Another tab has changed this draft too.");
  await expect(page.locator("[data-edit-save]")).toBeDisabled();
  await reader(page).getByRole("button", { name: "Keep mine" }).click();
  await expect(page.locator("[data-edit-save]")).toBeEnabled();
  await expect(reader(other)).toContainText("Another tab has changed this draft too.");
  await reader(other).getByRole("button", { name: "Use the other tab's draft" }).click();
  await expect(source(other)).toHaveValue(mine);
  await expect(other.locator(".markdownmode button")).toBeEnabled();
  if (await source(other).isHidden()) await click(other, ".markdownmode button");
  await expect(source(other)).toBeVisible();

  let release!: () => void;
  const saving = new Promise<void>(resolve => { release = resolve; });
  let savingText = "";
  await page.route("**/api/story-edits", async route => {
    savingText = route.request().postDataJSON().text;
    await saving;
    first.files[id] = savingText;
    await route.fulfill({ json: { revision: 5, status: "saved", sourcePath: "docs/full-03.md" } });
  });
  await click(page, "[data-edit-save]");
  await expect.poll(() => savingText).toBe(mine);
  const newer = mine + "\nA new edit while the save was in flight.\n";
  await source(other).fill(newer);
  release();
  await expect(reader(page)).toContainText("Saved to");
  await editSource(page);
  await expect(source(page)).toHaveValue(newer);
  expect(first.files[id]).toBe(mine);
});

test("a_browser_without_storage_still_reads_edits_and_saves", async ({ page }) => {
  await page.addInitScript(() => {
    const refuse = () => { throw new DOMException("denied", "SecurityError"); };
    for (const name of ["getItem", "setItem", "removeItem"]) Object.defineProperty(Storage.prototype, name, { value: refuse });
  });
  const id = "story:full-03", changed = STORIES[id].replace("drawn", "painted");
  await openStory(page, path, id, true);
  await openReader(page);
  await expect(body(page)).toContainText("The line is drawn.");
  await editSource(page);
  await source(page).fill(changed);
  await expect(source(page)).toHaveValue(changed);
  const saved = page.waitForRequest("**/api/story-edits");
  await click(page, "[data-edit-save]");
  expect((await saved).postDataJSON().text).toBe(changed);
  await expect(body(page)).toContainText("The line is painted.");
});
