import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";

// Story: product-spec/stories/forest-map.md
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 4_000 });

const canvas = (page: Page) => page.locator(".forest-map canvas");
const drawn = (page: Page) => expect(canvas(page)).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && message.text().includes("Vizzer")) errors.push(message.text()); });
  return errors;
};
const open = async (page: Page, path = "/map-forest.html") => {
  await page.goto(`${path}#forest`);
  await expect(page.locator(".forest")).toBeVisible();
};
const pixels = (page: Page) => canvas(page).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL());
const seeds = (page: Page) => page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith("vizzer:forest-seeds:")) ?? "none"));

test("forest_opens_from_the_views_menu_and_from_a_file", async ({ page }, info) => {
  const file = info.outputPath("forest.html");
  writeFileSync(file, await (await page.request.get("/map-forest.html")).text());
  for (const address of ["/map-forest.html", pathToFileURL(file).href]) {
    await page.goto(address);
    await page.locator("#viewsbutton").click();
    await page.locator('#viewmenu [data-view="forest"]').click();
    await drawn(page);
    await expect(page.locator(".forest-list li")).toHaveCount(7);
    await expect(page.locator(".forest-text")).toHaveText("“Archive” is the barest grove: 7 of 17 stories wait for something unfinished.");
  }
});

test("list_and_map_do_not_overlap", async ({ page }) => {
  await open(page);
  for (const [width, height] of [[1440, 900], [1000, 800], [390, 780]] as const) {
    await page.setViewportSize({ width, height });
    for (const panel of width > 760 ? [false, true] : [false]) {
      if (panel) await page.evaluate(() => VizzerTestDriver.open(0));
      // Two frames for the new size to settle, then all boxes from one layout.
      const [list, map, foot, search] = await page.evaluate(async () => {
        for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
        return [".forest-list", ".forest-map", ".forest-foot", "#search"].map((name) => {
          const { x, y, width, height } = document.querySelector(name)!.getBoundingClientRect();
          return { x, y, width, height };
        });
      }) as [DOMRect, DOMRect, DOMRect, DOMRect];
      const apart = (a: typeof list, b: typeof list) => a.x + a.width <= b.x + 0.5 || b.x + b.width <= a.x + 0.5 || a.y + a.height <= b.y + 0.5 || b.y + b.height <= a.y + 0.5;
      for (const [one, other, name] of [[list, map, "list and map"], [list, foot, "list and text"], [map, foot, "map and text"], [search, list, "search and list"], [search, map, "search and map"]] as const) {
        expect(apart(one, other), `${name} at ${width} px${panel ? " with the panel" : ""}`).toBe(true);
      }
      expect(Math.min(map.width, map.height), `the map at ${width} px`).toBeGreaterThan(180);
      if (panel) {
        const side = (await page.locator("#dossier").boundingBox())!;
        expect(apart(map, side) && apart(foot, side)).toBe(true);
        await page.locator("#close").click();
      }
    }
  }
});

test("leaf_marks_match_the_status", async ({ page }) => {
  // Counts what the page paints for the leaves: a finished one has a faint fill, a waiting one a dotted twig.
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { fill, setLineDash } = paint;
    const seen = Object.assign(window, { marks: { filled: 0, leaves: 0, dotted: 0 } }).marks;
    paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
      if (rest[0] instanceof Path2D) seen[this.globalAlpha < 1 ? "filled" : "leaves"] += 1;
      return (fill as (...all: unknown[]) => void).apply(this, rest);
    } as typeof fill;
    paint.setLineDash = function (this: CanvasRenderingContext2D, dash: number[]) { if (dash.length) seen.dotted += 1; setLineDash.call(this, dash); };
  });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await open(page);
  await drawn(page);
  const { marks, stories } = await page.evaluate(() => {
    const delivery = VizzerTestDriver.data().nodes.filter((node) => !node.foundation && (node.role || "delivery") === "delivery");
    return { marks: (window as unknown as { marks: { filled: number; leaves: number; dotted: number } }).marks, stories: { all: delivery.length, done: delivery.filter((node) => node.g === "shipped").length } };
  });
  expect(marks.leaves).toBe(stories.all);
  expect(marks.filled).toBe(stories.done);
  expect(marks.dotted).toBeGreaterThan(0);
  const rows = await page.locator(".forest-list li").allInnerTexts();
  expect(rows).toHaveLength(7);
  expect(rows[0]!.split(/\s*\n\s*/)).toEqual(["1", "Archive", "8 of 17"]);
  const light = await pixels(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => pixels(page)).not.toBe(light);
});

test("new_land_is_kept_for_the_project", async ({ page }) => {
  const errors = errorsOf(page);
  await open(page);
  await drawn(page);
  const first = await pixels(page);
  await page.reload();
  await drawn(page);
  expect(await pixels(page), "the same project gives the same drawing").toBe(first);
  await page.getByRole("button", { name: "New land" }).click();
  await expect.poll(() => pixels(page), { timeout: 15_000 }).not.toBe(first);
  await drawn(page);
  const [chosen, kept] = [await pixels(page), await seeds(page)];
  expect(JSON.parse(kept!)).toEqual({ land: expect.stringMatching(/^[a-z0-9]{8}$/), trees: "forest-fixture" });
  await page.reload();
  await drawn(page);
  expect(await seeds(page)).toBe(kept);
  expect(await pixels(page)).toBe(chosen);
  // The same project at another address keeps its own land.
  await page.route("**/other/map-forest.html", async (route) => route.fulfill({ response: await page.request.get("/map-forest.html") }));
  await open(page, "/other/map-forest.html");
  await drawn(page);
  expect(await pixels(page)).toBe(first);
  expect(errors).toEqual([]);
});

test("projects_without_capabilities_or_stories_open", async ({ page }) => {
  const errors = errorsOf(page);
  await open(page, "/map-flat.html");
  await drawn(page);
  await expect(page.locator(".forest-list li")).toHaveCount(1);
  await expect(page.locator(".forest-name")).toHaveText("flat fixture");
  await open(page, "/map-empty.html");
  await expect(page.locator(".forest")).toHaveText("No delivery stories in this project.");
  await expect(page.locator("#viewempty")).toBeHidden();
  await expect(canvas(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("filters_that_leave_nothing_say_so", async ({ page }) => {
  await open(page);
  await drawn(page);
  await page.locator("#filtermenu summary").click();
  const on = page.locator("#chips .chip[data-group].on");
  for (let left = await on.count(); left; left -= 1) await on.first().click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#viewempty")).toHaveText("No items match the current filters.");
  await expect(page.locator("#viewempty")).toBeVisible();
  await expect(canvas(page)).toBeHidden();
  await expect(page.locator(".forest-list li")).toHaveCount(7);
});

test("the_forest_opens_without_browser_storage", async ({ page }) => {
  const errors = errorsOf(page);
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("refused", "SecurityError"); } }));
  await open(page);
  await drawn(page);
  const first = await pixels(page);
  await page.getByRole("button", { name: "New land" }).click();
  await expect.poll(() => pixels(page), { timeout: 15_000 }).not.toBe(first);
  expect(errors).toEqual([]);
});

test("a_resize_while_drawing_fits_the_new_size", async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 1100, height: 700 });
  await drawn(page);
  await expect.poll(() => canvas(page).evaluate((sheet: HTMLCanvasElement) => [sheet.width - Math.round(sheet.clientWidth * devicePixelRatio), sheet.height - Math.round(sheet.clientHeight * devicePixelRatio)])).toEqual([0, 0]);
});

test("leaving_before_it_is_drawn_stops_the_work", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto("/constellation.html#forest");
  await page.evaluate(() => { location.hash = "#dashboard"; });
  await expect(page.locator("html")).toHaveAttribute("data-view", "dashboard");
  const shown = await page.locator("#viewpanel").innerText();
  await page.waitForTimeout(1_500);
  await expect(canvas(page)).toHaveCount(0);
  expect(await page.locator("#viewpanel").innerText()).toBe(shown);
  expect(errors).toEqual([]);
});

test("a_story_outside_the_forest_says_so", async ({ page }) => {
  await open(page);
  const index = await page.evaluate(() => VizzerTestDriver.data().nodes.findIndex((node) => node.role === "reference"));
  await page.evaluate((at) => VizzerTestDriver.open(at), index);
  await expect(page.locator(".forest-text")).toContainText("“House rules” is not in the forest, because it is not a delivery story.");
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.locator("#close").click();
  await expect(page.locator(".forest-text")).not.toContainText("House rules");
});

declare const VizzerTestDriver: { open(index: number): void; data(): { nodes: { role?: string; g?: string; foundation?: boolean }[] } };
