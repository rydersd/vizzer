import { expect, test } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";

declare const RENDER_ID: string;

const panel = (page: Parameters<typeof openDeterministicConstellation>[0]) => page.locator("#viewpanel");

test("test_journey_route_and_task_switch", async ({ page }) => {
  await openDeterministicConstellation(page, "/map-full.html", "light");
  await page.evaluate(() => { location.hash = "#journeys?plan=route-one&step=step-2&mode=user"; });

  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Do step 2");
  await panel(page).getByRole("link", { name: "Technical tasks" }).evaluate((link) => (link as HTMLElement).click());
  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 2");
  expect(await page.evaluate(() => location.hash)).toBe("#journeys?plan=route-one&step=step-2&mode=task");

  await panel(page).getByRole("link", { name: "Route two" }).first().evaluate((link) => (link as HTMLElement).click());
  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 1");
  expect(await page.evaluate(() => location.hash)).toBe("#journeys?plan=route-two&step=step-1&mode=task");
});

test("test_journey_deep_link_keeps_step_story_and_open_checks", async ({ page }) => {
  await openDeterministicConstellation(page, "/map-full.html#journeys?plan=route-one&step=step-2&mode=task", "light");
  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 2");
  await panel(page).locator(".jm-story").first().evaluate((button) => (button as HTMLElement).click());
  await expect(page.locator("html")).toHaveClass(/dossier-open/);
  await expect(page.locator(".jm-uses a").first()).toHaveAttribute("href", /plan=route-one/);
  await expect(page.locator(".deeplink input")).toHaveValue(/#journeys\?plan=route-one&step=step-2&mode=task&story=story%3Afull-03$/);

  await page.evaluate(() => { location.hash = "#journeys?plan=route-one&step=step-2&mode=gaps"; });
  await expect(panel(page).locator('.jm-check[data-state="pending"]')).toHaveCount(3);
  await expect(panel(page).locator('.jm-check[data-state="covered"]')).toHaveCount(0);
  await expect(panel(page).locator(".jm-test").first()).toContainText("Look closely");
});

test("returning_to_a_review_address_shows_its_row_again", async ({ page }) => {
  const steps = Array.from({ length: 30 }, (_, at) => ({ id: `s${at}`, instruction: `Step ${at}`, expected: "Done", mode: "manual" }));
  const row = (id: string) => ({ id, title: id, source: { itemId: "story:full-02" }, runCount: 0, definitionOfDone: ["Done"], steps, latest: {} });
  await openDeterministicConstellation(page, "/map-full.html", "light");
  const renderId = await page.evaluate(() => RENDER_ID);
  await page.route("**/api/reviews", (route) => route.fulfill({ json: { renderId, csrfToken: "t",
    plans: [{ id: "ink", title: "Ink", revision: 1, fingerprint: "f", rows: ["one", "two", "three"].map(row) }] } }));
  const go = (hash: string) => page.evaluate((next) => { location.hash = next; }, hash);
  await go("#reviews?plan=ink&row=three");
  await page.evaluate(() => (window as unknown as { loadReviewContext(): Promise<void> }).loadReviewContext());
  const wanted = panel(page).locator('details[data-review-row="three"] summary');
  const place = () => panel(page).evaluate((node) => node.scrollTop);
  await expect(wanted).toBeAttached();
  await expect.poll(place).toBeGreaterThan(0);
  const shown = await place();
  // A refresh of the service must not pull the reader back.
  await panel(page).evaluate((node) => { node.scrollTop = 0; });
  await page.evaluate(() => (window as unknown as { loadReviewContext(): Promise<void> }).loadReviewContext());
  expect(await place()).toBe(0);
  await go("#dashboard");
  await go("#reviews?plan=ink&row=three");
  await expect.poll(place).toBe(shown);
});
