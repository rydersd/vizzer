import { expect, test, type Locator } from "@playwright/test";

test("an_area_opens_to_its_stories_and_their_reasons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/testing.html");
  const areas = page.getByRole("table");
  await expect(areas.getByRole("columnheader", { name: "Machines" })).toBeVisible();
  await expect(areas.getByRole("columnheader", { name: "You" })).toBeVisible();
  await expect(areas.getByRole("button", { name: /Draw 0000/ })).toHaveCount(0);
  const open = areas.getByRole("button", { name: /Drawing/ });
  await open.focus();
  await page.keyboard.press("Enter");
  const story = areas.getByRole("button", { name: /Draw 0000/ });
  await expect(story).toBeVisible();
  await story.focus();
  await page.keyboard.press("Enter");
  await expect(areas.getByText("tests/test_draw.py::test_missing")).toBeVisible();
  await expect(areas.getByText("the named test does not exist", { exact: true })).toBeVisible();
  await expect(areas.getByRole("link", { name: "Open story in map" })).toHaveAttribute("href", "constellation.html#constellation?story=story%3Adraw-0000");
  await expect(page.getByRole("link", { name: "Start testing" })).toHaveAttribute("href", "constellation.html#reviews");
  await expect(page.getByRole("button", { name: "Show 3 more" })).toBeVisible();
  await page.getByRole("button", { name: "Show 3 more" }).click();
  await expect(page.getByRole("button", { name: /Draw 0013/ }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(areas.getByText("the named test does not exist", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("opens_within_60_ms_with_1300_stories", async ({ page }) => {
  await page.goto("/testing.html");
  const size = await page.evaluate(() => {
    const data = JSON.parse(document.getElementById("vizzer-props")!.textContent!);
    const groups = Object.values(data.resultGroups) as unknown[][];
    return { stories: Object.keys(data.stories).length, results: groups.reduce((n, group) => n + group.length, 0) };
  });
  expect(size).toEqual({ stories: 1300, results: 20000 });
  const elapsed = await page.evaluate(() => {
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    return navigation.domContentLoadedEventEnd - navigation.responseEnd;
  });
  expect(elapsed).toBeLessThan(60);
  const areas = page.getByRole("table");
  await expect(areas.locator(".testing-story")).toHaveCount(0);
  // Every kind of reaction: an area, a figure, a story, a longer list and the next page.
  const react = async (button: Locator) => {
    const label = await button.textContent() ?? "";  // a click may change it
    const elapsed = await button.evaluate(async element => {
      const start = performance.now();
      (element as HTMLButtonElement).click();
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return performance.now() - start;
    });
    expect(elapsed, label).toBeLessThan(60);
  };
  await react(areas.getByRole("button", { name: /Drawing/ }));
  await expect(areas.locator(".testing-story")).toHaveCount(50);
  await react(areas.getByRole("button", { name: "Next" }));
  await expect(areas.getByText("51–100 of 1300")).toBeVisible();
  await react(areas.locator(".testing-story-toggle").first());
  await expect(areas.getByRole("link", { name: "Open story in map" })).toBeVisible();
  await react(areas.getByRole("button", { name: /1286 passed/ }).first());
  await expect(areas.locator(".testing-story")).toHaveCount(50);
  await react(page.getByRole("button", { name: "Show 3 more" }));
  await react(page.getByRole("button", { name: /no recorded check by you/ }));
});

test("results_show_where_when_and_on_which_commit", async ({ page }) => {
  await page.goto("/testing.html");
  const areas = page.getByRole("table");
  const linux = areas.locator(".testing-target").filter({ hasText: "linux" });
  const mac = areas.locator(".testing-target").filter({ hasText: "mac" });
  await expect(mac.getByRole("button", { name: "1286 passed" })).toBeVisible();
  await expect(linux.getByRole("button", { name: "1 failed" })).toBeVisible();
  await expect(linux.getByRole("button", { name: /passed/ })).toHaveCount(0);
  await linux.getByRole("button", { name: "1 failed" }).click();
  await expect(areas.locator(".testing-story")).toHaveCount(1);
  await areas.getByRole("button", { name: /Draw 0014/ }).click();
  await expect(areas.getByText("linux: failed", { exact: true })).toBeVisible();
  await expect(areas.getByText("mac: passed", { exact: true })).toBeVisible();
  await expect(areas.getByText(/test_line_0 · failed on linux, 2026-12-30 12:00 UTC · commit [0-9a-f]{7} · 0.25 s/)).toBeVisible();
  await expect(areas.getByText(/test_line_0 · passed on mac, 2026-12-30 12:00 UTC · commit [0-9a-f]{7} · 0.25 s/)).toBeVisible();
  await expect(areas.getByText(/test_line_1 · failed on linux/)).toHaveCount(0);
  await expect(page.getByText(/No results are recorded yet/)).toHaveCount(0);
  await mac.getByRole("button", { name: "1286 passed" }).click();
  await expect(areas.locator(".testing-story")).toHaveCount(50);
  await page.goto("/testing-empty.html");
  await expect(page.getByText(/No results are recorded yet/)).toHaveCount(1);
  await expect(areas.getByRole("button", { name: /passed/ })).toHaveCount(0);
  await expect(areas.getByRole("button", { name: "1286 not run" })).toBeVisible();
});
