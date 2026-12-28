/** Story: user-interface-text-discussion.md */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { expect, test, type Page } from "@playwright/test";

import type { Change } from "../src/views/copy/api";
import type { CopyEntry } from "../src/views/copy/copy-table-model";

test.describe.configure({ timeout: 15_000 });
test.use({ actionTimeout: 5_000 });

const built = (name: string) => readFileSync(resolve("../src/vizzer/render/web", name), "utf8");
const unit = (text: string) => ({ text, state: "translated" });
function entry(key: string, extra: Partial<CopyEntry> = {}): CopyEntry {
  return {
    catalog: "mac", key, text: key, category: "Paint", kind: "label", owner: null, rule: "",
    storyChanged: false, languages: { en: unit(key), de: unit("Trocken") }, review: {},
    missing: ["ja"], version: "v1", ...extra,
  };
}

async function open(
  page: Page,
  entries = [entry("Dry"), entry("Wet")],
  { hubUrl = "", available = true, returnedVersion = "v1" } = {},
) {
  const posts: { by: string; changes: Change[] }[] = [];
  const base = {
    available, projectName: "Paint studio", entries, stories: {}, languages: ["de", "ja"],
    sourceLanguage: "en", catalogs: [{ id: "mac", title: "Mac", path: "M" }],
  };
  const props = JSON.stringify(base).replaceAll("</", "<\\/");
  await page.route("**/copy.html", (route) => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${built("copy.css")}</style></head><body>` +
      `<div id="vizzer-root"></div><script id="vizzer-props" type="application/json">${props}</script>` +
      `<script>${built("copy.js")}</script></body></html>`,
  }));
  await page.route("**/api/interface-copy", (route) => {
    const request = route.request();
    if (request.method() === "GET") {
      return route.fulfill({ json: {
        ...base, ...(hubUrl ? { hubUrl } : {}), csrfToken: "token-1",
        reviewers: [{ name: "reviewer-1", languages: ["en", "de"] }],
      } });
    }
    const body = request.postDataJSON();
    posts.push(body);
    const change: Change = body.changes[0];
    const row = entries.find((item) => item.key === change.key && item.catalog === change.catalog)!;
    if ("note" in change) {
      const { language, action, note } = change;
      const threads = row.discussion ?? {};
      const previous = threads[language];
      const at = "2026-12-28T12:00:00.000000Z";
      row.discussion = { ...threads, [language]: {
        open: action !== "close", topic: change.action === "flag" ? change.topic : previous!.topic,
        notes: [...(previous?.notes ?? []), { action, note, at, by: body.by }],
      } };
    }
    return route.fulfill({ json: { entries: [{ ...row, version: returnedVersion }] } });
  });
  await page.goto("/copy.html");
  if (available) {
    await page.getByLabel("Reviewing as").selectOption({ label: "Other name…" });
    await page.getByLabel("Your name").fill("guest");
  }
  return posts;
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const edit = (page: Page) => button(page, "Edit Dry in Mac").click();
const summary = (page: Page, language: string) => page.locator("summary").filter({ hasText: language });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });

async function flag(page: Page, subject: string, topic: string, note: string) {
  await button(page, `Flag ${subject} for discussion`).click();
  await field(page, `Topic for ${subject}`).selectOption({ label: topic });
  await field(page, `Note for ${subject}`).fill(note);
  await button(page, `Flag ${subject}`).click();
  await expect(field(page, `Answer for ${subject}`)).toBeVisible();
}

test("a_non_reviewer_can_flag_the_text_and_discuss_it_without_saving_a_draft", async ({ page }) => {
  const posts = await open(page, [entry("Dry")], { returnedVersion: "v2" });
  await edit(page);
  await expect(button(page, "Approve English")).toBeDisabled();
  await summary(page, "German").click();
  await field(page, "German").fill("Trocknen");
  await button(page, "Flag text for discussion").click();
  await expect(button(page, "Flag text")).toBeDisabled();
  await button(page, "Cancel flag for text").click();
  await flag(page, "text", "Meaning", "Verb or adjective?");
  await expect(field(page, "German")).toHaveValue("Trocknen");
  await expect(page.locator('[data-copy-entry="mac/Dry"]')).toContainText("Open discussion");
  await expect(page.locator(".copy-discussion time")).toHaveAttribute("datetime", "2026-12-28T12:00:00.000000Z");
  await page.getByLabel("Your name").fill("editor");
  await field(page, "Answer for text").fill("A verb.");
  await button(page, "Answer text").click();
  await expect(page.getByText("A verb.", { exact: true })).toBeVisible();
  await expect(field(page, "German")).toHaveValue("Trocknen");
  await field(page, "Answer for text").fill("Settled.");
  await button(page, "Close discussion for text").click();
  await expect(page.getByText("Settled.", { exact: true })).toBeVisible();
  await expect(field(page, "German")).toHaveValue("Trocknen");
  await expect(page.locator('[data-copy-entry="mac/Dry"]')).not.toContainText("Open discussion");
  const target = { catalog: "mac", key: "Dry", language: "" };
  expect(posts).toEqual([
    { by: "guest", changes: [{ ...target, action: "flag", topic: "meaning", note: "Verb or adjective?" }] },
    { by: "editor", changes: [{ ...target, action: "answer", note: "A verb." }] },
    { by: "editor", changes: [{ ...target, action: "close", note: "Settled." }] },
  ]);
  await button(page, "Save").click();
  await expect.poll(() => posts.length).toBe(4);
  expect(posts[3]!.changes).toEqual([
    { catalog: "mac", key: "Dry", language: "de", form: "", action: "propose", text: "Trocknen", version: "v1" },
  ]);
});

test("the_discussion_filter_counts_rows_and_finds_cultural_flags_by_language", async ({ page }) => {
  await open(page);
  await edit(page);
  await flag(page, "text", "Length", "Too long?");
  await summary(page, "German").click();
  await flag(page, "German", "Cultural", "Is this idiomatic?");
  await button(page, "Close").click();
  const filter = field(page, "Discussion");
  await filter.selectOption({ label: "Cultural (1)" });
  await expect(page.locator("[data-copy-entry]")).toHaveCount(1);
  await expect(page.locator('[data-copy-entry="mac/Dry"]')).toBeVisible();
  await filter.selectOption({ label: "Open (1)" });
  await filter.selectOption({ label: "German (1)" });
  await expect(page.locator("[data-copy-entry]")).toHaveCount(1);
  await filter.selectOption({ label: "All (2)" });
  await edit(page);
  await expect(field(page, "German")).toBeVisible();
  await expect(summary(page, "German")).toContainText("Flagged");
  await expect(page.getByText("Is this idiomatic?")).toBeVisible();
  await button(page, "Close discussion for German").click();
  await expect(summary(page, "German")).not.toContainText("Flagged");
  await expect(page.getByText("Is this idiomatic?")).toBeVisible();
  await flag(page, "German", "Other", "Another thought.");
  await expect(page.getByText("Is this idiomatic?")).toBeVisible();
  await expect(page.getByText("Another thought.")).toBeVisible();
});

test("language_sections_open_independently_for_keys_drafts_and_filters", async ({ page }) => {
  await open(page, [entry("Dry", { languages: {
    en: unit("Dry"), de: { ...unit("Bilder"), forms: { one: unit("Bild"), other: unit("Bilder") } },
  } })]);
  await edit(page);
  await expect(field(page, "English")).toBeVisible();
  await expect(button(page, "Flag text for discussion")).toBeVisible();
  await expect(button(page, "Flag English for discussion")).toHaveCount(0);
  const german = summary(page, "German");
  const japanese = summary(page, "Japanese");
  await expect(german).toHaveCount(1);
  await expect(german).toContainText("Unreviewed");
  await expect(german).toContainText("Bild");
  await expect(japanese).toContainText("Missing");
  await expect(field(page, "German, one")).toBeHidden();
  await expect(field(page, "Japanese")).toBeHidden();
  await german.press("Enter");
  await expect(field(page, "German, one")).toBeVisible();
  await field(page, "German, other").fill("Fotos");
  await japanese.press("Space");
  await expect(field(page, "Japanese")).toBeVisible();
  await expect(field(page, "German, other")).toBeVisible();
  await german.press("Enter");
  await expect(field(page, "German, other")).toBeHidden();
  await button(page, "Close").click();
  await field(page, "Review").selectOption({ label: "Japanese: missing (1)" });
  await edit(page);
  await expect(field(page, "Japanese")).toBeVisible();
  await expect(field(page, "German, other")).toBeVisible();
  await expect(field(page, "German, other")).toHaveValue("Fotos");
  await expect(field(page, "English")).toBeVisible();
});

test("the_breadcrumb_leads_to_the_project_without_a_hub", async ({ page }) => {
  await open(page);
  const nav = page.getByRole("navigation", { name: "Breadcrumb" });
  await expect(nav.getByRole("link", { name: "Paint studio" })).toHaveAttribute("href", "constellation.html");
  await expect(nav.getByRole("link", { name: "Projects" })).toHaveCount(0);
});

for (const available of [true, false]) {
  test(`the_hub_link_precedes_the_map_when_available_is_${available}`, async ({ page }) => {
    const hubUrl = "http://127.0.0.1:8099/";
    await open(page, available ? [entry("Dry")] : [], { available, hubUrl });
    const links = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link");
    await expect(links).toHaveText(["Projects", "Paint studio"]);
    await expect(links.first()).toHaveAttribute("href", hubUrl);
    await expect(links.last()).toHaveAttribute("href", "constellation.html");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("User interface text");
  });
}

test("search_stays_responsive_with_four_thousand_rows_and_discussions", async ({ page }) => {
  await open(page, Array.from({ length: 4000 }, (_, i) => entry(`Text ${i}`, {
    discussion: { de: { open: true, topic: "culture", notes: [
      { action: "flag", by: "agent-1", at: "2026-12-28T12:00:00.000000Z", note: "Idiom?" },
    ] } },
  })));
  await field(page, "Discussion").selectOption({ label: "Cultural (4000)" });
  const middle = await field(page, "Search").evaluate(async (box: HTMLInputElement) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const times = [];
    for (const value of ["T", "Te", "Tex", "Text", "Text ", "Text 2", "Text 24", "Text 249", "Text 2499"]) {
      const start = performance.now();
      set.call(box, value);
      box.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
      times.push(performance.now() - start);
    }
    return times.sort((left, right) => left - right)[4]!;
  });
  expect(middle).toBeLessThan(60);
  await expect(page.locator("[data-copy-entry]")).toHaveCount(1);
  await expect(page.locator("[data-copy-entry]")).toHaveAttribute("data-copy-entry", "mac/Text 2499");
});
