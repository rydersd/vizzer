/** Edit, translate and approve in the table. Story: interface-copy-review-table.md */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

type Change = Record<string, unknown> & { action: string; catalog: string; key: string; version: string };
type Entry = Record<string, any> & { catalog: string; key: string; version: string };

test.describe.configure({ timeout: 15_000 });
test.use({ actionTimeout: 5_000 });

const built = (name: string) => readFileSync(resolve("../src/vizzer/render/web", name), "utf8");

function entry(catalog: string, key: string, change: Partial<Entry> = {}): Entry {
  return {
    catalog, key, text: key, kind: "label", category: "Paint", owner: null, rule: "", storyChanged: false,
    note: `${key} button.`, alsoIn: [], missing: ["ja"],
    languages: { en: { text: key, state: "translated" }, de: { text: `${key} (de)`, state: "translated" } },
    sources: { kind: "rule", category: "rule", owner: "default", rule: "default" },
    review: {}, version: `${catalog}-${key}-1`, ...change,
  };
}

const proposed = (text: string, inApp = "") => ({ state: "proposed", text, inApp, by: "agent-1", waiting: false });

/** The page as Vizzer writes it, with a stand-in for its server. */
async function open(
  page: Page, entries: Entry[], answer?: (changes: Change[]) => { status: number; body: any } | undefined, change = {},
  ready: Promise<void> = Promise.resolve(),
) {
  const posts: { by: string; changes: Change[]; token: string | undefined }[] = [];
  const base = {
    available: true, stories: {}, languages: ["en", "de", "ja"], sourceLanguage: "en",
    catalogs: [{ id: "mac", title: "Mac", path: "M" }, { id: "pad", title: "iPad", path: "P" }],
    ...change,
  };
  const props = JSON.stringify({ ...base, entries }).replaceAll("</", "<\\/");
  await page.route("**/copy.html", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${built("copy.css")}</style></head><body>` +
      `<div id="vizzer-root"></div><script id="vizzer-props" type="application/json">${props}</script>` +
      `<script>${built("copy.js")}</script></body></html>`,
  }));
  await page.route("**/api/interface-copy", async (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      await ready;
      return route.fulfill({ json: { entries, csrfToken: "token-1", reviewers: [
        { name: "Ryder", languages: ["en", "de"] }, { name: "Mika", languages: ["ja"] }], ...base } });
    }
    const body = request.postDataJSON();
    posts.push({ ...body, token: request.headers()["x-vizzer-csrf"] });
    const reply = answer?.(body.changes) ?? {
      status: 200, body: { entries: entries.filter((e) => body.changes.some((c: Change) => c.catalog === e.catalog && c.key === e.key)) } };
    return route.fulfill({ status: reply.status, json: reply.body });
  });
  await page.goto("/copy.html");
  return posts;
}

const row = (page: Page, id: string) => page.locator(`[data-copy-entry="${id}"]`);
const editor = (page: Page) => page.getByRole("region", { name: /^Edit / });
const edit = (page: Page, key: string, app: string) => page.getByRole("button", { name: `Edit ${key} in ${app}`, exact: true }).click();
const expand = (page: Page, language: string) => editor(page).locator("summary").filter({ hasText: language }).click();

test("an_automated_review_is_named_as_one", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("vizzer.copy.reviewer", "reader.auto"));
  const approved = { ...proposed("Trocknen", "Dry (de)"), by: "reader.auto", state: "approved", waiting: true };
  const returned = { ...proposed("Nass"), by: "former.auto", state: "sent back", reason: "Use a verb." };
  const posts = await open(page, [
    entry("mac", "Dry", { review: { de: { "": approved } } }),
    entry("mac", "Wet", { languages: { en: { text: "Wet", state: "translated" } },
      review: { de: { "": returned } } }),
  ], undefined, { reviewers: [{ name: "Ryder", languages: ["de"] }, { name: "reader.auto", languages: ["de"] }] });

  const chooser = page.getByLabel("Reviewing as");
  await expect(chooser).toHaveValue("");
  await expect(chooser.locator("option", { hasText: "reader" })).toHaveCount(0);
  const approval = "Approved by automated review, not in the app yet · reader.auto";
  const rejection = "Sent back by automated review · former.auto";
  await expect(row(page, "mac/Dry")).toContainText(approval);
  await expect(row(page, "mac/Wet")).toContainText(`${rejection} — Use a verb.`);
  await chooser.selectOption("other:");
  await page.getByLabel("Your name").fill(" unknown.auto ");
  await expect(page.getByText(/That name belongs to an automated reviewer/)).toBeVisible();
  await edit(page, "Dry", "Mac");
  const heading = editor(page).locator("details:not([open]) > summary").filter({ hasText: "German" });
  await expect(heading).toContainText(approval);
  await expand(page, "German");
  const approve = editor(page).getByRole("button", { name: "Approve German" });
  const sendBack = editor(page).getByRole("button", { name: "Send German back" });
  await expect(approve).toBeDisabled();
  const german = editor(page).getByLabel("German", { exact: true });
  await german.fill("Trocken");
  await expect(editor(page).getByRole("button", { name: "Save" })).toBeDisabled();
  await german.fill("Trocknen");
  await chooser.selectOption("Ryder");
  await expect(sendBack).toBeEnabled();
  await approve.click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]).toMatchObject({ by: "Ryder", changes: [{ action: "approve", key: "Dry" }] });

  await edit(page, "Wet", "Mac");
  await expect(heading).toContainText(rejection);
  await expand(page, "German");
  await expect(approve).toBeEnabled();
  await expect(sendBack).toBeEnabled();
  await editor(page).getByLabel("German", { exact: true }).fill("Anfeuchten");
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]).toMatchObject({ by: "Ryder", changes: [{ action: "propose", key: "Wet", text: "Anfeuchten" }] });
});

test("one_filter_shows_german_waiting_for_review", async ({ page }) => {
  await open(page, [entry("mac", "Dry", { review: { de: { "": proposed("Trocknen", "Dry (de)") } } }), entry("mac", "Wet")]);
  await page.getByLabel("Review", { exact: true }).selectOption({ label: "German: proposed (1)" });
  await expect(page.locator("[data-copy-entry]")).toHaveCount(1);
  await expect(row(page, "mac/Dry")).toContainText("Trocknen");
  await expect(row(page, "mac/Dry")).toContainText("Dry (de)");
  await page.getByLabel("Review", { exact: true }).selectOption({ label: "Japanese: missing (2)" });
  await expect(page.locator("[data-copy-entry]")).toHaveCount(2);
});

test("a_proposal_is_sent_with_the_version_it_was_typed_against", async ({ page }) => {
  const saved = entry("mac", "Dry", { version: "mac-Dry-2", review: { de: { "": { ...proposed("Trocknen", "Dry (de)"), by: "Ryder" } } } });
  const posts = await open(page, [entry("mac", "Dry")], () => ({ status: 200, body: { entries: [saved] } }));
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  await expect(editor(page)).toContainText("Dry (de)");
  await editor(page).getByLabel("German", { exact: true }).fill("Trocknen");
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect(row(page, "mac/Dry")).toContainText("Proposed");
  expect(posts).toEqual([{ by: "Ryder", token: "token-1", changes: [
    { action: "propose", catalog: "mac", key: "Dry", language: "de", form: "", text: "Trocknen", version: "mac-Dry-1" }] }]);
});

test("the_other_app_is_changed_only_when_chosen", async ({ page }) => {
  const posts = await open(page, [entry("mac", "Dry", { alsoIn: ["pad"] }), entry("pad", "Dry", { alsoIn: ["mac"] })]);
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  const both = editor(page).getByRole("checkbox", { name: "Also change iPad" });
  await expect(both).not.toBeChecked();
  await editor(page).getByLabel("German", { exact: true }).fill("Trocknen");
  await both.click();
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]!.changes.map((c) => [c.catalog, c.text, c.version])).toEqual([
    ["mac", "Trocknen", "mac-Dry-1"], ["pad", "Trocknen", "pad-Dry-1"]]);
});

test("the_other_app_is_not_offered_when_its_english_differs", async ({ page }) => {
  await open(page, [entry("mac", "Dry", { alsoIn: ["pad"] }), entry("pad", "Dry", { alsoIn: ["mac"], text: "Dry it" })]);
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expect(editor(page).getByRole("checkbox")).toHaveCount(0);
});

test("only_a_reviewer_of_the_language_can_approve", async ({ page }) => {
  const posts = await open(page, [entry("mac", "Dry", { review: {
    de: { "": proposed("Trocknen", "Dry (de)") }, ja: { "": proposed("乾かす") } } })]);
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  await expand(page, "Japanese");
  await expect(editor(page).getByRole("button", { name: "Approve Japanese" })).toBeDisabled();
  await editor(page).getByRole("button", { name: "Approve German" }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]!.changes).toEqual([
    { action: "approve", catalog: "mac", key: "Dry", language: "de", form: "", reviewed: true, version: "mac-Dry-1" }]);
});

test("a_typed_text_is_saved_before_it_can_be_approved", async ({ page }) => {
  await open(page, [entry("mac", "Dry", { review: { de: { "": proposed("Trocknen", "Dry (de)") } } })]);
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  await editor(page).getByLabel("German", { exact: true }).fill("Austrocknen");
  await expect(editor(page).getByRole("button", { name: "Approve German" })).toBeDisabled();
});

test("sending_back_needs_a_reason", async ({ page }) => {
  const posts = await open(page, [entry("mac", "Dry", { review: { de: { "": proposed("Trocknen", "Dry (de)") } } })]);
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  await editor(page).getByRole("button", { name: "Send German back" }).click();
  const confirm = editor(page).getByRole("button", { name: "Send back", exact: true });
  await expect(confirm).toBeDisabled();
  await editor(page).getByLabel("Reason").fill("It is a verb here.");
  await confirm.click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]!.changes[0]).toMatchObject({ action: "return", language: "de", reason: "It is a verb here." });
});

test("a_stale_page_keeps_what_was_typed_and_shows_the_newer_text", async ({ page }) => {
  const newer = entry("mac", "Dry", { version: "mac-Dry-2", review: { de: { "": proposed("Trocken machen", "Dry (de)") } } });
  let calls = 0;
  const posts = await open(page, [entry("mac", "Dry")], () => (calls++ ? undefined
    : { status: 409, body: { error: "Dry changed", entries: [newer] } }));
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  const german = editor(page).getByLabel("German", { exact: true });
  await german.fill("Trocknen");
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("changed");
  await expect(german).toHaveValue("Trocknen");
  await expect(editor(page)).toContainText("Trocken machen");
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1]!.changes[0]).toMatchObject({ text: "Trocknen", version: "mac-Dry-2" });
});

test("a_refused_text_says_why_and_stays_in_the_box", async ({ page }) => {
  await open(page, [entry("mac", "Dry")], () => ({ status: 400, body: { error: "German is missing %@" } }));
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  await editor(page).getByLabel("German", { exact: true }).fill("Trocknen");
  await editor(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("German is missing %@");
  await expect(editor(page).getByLabel("German", { exact: true })).toHaveValue("Trocknen");
});

test("selected_rows_get_one_kind_together", async ({ page }) => {
  const posts = await open(page, [entry("mac", "Dry"), entry("mac", "Wet"), entry("pad", "Ink")]);
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await page.getByRole("checkbox", { name: "Select Dry in Mac" }).click();
  await page.getByRole("checkbox", { name: "Select Ink in iPad" }).click();
  const bulk = page.getByRole("region", { name: "2 selected" });
  await bulk.getByLabel("Kind").fill("warning");
  await bulk.getByRole("button", { name: "Apply to 2" }).click();
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0]!.changes).toEqual([
    { action: "set", catalog: "mac", key: "Dry", kind: "warning", version: "mac-Dry-1" },
    { action: "set", catalog: "pad", key: "Ink", kind: "warning", version: "pad-Ink-1" }]);
});

test("select_all_covers_every_match_not_only_this_page", async ({ page }) => {
  await open(page, Array.from({ length: 250 }, (_, i) => entry("mac", `Text ${i}`)));
  await page.getByRole("checkbox", { name: "Select all 250 matches" }).click();
  await expect(page.getByRole("region", { name: "250 selected" })).toBeVisible();
  await page.getByLabel("Search").fill("Text 24"); // selected rows that a filter hides must not be changed unseen
  await expect(page.getByRole("region", { name: "11 selected" })).toBeVisible();
});

test("an_opened_file_without_the_server_is_read_only", async ({ page }) => {
  await open(page, [entry("mac", "Dry")]);
  await page.route("**/api/interface-copy", (route) => route.abort());
  await page.reload();
  await expect(row(page, "mac/Dry")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Open this page from Vizzer to edit.");
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: /^Select / })).toHaveCount(0);
});

test("the_page_says_it_is_loading_until_it_can_be_edited", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await open(page, [entry("mac", "Dry")], undefined, {}, held);
  await expect(row(page, "mac/Dry")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Loading the editing tools…");
  release();
  await expect(page.getByLabel("Reviewing as")).toBeVisible();
  await expect(page.getByText("Loading the editing tools…")).toHaveCount(0);
});

test("a_server_that_must_restart_says_so", async ({ page }) => {
  await open(page, [entry("mac", "Dry")]);
  await page.route("**/api/interface-copy", (route) => route.fulfill({ status: 409, json: { error: "Restart vizzer serve." } }));
  await page.reload();
  await expect(page.getByText("Restart vizzer serve.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Edit / })).toHaveCount(0);
});

test("long_texts_leave_the_narrow_columns_readable", async ({ page }) => {
  await page.setViewportSize({ width: 1360, height: 900 });
  const long = "The interrupted strokes could not be rebuilt for a recovery copy. ".repeat(12);
  await open(page, [entry("mac", "Dry", { note: long, languages: {
    en: { text: long, state: "translated" }, de: { text: long, state: "translated" } }, kind: "spoken label" })]);
  await page.getByLabel("Reviewing as").waitFor();
  const oneLine = 60;
  expect((await page.getByRole("button", { name: "Edit Dry in Mac" }).boundingBox())!.height).toBeLessThan(oneLine);
  for (const text of ["App", "Kind", "Owner"])
    expect((await page.locator("thead").getByText(text, { exact: true }).boundingBox())!.height).toBeLessThan(oneLine);
});

test("four_thousand_rows_stay_quick_to_type_in", async ({ page }) => {
  await open(page, Array.from({ length: 4000 }, (_, i) => entry(i % 2 ? "mac" : "pad", `Text ${i}`)));
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await page.getByRole("button", { name: /^Edit / }).first().click();
  await expand(page, "German");
  const german = editor(page).getByLabel("German", { exact: true });
  const middle = await german.evaluate(async (box: HTMLTextAreaElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    const times: number[] = [];
    for (let i = 1; i <= 10; i++) {
      const start = performance.now();
      set.call(box, "x".repeat(i));
      box.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      times.push(performance.now() - start);
    }
    return times.sort((left, right) => left - right)[5]!; // the middle one, so one busy moment does not decide it
  });
  expect(middle).toBeLessThan(60);
});

test("both_apps_change_together_only_when_they_have_the_same_forms", async ({ page }) => {
  const unit = (text: string) => ({ text, state: "translated" });
  const plural = { ...unit("Bilder"), forms: { one: unit("Bild"), other: unit("Bilder") } };
  await open(page, [
    entry("mac", "Dry", { alsoIn: ["pad"], languages: { en: unit("Dry"), de: plural } }),
    entry("pad", "Dry", { alsoIn: ["mac"], languages: { en: unit("Dry"), de: unit("Bilder") } }),
  ]);
  await page.getByLabel("Reviewing as").selectOption("Ryder");
  await edit(page, "Dry", "Mac");
  await expand(page, "German");
  const approve = editor(page).getByRole("button", { name: "Approve German, other" });
  await expect(approve).toBeEnabled();
  await editor(page).getByRole("checkbox", { name: /iPad/ }).check();
  await expect(approve).toBeDisabled();
  await expect(editor(page)).toContainText("iPad has different forms for German.");
});

test("the_page_offers_every_theme_and_keeps_the_choice", async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).VIZZER_LOCAL_THEMES = [{ id: "plain-paper", label: "Plain paper", schemes: true }];
  });
  await open(page, [entry("mac", "Dry")]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("User interface text");
  const theme = page.getByLabel("Theme", { exact: true });
  await expect(theme.locator("option")).toHaveText(
    ["Standard", "Cyber", "Rez", "Orange", "Slate", "Plain paper"]);
  const color = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const scheme = page.getByRole("group", { name: "Light or dark" });
  await scheme.getByRole("button", { name: "Light" }).click();
  const light = await color();
  await scheme.getByRole("button", { name: "Dark" }).click();
  expect(await color()).not.toBe(light);
  expect(await page.evaluate(() => localStorage.getItem("vizzer:theme-scheme"))).toBe("dark");
  await theme.selectOption("rez");
  await expect(scheme.getByRole("button", { name: "Dark" })).toBeDisabled();
  await theme.selectOption("plain-paper");
  await expect(scheme.getByRole("button", { name: "Dark" })).toBeEnabled();
  await page.goto("/copy.html");
  await expect(theme).toHaveValue("plain-paper");
});

test("an_unavailable_page_still_has_the_theme_menu", async ({ page }) => {
  await open(page, [], undefined, { available: false, reason: "No catalog is configured." });
  await expect(page.getByText("No catalog is configured.")).toBeVisible();
  await expect(page.getByLabel("Theme", { exact: true })).toBeVisible();
});
