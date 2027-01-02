import { expect, test } from "@playwright/test";
import { resize } from "./resize";

// Story: product-spec/stories/hub-hide-and-group-projects.md
const question = {
  id: "question:q", storyId: "story:q", storyStatus: "known", prompt: "Which way?", options: [],
  recommendation: {}, default: "", folder: "", reason: "", url: null, openedAt: null,
};
const project = (name: string, family: string, openQuestions = 0) => ({
  id: name.toLowerCase(), name, family, hidden: false, root: `/code/${name}`, engineVersion: "1.0",
  state: "stopped", url: null, detail: "", data: "fresh", ageDays: 0, lastRefreshed: null, watch: true,
  release: null, shipped: 1, total: 2, inProgress: 0, blocked: 0, bugs: 0, shippedRecently: 0,
  openQuestions, questions: Array(openQuestions).fill(question), questionError: "", questionUrl: null, refreshError: "",
});

test("projects sit under their family, and a hidden one can be brought back", async ({ page }) => {
  const tin = { ...project("Tin", "metal", 2), questionError: "a folder could not be read" };
  const projects = [tin, project("Zinc", "metal"), project("Alone", "")];
  let works = true, holdNext = false, failNext = false;
  let release = () => {};
  await page.route("**/api/projects", async (route) => {
    if (failNext) {
      failNext = false;
      return route.abort();
    }
    const body = JSON.stringify({
      projects, addCommand: "", watchCommand: null, summary: {
        projects: projects.length, oldOrNoData: 0, openQuestions: { value: 2, projects: 3 },
        inProgress: { value: 0, projects: 3 }, shippedRecently: { value: 0, projects: 3 },
      } });
    if (holdNext) {
      holdNext = false;
      await new Promise<void>((done) => { release = done; });
    }
    await route.fulfill({ contentType: "application/json", body });
  });
  await page.route("**/api/projects/*/*", (route) => {
    const [id, action] = new URL(route.request().url()).pathname.split("/").slice(-2);
    if (!works) return route.fulfill({ status: 500, json: { error: "The change could not be saved: full disk" } });
    projects.find((item) => item.id === id)!.hidden = action === "hide";
    return route.fulfill({ json: { hidden: action === "hide" } });
  });
  await page.goto("/hub.html");
  const list = page.locator("#projects"), hidden = page.locator("#hidden"), questions = page.locator("#questions");
  const cards = list.locator(".project");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("metal family");
  await expect(cards.nth(1)).toContainText("metal family");
  await expect(cards.nth(2)).toContainText("Alone");
  await cards.first().getByRole("button", { name: "Tin", exact: true }).click();
  await expect(hidden).toBeHidden();
  await expect(questions).toContainText("Tin");

  const hide = page.getByRole("button", { name: "Hide Tin", exact: true });
  works = false;
  await hide.click();
  await expect(page.getByRole("status")).toHaveText("The change could not be saved: full disk");
  await expect(hide).toBeVisible();

  // An answer from before the change arrives last and does not bring the project back.
  works = true;
  holdNext = true;
  await expect.poll(() => holdNext, { timeout: 10_000 }).toBe(false);
  await hide.focus();
  await page.keyboard.press("Enter");
  await expect(hide).toHaveCount(0);
  await expect(page.getByRole("status")).toBeEmpty();
  await expect(questions).not.toContainText("Tin");
  const fold = hidden.locator("summary");
  await expect(fold).toHaveText("1 hidden project · at least 2 open questions");
  await expect(fold).toBeFocused();
  const late = page.waitForResponse("**/api/projects");
  release();
  await (await late).finished();
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await expect(hide).toHaveCount(0);
  await expect(fold).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(hidden.getByRole("listitem")).toContainText("Tin");
  await expect(hidden.getByRole("listitem")).toContainText("a folder could not be read");

  // The list stays folded out while the page keeps itself up to date.
  projects[1].inProgress = 7;
  await expect(list).toContainText("7 in progress", { timeout: 10_000 });
  const show = hidden.getByRole("button", { name: "Show Tin", exact: true });
  await expect(show).toBeVisible();
  await resize(page, { width: 390, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await show.press("Enter");
  await expect(page.locator("#projects .project").getByRole("button", { name: "Tin", exact: true })).toBeFocused();
  await expect(hidden).toBeHidden();
  await page.locator("#projects .project").getByRole("button", { name: "Tin", exact: true }).click();

  // The change is saved but the list does not answer; the older answer still loses. Focus
  // the reader moved meanwhile stays where they put it.
  holdNext = true;
  await expect.poll(() => holdNext, { timeout: 10_000 }).toBe(false);
  let saved = () => {};
  await page.route("**/api/projects/tin/hide", async (route) => {
    await new Promise<void>((done) => { saved = done; });
    failNext = true;
    await route.fallback();
  });
  await hide.focus();
  await page.keyboard.press("Enter");
  await resize(page, { width: 1200, height: 800 }); // on a phone the details cover the menu
  await page.getByLabel("Theme").focus();
  await expect.poll(() => { saved(); return failNext === false && tin.hidden; }).toBe(true);
  release();
  await expect(hide).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByLabel("Theme")).toBeFocused();
});
