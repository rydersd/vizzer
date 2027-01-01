import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";

// Story: product-spec/stories/peaks-map.md
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 4_000 });

declare const VizzerTestDriver: { open(index: number): void; data(): { nodes: { role?: string; g?: string; foundation?: boolean }[] } };

const canvas = (page: Page) => page.locator(".peaks-map canvas");
const drawn = (page: Page) => expect(canvas(page)).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
const errorsOf = (page: Page) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && message.text().includes("Vizzer")) errors.push(message.text()); });
  return errors;
};
const open = async (page: Page, path = "/map-forest.html") => {
  await page.goto(`${path}#peaks`);
  await expect(page.locator(".peaks")).toBeVisible();
};
const pixels = (page: Page) => canvas(page).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL());
const seeds = (page: Page) => page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((key) => key.startsWith("vizzer:peaks-seeds:")) ?? "none"));

test("peaks_opens_from_the_submenu_and_from_a_file", async ({ page }, info) => {
  const file = info.outputPath("peaks.html");
  writeFileSync(file, await (await page.request.get("/map-forest.html")).text());
  for (const address of ["/map-forest.html", pathToFileURL(file).href]) {
    await page.goto(address);
    await page.locator("#viewsbutton").click();
    await page.locator('#viewmenu [data-view="peaks"]').click();
    await drawn(page);
    expect(new URL(page.url()).hash).toBe("#peaks");
    await expect(page.locator(".peaks-list li")).toHaveCount(7);
    expect((await page.locator(".peaks-list li").first().innerText()).split(/\s*\n\s*/)).toEqual(["1", "Archive", "8 of 17"]);
    await expect(page.locator(".peaks-text")).toHaveText("“Archive” has the most left: 9 of 17 stories are not finished.");
  }
});

test("finished_and_unfinished_stones_differ_in_outline", async ({ page }) => {
  // Counts what the page paints for the stones: each has one see-through body, and only an unfinished one a dotted line.
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { fill, setLineDash } = paint;
    const seen = Object.assign(window, { marks: { bodies: {} as Record<string, number>, dotted: 0 } }).marks;
    const ours = (context: CanvasRenderingContext2D) => context.canvas.parentElement?.className === "peaks-map";
    paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
      if (ours(this) && this.globalAlpha < 1) seen.bodies[this.globalAlpha.toFixed(2)] = (seen.bodies[this.globalAlpha.toFixed(2)] ?? 0) + 1;
      return (fill as (...all: unknown[]) => void).apply(this, rest);
    } as typeof fill;
    paint.setLineDash = function (this: CanvasRenderingContext2D, dash: number[]) { if (ours(this) && dash.length) seen.dotted += 1; setLineDash.call(this, dash); };
  });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await open(page);
  await drawn(page);
  const { marks, all, done } = await page.evaluate(() => {
    const delivery = VizzerTestDriver.data().nodes.filter((node) => !node.foundation && (node.role || "delivery") === "delivery");
    return { marks: (window as unknown as { marks: { bodies: Record<string, number>; dotted: number } }).marks, all: delivery.length, done: delivery.filter((node) => node.g === "shipped").length };
  });
  // The page may paint more than once while it settles, each time every stone.
  const times = marks.dotted / (all - done);
  expect(times).toBeGreaterThanOrEqual(1);
  expect(marks.bodies).toEqual({ "0.62": done * times, "0.40": (all - done) * times });
  const light = await pixels(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => pixels(page)).not.toBe(light);
});

test("list_and_map_do_not_overlap", async ({ page }) => {
  await open(page);
  for (const [width, height] of [[1440, 900], [1000, 800], [390, 780]] as const) {
    await page.setViewportSize({ width, height });
    for (const panel of width > 760 ? [false, true] : [false]) {
      if (panel) await page.evaluate(() => VizzerTestDriver.open(0));
      const boxes = await page.evaluate(async () => {
        for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
        return [".peaks-list", ".peaks-map", ".peaks-foot", "#search", "#dossier.open"].flatMap((name) => {
          const element = document.querySelector(name);
          if (!element) return [];
          const { left, right, top, bottom } = element.getBoundingClientRect();
          return [{ name, left, right, top, bottom }];
        });
      });
      expect(boxes).toHaveLength(panel ? 5 : 4);
      boxes.forEach((one, i) => boxes.slice(i + 1).forEach((other) => {
        const apart = one.right <= other.left + 0.5 || other.right <= one.left + 0.5 || one.bottom <= other.top + 0.5 || other.bottom <= one.top + 0.5;
        expect(apart, `${one.name} and ${other.name} at ${width} px`).toBe(true);
      }));
      const map = boxes[1]!;
      expect(Math.min(map.right - map.left, map.bottom - map.top), `the map at ${width} px`).toBeGreaterThan(180);
      if (panel) await page.locator("#close").click();
    }
  }
});

test("new_land_and_new_stones_are_kept_for_the_project", async ({ page }) => {
  const errors = errorsOf(page);
  await open(page);
  await drawn(page);
  const first = await pixels(page);
  await page.reload();
  await drawn(page);
  expect(await pixels(page), "the same project gives the same drawing").toBe(first);
  let before = first;
  for (const [button, which] of [["New land", "land"], ["New stones", "stones"]] as const) {
    await page.getByRole("button", { name: button }).click();
    await expect.poll(() => pixels(page), { timeout: 15_000 }).not.toBe(before);
    await drawn(page);
    before = await pixels(page);
    expect(JSON.parse((await seeds(page))!)[which]).toMatch(/^[a-z0-9]{8}$/);
  }
  await page.reload();
  await drawn(page);
  expect(await pixels(page)).toBe(before);
  // The same project at another address keeps its own.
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
  await expect(page.locator(".peaks-list li")).toHaveCount(1);
  await expect(page.locator(".peaks-name")).toHaveText("flat fixture");
  await open(page, "/map-empty.html");
  await expect(page.locator(".peaks")).toHaveText("No delivery stories in this project.");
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
  await expect(page.locator(".peaks-list li")).toHaveCount(7);
});

test("peaks_opens_without_browser_storage", async ({ page }) => {
  const errors = errorsOf(page);
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("refused", "SecurityError"); } }));
  await open(page);
  await drawn(page);
  const first = await pixels(page);
  await page.getByRole("button", { name: "New land" }).click();
  await expect.poll(() => pixels(page), { timeout: 15_000 }).not.toBe(first);
  expect(errors).toEqual([]);
});

test("leaving_or_resizing_while_it_is_drawn", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto("/constellation.html#peaks");
  await page.evaluate(() => { location.hash = "#dashboard"; });
  await expect(page.locator("html")).toHaveAttribute("data-view", "dashboard");
  await page.waitForTimeout(1_500);
  await expect(canvas(page)).toHaveCount(0);
  await open(page);
  await page.setViewportSize({ width: 1100, height: 700 });
  await drawn(page);
  await expect.poll(() => canvas(page).evaluate((sheet: HTMLCanvasElement) => [sheet.width - Math.round(sheet.clientWidth * devicePixelRatio), sheet.height - Math.round(sheet.clientHeight * devicePixelRatio)])).toEqual([0, 0]);
  expect(errors).toEqual([]);
});

test("a_story_that_is_no_stone_says_so", async ({ page }) => {
  await open(page);
  const index = await page.evaluate(() => VizzerTestDriver.data().nodes.findIndex((node) => node.role === "reference"));
  await page.evaluate((at) => VizzerTestDriver.open(at), index);
  await expect(page.locator(".peaks-text")).toContainText("“House rules” is not on a peak, because it is not a delivery story.");
  await page.locator("#close").click();
  await expect(page.locator(".peaks-text")).not.toContainText("House rules");
  // A project whose only item is a document says it too.
  await page.route("**/only-rules.html", async (route) => {
    const body = await (await page.request.get("/map-empty.html")).text(), nodes = '"nodes":[]';
    const at = body.replace(/"nodes":\s*\[\]/, nodes);
    expect(at).toContain(nodes);
    await route.fulfill({ contentType: "text/html", body: at.replace(nodes, '"nodes":[{"id":"doc:rules","t":"House rules","g":"unknown","role":"reference"}]') });
  });
  await open(page, "/only-rules.html");
  await page.evaluate(() => VizzerTestDriver.open(0));
  await expect(page.locator(".peaks")).toContainText("No delivery stories in this project.");
  await expect(page.locator(".peaks")).toContainText("“House rules” is not on a peak, because it is not a delivery story.");
});
