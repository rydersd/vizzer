import { expect, test, type Page } from "@playwright/test";

import type { ChecksPayload } from "../src/views/constellation/checks";

declare const DATA: { nodes: { id: string }[] };
declare function openNode(index: number): void;

const sha = (digit: string) => digit.repeat(40);
const github = "https://github.com/example/checks";
const story = "story:full-03";
type Run = ChecksPayload["runs"][number];
const run = (commit: string, state: string, extra: Partial<Run> = {}): Run => ({
  commit, state, branch: "main", prs: [], stories: [], where: "computer", age: "2m ago",
  summary: `${state}, on computer`, message: "", checks: [], ...extra,
});
const answer = (chip = "", runs: Run[] = [], message = "", stories = {}): ChecksPayload => ({ chip, runs, message, stories });
const chip = (page: Page) => page.locator("#checks button");
const drawer = (page: Page) => page.locator("#dossier");

async function open(page: Page, model: ChecksPayload) {
  await page.route("**/api/checks", route => route.fulfill({ json: model }));
  await page.goto("/map-top.html");
  await expect(page.locator("#checks-menu")).toHaveCount(1);
  await expect(page.locator("#checks-menu")).not.toHaveAttribute("hidden", "");
}

test("the_chip_shows_only_what_needs_attention", async ({ page }) => {
  await open(page, answer("", [run(sha("a"), "passed")]));
  await expect(chip(page)).toHaveCount(0);
  await expect(page.locator("#checks")).toBeHidden();
  await page.unroute("**/api/checks");
  await open(page, answer("2 failing · 4 of 7 done", [run(sha("a"), "failed"), run(sha("b"), "running")]));
  for (const width of [761, 800, 841, 1000, 1101, 1280, 1439, 1440, 1920, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(chip(page)).toHaveAccessibleName("Checks · 2 failing · 4 of 7 done");
    const dimensions = await chip(page).evaluate(button => {
      const top = document.getElementById("top")!;
      return { height: button.getBoundingClientRect().height, top: top.getBoundingClientRect().height,
        scroll: top.scrollWidth - top.clientWidth, left: button.getBoundingClientRect().left,
        right: button.getBoundingClientRect().right, document: document.documentElement.scrollWidth };
    });
    expect(dimensions.height).toBeGreaterThanOrEqual(width === 390 ? 44 : 32);
    expect(dimensions.document).toBeLessThanOrEqual(width);
    if (width > 760) {
      expect(dimensions.top).toBeLessThanOrEqual(56);
      expect(dimensions.scroll).toBeLessThanOrEqual(0);
      expect(dimensions.left).toBeGreaterThanOrEqual(0);
      expect(dimensions.right).toBeLessThanOrEqual(width);
    }
  }
  await chip(page).click();
  await expect(drawer(page).getByRole("heading", { name: "Checks", exact: true })).toBeVisible();
});

test("the_list_says_where_and_why_and_links_out", async ({ page }) => {
  const failing = run(sha("a"), "failed", {
    branch: "feature", prs: [{ number: 9, title: "<img src=x onerror=alert(1)>", url: `${github}/pull/9`, draft: false }],
    stories: [{ id: story, title: "Third story" }], where: "GitHub", summary: "1 failed, on GitHub",
    checks: [{ name: "lint", state: "failed", time: "12s", where: "GitHub", url: `${github}/actions/runs/2` },
      { name: "unsafe", state: "failed", time: "3s", where: "GitHub", url: "https://github.com.example.org/no" }],
  });
  const unknown = run(sha("c"), "unknown", { message: "stopped reporting", checks: [{ name: "unit", state: "unknown", time: "time not recorded", where: "computer", url: null }] });
  await open(page, answer("2 failing", [failing, run(sha("b"), "running"), unknown, run(sha("d"), "passed")], "GitHub answer 2m ago"));
  await chip(page).click();
  const list = drawer(page).locator(".check-run");
  await expect(list).toHaveCount(4);
  expect(await list.evaluateAll(rows => rows.map(row => (row as HTMLElement).dataset.checkCommit))).toEqual([sha("a"), sha("b"), sha("c"), sha("d")]);
  await expect(list.first()).toContainText("<img src=x onerror=alert(1)>");
  await expect(list.first().locator("img")).toHaveCount(0);
  await expect(list.first()).toContainText("Third story");
  await expect(list.first()).toContainText(sha("a").slice(0, 7));
  await expect(list.first()).toContainText("GitHub");
  await expect(list.first()).toContainText("2m ago");
  await expect(list.first().getByRole("link", { name: /PR #9/ })).toHaveAttribute("href", `${github}/pull/9`);
  await expect(list.first().getByRole("link", { name: "lint" })).toHaveAttribute("href", `${github}/actions/runs/2`);
  await expect(list.first().getByRole("link", { name: "unsafe" })).toHaveCount(0);
  await expect(list.first()).toContainText("lintfailed12s");
  await expect(list.nth(2)).toContainText("stopped reporting");
  await expect(list.nth(2)).toContainText("computer");
});

test("a_story_names_its_checks_and_opens_them", async ({ page }) => {
  const summary = "5 of 7 passed, 2 running, on computer";
  const target = run(sha("f"), "running", { summary, stories: [{ id: story, title: "Third story" }] });
  const rows = [...["a", "b", "c", "d", "e"].map(digit => run(sha(digit), "failed")), target];
  await open(page, answer("5 failing · Running 2 of 7", rows, "", { [story]: { commit: target.commit, summary } }));
  await page.evaluate(id => openNode(DATA.nodes.findIndex(node => node.id === id)), story);
  const line = drawer(page).getByRole("button", { name: `Checks · ${summary}` });
  await expect(line).toBeVisible();
  await line.click();
  await expect(drawer(page).locator(`[data-check-commit="${target.commit}"]`)).toBeFocused();
  await expect(drawer(page).locator(".check-run")).toHaveCount(1);
  await expect(drawer(page)).toContainText(summary);
});

test("an_unknown_answer_is_never_shown_as_passed", async ({ page }) => {
  await open(page, answer("", [run(sha("a"), "unknown", {
    where: "GitHub", summary: "1 unknown, on GitHub", message: "GitHub answer 12m ago · stale (unknown)",
    checks: [{ name: "lint", state: "unknown", time: "7s", where: "GitHub", url: null }],
  })], "GitHub answer 12m ago · GitHub: not signed in"));
  await expect(chip(page)).toHaveCount(0);
  await page.locator("#viewmenu > summary").click();
  await page.locator("#checks-menu").click();
  await expect(drawer(page)).toContainText("not signed in");
  await expect(drawer(page)).toContainText("stale (unknown)");
  await expect(drawer(page)).not.toContainText("passed");
});

test("an_answer_that_fails_is_not_an_empty_list", async ({ page }) => {
  await page.clock.install();
  await open(page, answer("1 failing", [run(sha("a"), "failed")]));
  await chip(page).click();
  await page.unroute("**/api/checks");
  await page.route("**/api/checks", route => route.abort());
  await page.clock.runFor(31000);
  await expect(drawer(page)).toContainText("The checks could not be read.");
  await expect(drawer(page)).not.toContainText("No check runs reported.");
});

test("the_list_takes_the_place_of_a_story_being_read", async ({ page }) => {
  await open(page, answer("1 failing", [run(sha("a"), "failed")]));
  await page.evaluate(id => openNode(DATA.nodes.findIndex(node => node.id === id)), story);
  await page.evaluate(id => {
    const button = Object.assign(document.createElement("button"), { textContent: "Read" });
    button.dataset.openQuestionStory = id;
    document.getElementById("dbody")!.append(button);
    button.click();
  }, story);
  await expect(page.locator(".storyreader")).toBeVisible();
  await chip(page).click();
  await expect(page.locator(".storyreader")).toHaveCount(0);
  await expect(drawer(page).locator(".check-run")).toBeVisible();
  expect(await page.locator("#dbody").evaluate(node => (node as HTMLElement).inert)).toBe(false);
});
