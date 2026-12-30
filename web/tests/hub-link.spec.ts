import { expect, test } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";

// Story: product-spec/stories/back-to-all-projects.md
const HUB = "http://127.0.0.1:8099/";

test("the map links back to the hub only while one is running", async ({ page }) => {
  let url = "";
  await openDeterministicConstellation(page, "/map-full.html", "dark");
  await page.route("**/api/project-hub", (route) => route.fulfill({ json: { url } }));
  const link = page.locator("#title").getByRole("link", { name: "Projects", exact: true });
  const answered = () => page.waitForResponse("**/api/project-hub").then((response) => response.finished());
  await Promise.all([answered(), page.reload()]);
  await expect(link).toHaveCount(0);

  // A map that stays on screen follows the hub as it starts, stops and starts again.
  for (const [now, count] of [[HUB, 1], ["", 0], [HUB, 1]] as const) {
    url = now;
    await Promise.all([answered(), page.clock.runFor(10_000)]);
    await expect(link).toHaveCount(count);
  }
  await expect(link).toHaveAttribute("href", HUB);

  // A slow answer holds back the next question, so answers cannot arrive out of order.
  let asked = 0;
  let answer = () => {};
  await page.route("**/api/project-hub", async (route) => {
    asked += 1;
    await new Promise<void>((done) => { answer = done; });
    await route.fulfill({ json: { url: "" } });
  });
  await page.clock.runFor(10_000);
  await expect.poll(() => asked).toBe(1);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
  await page.evaluate(() => fetch("/local/themes.js")); // any second question would be out by now
  expect(asked).toBe(1);
  answer();
  await expect(link).toHaveCount(0);
  await page.unroute("**/api/project-hub");
  await page.route("**/api/project-hub", (route) => route.fulfill({ json: { url: HUB } }));
  await page.clock.runFor(10_000);
  await page.setViewportSize({ width: 390, height: 800 });
  const box = (await link.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(await link.evaluate((a) => {
    const title = a.closest("#title")!.getBoundingClientRect(), own = a.getBoundingClientRect();
    return own.right <= title.right + 1;
  })).toBe(true);
  await page.evaluate(() => { location.hash = "dashboard"; });
  await expect(link).toBeVisible();

  await page.route(HUB, (route) => route.fulfill({ contentType: "text/html", body: "<h1>Hub</h1>" }));
  await link.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(HUB);
});
