import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { expect, test, type Browser, type Page } from "@playwright/test";
import { skipForestKey } from "./forest-key-setup";

test.beforeEach(async ({ page }, info) => { if (!info.titlePath.includes("forest key")) await skipForestKey(page); });

// Stories: product-spec/stories/forest-map.md, forest-themes.md, forest-turn.md, forest-zoom.md, forest-enter-a-grove.md, forest-point-at-a-leaf.md, forest-select-a-story.md, forest-what-a-grove-needs.md, forest-filters.md, forest-list-of-stories.md, forest-leaf-sizes.md, forest-large-projects.md
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 4_000 });

const canvas = (page: Page) => page.locator(".forest-map canvas[role]");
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

/** Counts what the page paints for the leaves: a finished one has a faint fill, a waiting one a dotted twig. */
const countMarks = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { fill, setLineDash } = paint;
  const seen = Object.assign(window, { marks: { filled: 0, leaves: 0, dotted: 0 } }).marks;
  paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
    if (rest[0] instanceof Path2D) seen[this.globalAlpha < 1 ? "filled" : "leaves"] += 1;
    return (fill as (...all: unknown[]) => void).apply(this, rest);
  } as typeof fill;
  paint.setLineDash = function (this: CanvasRenderingContext2D, dash: number[]) { if (dash.length) seen.dotted += 1; setLineDash.call(this, dash); };
});
const marksAndStories = (page: Page) => page.evaluate(() => {
  const delivery = VizzerTestDriver.data().nodes.filter((node) => !node.foundation && (node.role || "delivery") === "delivery");
  return { marks: (window as unknown as { marks: { filled: number; leaves: number; dotted: number } }).marks, stories: { all: delivery.length, done: delivery.filter((node) => node.g === "shipped").length } };
});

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
  await countMarks(page);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await open(page);
  await drawn(page);
  const { marks, stories } = await marksAndStories(page);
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

test("states_can_be_told_apart_without_color", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await countMarks(page);
  await open(page);
  await drawn(page);
  const colors = ["ready", "foundation", "parked", "shipped", "specced", "active", "conflict", ...[1, 2, 3, 4, 5, 6].map((i) => `agent-trail-${i}`)];
  await page.addStyleTag({ content: `:root:root:root{--bg:#ffffff;--ink:#111111;${colors.map((name) => `--${name}:#777777`).join(";")}}` });
  await page.evaluate(() => {
    Object.assign((window as unknown as { marks: object }).marks, { filled: 0, leaves: 0, dotted: 0 });
    document.documentElement.dataset.theme = "light";
  });
  await expect.poll(async () => (await marksAndStories(page)).marks.leaves).toBeGreaterThan(0);
  const { marks, stories } = await marksAndStories(page);
  expect(marks).toMatchObject({ leaves: stories.all, filled: stories.done });
  expect(marks.dotted).toBeGreaterThan(0);
  const colored = await canvas(page).evaluate((sheet: HTMLCanvasElement) => {
    const { data } = sheet.getContext("2d")!.getImageData(0, 0, sheet.width, sheet.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 200 && Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - Math.min(data[i]!, data[i + 1]!, data[i + 2]!) > 8) count += 1;
    return count;
  });
  expect(colored, "everything is drawn in ink").toBe(0);
});

test("theme_change_keeps_the_land_and_the_open_story", async ({ page }) => {
  const errors = errorsOf(page);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await open(page);
  await page.getByRole("button", { name: "New land" }).click();
  await drawn(page);
  await page.evaluate(() => VizzerTestDriver.open(0));
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  const choose = async (theme: string) => {
    await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
    // The drawing stays while other lines are made for it.
    await expect(page.locator(".forest-wait")).toHaveCount(0);
    await page.waitForTimeout(100);
    await drawn(page);
  };
  await choose("light");
  const [light, kept, story] = [await pixels(page), await seeds(page), await page.locator("#dossier").innerText()];
  const seen = new Set([light]);
  for (const theme of ["dark", "cyber", "orange", "rez", "slate"]) {
    await choose(theme);
    seen.add(await pixels(page));
    await expect(page.locator("#dossier")).toHaveClass(/open/);
  }
  expect(seen.size, "each theme has its own drawing").toBe(6);
  await choose("light");
  expect(await pixels(page), "the same land, trees and lines come back").toBe(light);
  expect(await seeds(page)).toBe(kept);
  expect(await page.locator("#dossier").innerText()).toBe(story);
  expect(errors).toEqual([]);
});

test("a_theme_may_write_its_colors_in_any_css_way", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const names = ["bg", "ink", "red", "ready", "shipped", "active", "parked"];
  const theme = (id: string, values: string[]) => `:root[data-theme="${id}"]{${names.map((name, i) => `--${name}:${values[i]}`).join(";")}}`;
  await page.addStyleTag({ content: theme("codes", ["#112233", "#e8e9eb", "#ff6347", "#336699", "#44aa66", "#ffcc00", "none"])
    + theme("words", ["#123", "rgb(255 255 255 / 0.9)", "tomato", "hsl(210 50% 40%)", "rgb(68 170 102 / 1)", "#FC0", "transparent"]) });
  const choose = async (name: string) => {
    await page.evaluate((id) => { document.documentElement.dataset.theme = id; }, name);
    await page.waitForTimeout(100);
    await drawn(page);
    return pixels(page);
  };
  const before = await pixels(page), codes = await choose("codes");
  expect(codes).not.toBe(before);
  expect(await choose("words")).toBe(codes);
});

test("a_font_that_arrives_does_not_hold_up_a_new_theme", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "/constellation.html");
  await drawn(page);
  const before = await pixels(page);
  const drawings = await page.evaluate(async () => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
    let count = 0;
    paint.clearRect = function (...box) { if (this.canvas.matches(".forest-map canvas[role]")) count += 1; clearRect.apply(this, box); };
    const font = () => { document.fonts.dispatchEvent(new Event("loadingdone")); return count; };
    const alone = font();
    document.documentElement.dataset.theme = "cyber";
    await Promise.resolve();
    return { alone, waiting: font() };
  });
  expect(drawings, "a font draws by itself, but not before the page shows its new colours").toEqual({ alone: 1, waiting: 1 });
  await expect.poll(() => pixels(page), "the land follows").not.toBe(before);
});

/** Where the land is held while it turns, in pixels of the page: the selected story's leaf, or the land's centre. */
const held = (page: Page) => canvas(page).evaluate(async (sheet: HTMLCanvasElement) => {
  for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  const { left, top } = sheet.getBoundingClientRect(), [x, y] = sheet.dataset.held!.split(" ").map(Number);
  return [x! + left, y! + top] as const;
});
const apart = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const from = (page: Page, side: "above" | "the side") => page.getByRole("button", { name: `From ${side}` });
/** Presses on the map and moves by so much, in steps. */
const dragBy = async (page: Page, across: number, down: number) => {
  const box = (await canvas(page).boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + across, y + down, { steps: 5 });
  await page.mouse.up();
};
/** The leaves as painted in the last drawing: where each starts and how large it is. */
const watchLeaves = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { clearRect, fill } = paint, seen = Object.assign(window, { leaves: [] as number[][] });
  const base = (sheet: HTMLCanvasElement) => sheet.matches(".forest-map canvas[role], .forest-leaves");
  paint.clearRect = function (...box) { if (base(this.canvas)) seen.leaves = []; clearRect.apply(this, box); };
  paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
    if (rest[0] instanceof Path2D && this.globalAlpha === 1 && this.globalCompositeOperation === "source-over" && base(this.canvas)) { const { e, f } = this.getTransform(); seen.leaves.push([e / devicePixelRatio, f / devicePixelRatio]); }
    return (fill as (...all: unknown[]) => void).apply(this, rest);
  } as typeof fill;
});
const nearestLeaf = (page: Page) => canvas(page).evaluate((sheet: HTMLCanvasElement) => {
  const [x, y] = sheet.dataset.held!.split(" ").map(Number);
  return Math.min(...(window as unknown as { leaves: number[][] }).leaves.map(([a, b]) => Math.hypot(a! - x!, b! - y!)));
});
const marksCount = (page: Page) => page.evaluate(() => VizzerTestDriver.data().nodes.filter((node) => !node.foundation && (node.role || "delivery") === "delivery").length);
/** How many pixels of two pictures differ by more than the rounding at the edge of a line. */
const differing = (page: Page, one: Buffer, other: Buffer) => page.evaluate(async (pictures) => {
  const [a, b] = await Promise.all(pictures.map(async (picture) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${picture}`)).blob()), sheet = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
    sheet.drawImage(image, 0, 0);
    return sheet.getImageData(0, 0, image.width, image.height).data;
  }));
  let count = 0;
  for (let i = 0; i < a!.length; i += 4) if ([0, 1, 2].some((part) => Math.abs(a![i + part]! - b![i + part]!) > 45)) count += 1;
  return count;
}, [one.toString("base64"), other.toString("base64")]);
const openLeaf = (page: Page, which: number) => page.evaluate((nth) => {
  const delivery = VizzerTestDriver.data().nodes.flatMap((node, index) => (!node.foundation && (node.role || "delivery") === "delivery" ? [index] : []));
  VizzerTestDriver.open(delivery.at(nth)!);
}, which);

test("dragging_turns_and_tilts", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const first = await pixels(page);
  await dragBy(page, 2, 1);
  await held(page);
  expect(await pixels(page), "a press that hardly moves is no drag").toBe(first);
  const seen = [first];
  for (const [across, down] of [[160, 0], [0, 90]] as const) {
    await dragBy(page, across, down);
    await held(page);
    seen.push(await pixels(page));
  }
  expect(new Set(seen).size).toBe(3);
  await page.mouse.move(500, 400);
  await held(page);
  expect(await pixels(page), "it stops with the button").toBe(seen[2]);
  await dragBy(page, 0, 2_000);
  await held(page);
  const above = await pixels(page);
  await dragBy(page, 0, 200);
  await held(page);
  expect(await pixels(page), "it stops straight above").toBe(above);
});

test("a_drag_ends_with_the_left_button_even_when_the_right_one_is_held", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  // As a browser reports it: no release, but the next movement no longer names the left button.
  const say = (type: string, x: number, buttons: number) => canvas(page).evaluate((sheet, [kind, clientX, held]) => {
    sheet.dispatchEvent(new PointerEvent(kind as string, { pointerId: 1, isPrimary: true, button: kind === "pointerdown" ? 0 : -1, buttons: held as number, clientX: clientX as number, clientY: 400, bubbles: true }));
  }, [type, x, buttons]);
  await canvas(page).evaluate((sheet) => { sheet.setPointerCapture = () => {}; });
  await say("pointerdown", 600, 1);
  await say("pointermove", 660, 3);
  await held(page);
  const before = await pixels(page);
  for (const x of [700, 760]) await say("pointermove", x, 2);
  await held(page);
  expect(await pixels(page)).toBe(before);
  await say("pointerdown", 600, 1);
  await say("pointermove", 660, 1);
  await held(page);
  expect(await pixels(page), "the next drag turns again").not.toBe(before);
});

test("another_story_while_the_land_flies_moves_nothing", async ({ page }) => {
  await open(page);
  await openLeaf(page, 5);
  await drawn(page);
  const places = await page.evaluate(async () => {
    const sheet = document.querySelector<HTMLCanvasElement>(".forest-map canvas[role]")!, seen: string[] = [];
    [...document.querySelectorAll("button")].find((button) => button.textContent === "From above")!.click();
    VizzerTestDriver.open(30);
    for (const started = performance.now(); performance.now() - started < 800;) { await new Promise(requestAnimationFrame); seen.push(sheet.dataset.held!); }
    return seen;
  });
  // The first frames may still name the story before.
  const [x, y] = places.at(-1)!.split(" ").map(Number);
  const strays = places.slice(3).filter((place) => { const [a, b] = place.split(" ").map(Number); return Math.hypot(a! - x!, b! - y!) > 0.01; });
  expect(strays).toEqual([]);
});

test("every_button_fits_beside_or_below_the_text", async ({ page }) => {
  await open(page);
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [text, ...buttons] = await page.evaluate(() => [...document.querySelectorAll(".forest-text, .forest-buttons button")].map((part) => {
      const { left, right, height } = part.getBoundingClientRect();
      return { left, right, height };
    }));
    expect(buttons).toHaveLength(5);
    for (const { left, right } of buttons) { expect(left).toBeGreaterThanOrEqual(0); expect(right, `in a window of ${width}`).toBeLessThanOrEqual(width); }
    expect(text!.height, `lines of text in a window of ${width}`).toBeLessThan(60);
  }
});

test("one_finger_turns_the_land_and_the_page_stays", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, reducedMotion: "reduce", viewport: { width: 820, height: 1100 } }), page = await context.newPage();
  await open(page);
  await drawn(page);
  const before = await pixels(page), box = (await canvas(page).boundingBox())!, touch = await context.newCDPSession(page);
  const at = (step: number) => [{ x: box.x + box.width / 2 + step * 20, y: box.y + box.height / 2 + step * 12 }];
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(0) });
  for (let step = 1; step < 6; step += 1) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(step) });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await held(page);
  expect(await pixels(page)).not.toBe(before);
  expect(await page.evaluate(() => [scrollX, scrollY, document.querySelector("#viewpanel")!.scrollTop])).toEqual([0, 0, 0]);
  await context.close();
});

test("selecting_a_story_and_the_first_turn_do_not_move_it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  // The links of the story come and go over the land.
  await page.addStyleTag({ content: ".forest-over,.forest-water{visibility:hidden}" });
  await drawn(page);
  const box = (await canvas(page).boundingBox())!, clip = { x: box.x, y: box.y, width: 560, height: box.height - 60 };
  const before = await page.screenshot({ clip });
  await openLeaf(page, 5);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.waitForTimeout(400);
  expect((await canvas(page).boundingBox())!.width, "the story takes some of the map's room").toBeLessThan(box.width - 200);
  const leaf = await held(page);
  expect(await differing(page, await page.screenshot({ clip }), before), "the land stays where it was").toBe(0);
  await canvas(page).focus();
  await page.keyboard.press("ArrowRight");
  expect(apart(await held(page), leaf)).toBeLessThan(0.01);
  const turned = await page.screenshot({ clip });
  expect(await differing(page, turned, before)).toBeGreaterThan(1_000);
  await canvas(page).blur();
  const unfocused = await page.screenshot({ clip });
  await page.locator("#close").click();
  await page.waitForTimeout(400);
  expect(await differing(page, await page.screenshot({ clip }), unfocused), "closing it moves nothing either").toBe(0);
});

test("a_turn_keeps_the_selected_leaf_in_place", async ({ page }) => {
  await watchLeaves(page);
  await open(page);
  await openLeaf(page, 5);
  await drawn(page);
  const leaf = await held(page), places = new Set<string>();
  const still = async (how: string) => {
    expect(apart(await held(page), leaf), how).toBeLessThan(0.01);
    expect(await nearestLeaf(page), `${how}: a leaf is drawn there`).toBeLessThan(14);
    places.add(await pixels(page));
  };
  await still("at first");
  await dragBy(page, 170, 60);
  await still("dragging");
  await canvas(page).focus();
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowDown", "ArrowDown"]) await page.keyboard.press(key);
  await still("arrow keys");
  for (const side of ["above", "the side"] as const) {
    await from(page, side).click();
    await page.waitForTimeout(150);
    expect(apart(await held(page), leaf), `on the way to ${side}`).toBeLessThan(0.01);
    await page.waitForTimeout(700);
    await still(side);
  }
  expect(places.size).toBe(5);
});

test("every_way_of_turning_keeps_a_story_off_the_map_in_place", async ({ page }) => {
  await open(page);
  await drawn(page);
  // The open story covers the right of the land, and the leaves there with it.
  const count = await marksCount(page);
  let leaf: readonly [number, number] | null = null;
  for (let nth = 0; nth < count && !leaf; nth += 1) {
    await openLeaf(page, nth);
    await expect(page.locator("#dossier")).toHaveClass(/open/);
    await canvas(page).focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    const at = await held(page), box = (await canvas(page).boundingBox())!;
    if (at[0] > box.x + box.width + 5) leaf = at;
  }
  expect(leaf, "a leaf off the map").not.toBeNull();
  await dragBy(page, 120, -40);
  expect(apart(await held(page), leaf!)).toBeLessThan(0.01);
  for (const side of ["above", "the side"] as const) {
    await from(page, side).click();
    await page.waitForTimeout(800);
    expect(apart(await held(page), leaf!), side).toBeLessThan(0.01);
  }
});

test("without_a_selection_the_land_turns_about_its_centre", async ({ page }) => {
  await open(page);
  await drawn(page);
  await dragBy(page, 10, 0);
  const centre = await held(page), box = (await canvas(page).boundingBox())!;
  expect(Math.abs(centre[0] - box.x - box.width / 2)).toBeLessThan(box.width / 8);
  await dragBy(page, 300, 80);
  expect(apart(await held(page), centre)).toBeLessThan(0.01);
});

test("keyboard_turns_and_tilts", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await canvas(page).focus();
  const seen = new Set([await pixels(page)]);
  for (const key of ["ArrowRight", "ArrowUp"]) {
    await page.keyboard.press(key);
    await held(page);
    seen.add(await pixels(page));
  }
  expect(seen.size).toBe(3);
  await page.keyboard.press("Tab");
  const last = await pixels(page);
  await page.keyboard.press("ArrowRight");
  await held(page);
  expect(await pixels(page), "only while the map has the focus").toBe(last);
});

test("the_map_shows_focus_and_names_its_keys", async ({ page }) => {
  await open(page);
  await drawn(page);
  const map = page.getByRole("application", { name: "Forest map of 7 groves. Left and right arrows turn it, up and down arrows tilt it, plus and minus zoom." });
  for (let step = 0; step < 60 && !(await map.evaluate((sheet) => sheet === document.activeElement)); step += 1) await page.keyboard.press("Tab");
  await expect(map).toBeFocused();
  expect(await map.evaluate((sheet) => [getComputedStyle(sheet).outlineStyle, getComputedStyle(sheet).outlineWidth])).toEqual(["solid", "2px"]);
});

test("reduced_motion_jumps_to_above_and_side", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const seen = new Set([await pixels(page)]);
  for (const side of ["above", "the side"] as const) {
    await from(page, side).click();
    await held(page);
    const now = await pixels(page);
    seen.add(now);
    await page.waitForTimeout(600);
    expect(await pixels(page), side).toBe(now);
  }
  expect(seen.size).toBe(3);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await from(page, "above").click();
  const moving = new Set<string>();
  for (let step = 0; step < 4; step += 1) { await page.waitForTimeout(60); moving.add(await pixels(page)); }
  expect(moving.size, "otherwise it flies there").toBeGreaterThan(1);
});

test("angle_survives_theme_and_window_size", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const start = await pixels(page);
  await dragBy(page, 200, 60);
  await held(page);
  const turned = await pixels(page), theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
  expect(turned).not.toBe(start);
  for (const name of ["slate", theme]) {
    await page.evaluate((next) => { if (next) document.documentElement.dataset.theme = next; else delete document.documentElement.dataset.theme; }, name);
    await page.waitForTimeout(100);
    await drawn(page);
  }
  await held(page);
  expect(await pixels(page), "another theme and back").toBe(turned);
  for (const size of [{ width: 1000, height: 700 }, { width: 1440, height: 900 }]) { await page.setViewportSize(size); await held(page); }
  const centre = await held(page), box = (await canvas(page).boundingBox())!;
  expect(centre[0]).toBeGreaterThan(box.x);
  expect(await pixels(page), "another window and back").not.toBe(start);
  const before = await pixels(page);
  await page.getByRole("button", { name: "New trees" }).click();
  await expect.poll(() => pixels(page), { timeout: 15_000 }).not.toBe(before);
  await drawn(page);
});

/** How large the leaves are painted now: the middle one of their sizes, in pixels. */
const leafSize = async (page: Page) => {
  await held(page);
  return page.evaluate(() => { const sizes = (window as unknown as { sizes: number[] }).sizes.toSorted((a, b) => a - b); return sizes[sizes.length >> 1]!; });
};
const watchSizes = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { clearRect, fill } = paint, seen = Object.assign(window, { sizes: [] as number[] });
  const base = (sheet: HTMLCanvasElement) => sheet.matches(".forest-map canvas[role], .forest-leaves");
  paint.clearRect = function (...box) { if (base(this.canvas)) seen.sizes = []; clearRect.apply(this, box); };
  paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
    if (rest[0] instanceof Path2D && this.globalAlpha === 1 && this.globalCompositeOperation === "source-over" && base(this.canvas)) { const { a, b } = this.getTransform(); seen.sizes.push(Math.hypot(a, b) / devicePixelRatio); }
    return (fill as (...all: unknown[]) => void).apply(this, rest);
  } as typeof fill;
});
/** The browser tells where the pointer is in whole pixels, cut off and not rounded. Zooming makes that larger. */
const roundedBy = (zoomed: number) => Math.SQRT2 * (zoomed - 1) + 0.01;
/** Opens the leaf of a story, puts the pointer on it and leaves the map as it is. */
const pointAtLeaf = async (page: Page, which: number) => {
  await openLeaf(page, which);
  await page.waitForTimeout(400);
  const leaf = await held(page);
  await page.mouse.move(...leaf);
  return leaf;
};

test("the_wheel_zooms_at_the_pointer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchSizes(page);
  await open(page);
  await drawn(page);
  const leaf = await pointAtLeaf(page, 5), size = await leafSize(page);
  await page.mouse.wheel(0, -500);
  const near = await leafSize(page);
  expect(near / size).toBeGreaterThan(1.8);
  expect(apart(await held(page), leaf), "what is under the pointer stays").toBeLessThan(roundedBy(near / size));
  await page.mouse.wheel(0, 200);
  expect(await leafSize(page)).toBeLessThan(near);
  await page.mouse.wheel(0, 20_000);
  expect((await leafSize(page)) / size, "the whole land is the furthest view").toBeLessThan(1.01);
  await held(page);
  expect(await page.evaluate(() => [scrollY, document.querySelector("#viewpanel")!.scrollTop])).toEqual([0, 0]);
});

test("pinching_on_a_trackpad_zooms_at_the_pointer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchSizes(page);
  await open(page);
  await drawn(page);
  const leaf = await pointAtLeaf(page, 5);
  // Chrome sends a wheel event with the control key, and Safari its own events.
  for (const how of ["wheel", "gesture"]) {
    const size = await leafSize(page);
    const kept = await canvas(page).evaluate((sheet, [kind, clientX, clientY]) => {
      const say = (type: string, scale: number) => !sheet.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX, clientY }));
      if (kind === "wheel") return !sheet.dispatchEvent(new WheelEvent("wheel", { deltaY: -50, ctrlKey: true, clientX: clientX as number, clientY: clientY as number, bubbles: true, cancelable: true }));
      return [say("gesturestart", 1), say("gesturechange", 1.2), say("gesturechange", 1.5), say("gestureend", 1.5)].every(Boolean);
    }, [how, ...leaf] as const);
    expect(kept, `${how}: the page itself does not zoom`).toBe(true);
    const zoomed = (await leafSize(page)) / size;
    expect(zoomed, how).toBeGreaterThan(1.3);
    expect(apart(await held(page), leaf), how).toBeLessThan(roundedBy(zoomed * 2));
  }
  // Should a browser send both for one pinch, only one of them counts.
  const size = await leafSize(page);
  await canvas(page).evaluate((sheet, [clientX, clientY]) => {
    const say = (type: string, scale: number) => sheet.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX, clientY }));
    say("gesturestart", 1);
    say("gesturechange", 1.2);
    sheet.dispatchEvent(new WheelEvent("wheel", { deltaY: -18, ctrlKey: true, clientX, clientY, bubbles: true, cancelable: true }));
    say("gestureend", 1.2);
  }, leaf);
  expect((await leafSize(page)) / size, "both at once").toBeCloseTo(1.2, 2);
});

/** A page with a touch screen, and a way to put fingers on its map. */
const touchPage = async (browser: Browser) => {
  const context = await browser.newContext({ hasTouch: true, reducedMotion: "reduce", viewport: { width: 820, height: 1100 } }), page = await context.newPage();
  await watchSizes(page);
  await open(page);
  await drawn(page);
  const box = (await canvas(page).boundingBox())!, touch = await context.newCDPSession(page), middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const say = (type: "touchStart" | "touchMove" | "touchEnd", fingers: readonly (readonly [number, number])[]) =>
    touch.send("Input.dispatchTouchEvent", { type, touchPoints: fingers.map(([x, y], id) => ({ x: middle.x + x, y: middle.y + y, id })) });
  return { context, page, say, middle };
};

test("pinching_zooms_between_the_fingers", async ({ browser }) => {
  const { context, page, say } = await touchPage(browser), size = await leafSize(page);
  await say("touchStart", [[-40, 0]]);
  await say("touchStart", [[-40, 0], [40, 0]]);
  for (const reach of [50, 65, 80]) await say("touchMove", [[-reach, 0], [reach, 0]]);
  expect((await leafSize(page)) / size).toBeCloseTo(2, 1);
  for (const reach of [65, 50, 40]) await say("touchMove", [[-reach, 0], [reach, 0]]);
  await say("touchEnd", []);
  expect((await leafSize(page)) / size).toBeCloseTo(1, 1);
  await context.close();
});

test("the_land_between_two_fingers_follows_them", async ({ browser }) => {
  const { context, page, say, middle } = await touchPage(browser), size = await leafSize(page), start = await held(page);
  const [x, y] = [start[0] - middle.x, start[1] - middle.y];
  await say("touchStart", [[x - 60, y]]);
  await say("touchStart", [[x - 60, y], [x + 60, y]]);
  // One finger stays and the other goes outwards.
  for (const reach of [90, 130, 180]) await say("touchMove", [[x - 60, y], [x + reach, y]]);
  expect((await leafSize(page)) / size).toBeCloseTo(2, 1);
  expect(apart(await held(page), [start[0] + 60, start[1]])).toBeLessThan(1);
  // Both go the same way.
  for (const step of [20, 40]) await say("touchMove", [[x - 60, y + step], [x + 180, y + step]]);
  expect((await leafSize(page)) / size).toBeCloseTo(2, 1);
  expect(apart(await held(page), [start[0] + 60, start[1] + 40])).toBeLessThan(1);
  await say("touchEnd", []);
  await context.close();
});

test("two_fingers_zoom_and_the_page_does_not_scroll", async ({ browser }) => {
  const { context, page, say } = await touchPage(browser), size = await leafSize(page);
  await say("touchStart", [[0, -60]]);
  await say("touchStart", [[0, -60], [0, 60]]);
  for (const reach of [75, 90, 120]) await say("touchMove", [[0, -reach], [0, reach]]);
  const zoomed = await leafSize(page);
  expect(zoomed).toBeGreaterThan(size * 1.5);
  // One finger leaves. The other goes on turning from where it is, and nothing jumps.
  const before = await pixels(page);
  await say("touchMove", [[0, -120]]);
  await held(page);
  expect(await pixels(page)).toBe(before);
  await say("touchMove", [[60, -120]]);
  expect(await leafSize(page)).toBeGreaterThan(size * 1.5);
  expect(await pixels(page)).not.toBe(before);
  await say("touchEnd", []);
  expect(await page.evaluate(() => [scrollX, scrollY, visualViewport!.scale, document.querySelector("#viewpanel")!.scrollTop])).toEqual([0, 0, 1, 0]);
  await context.close();
});

test("keyboard_zooms", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchSizes(page);
  await open(page);
  await drawn(page);
  const size = await leafSize(page);
  await canvas(page).focus();
  for (const key of ["+", "="]) await page.keyboard.press(key);
  expect((await leafSize(page)) / size).toBeGreaterThan(1.3);
  for (const key of ["-", "-", "-"]) await page.keyboard.press(key);
  expect((await leafSize(page)) / size).toBeCloseTo(1, 1);
  // With a story whose leaf can be seen, the keys zoom at the leaf.
  await openLeaf(page, 5);
  await page.waitForTimeout(400);
  await canvas(page).focus();
  const leaf = await held(page), far = await leafSize(page);
  for (const key of ["+", "+", "+"]) await page.keyboard.press(key);
  expect((await leafSize(page)) / far).toBeCloseTo(1.2 ** 3, 1);
  expect(apart(await held(page), leaf)).toBeLessThan(0.01);
});

test("a_turn_when_zoomed_in_keeps_the_selected_leaf_in_place", async ({ page }) => {
  await watchSizes(page);
  await open(page);
  await drawn(page);
  await pointAtLeaf(page, 5);
  const size = await leafSize(page);
  await page.mouse.wheel(0, -700);
  expect(await leafSize(page)).toBeGreaterThan(size * 2);
  const leaf = await held(page);
  await dragBy(page, 150, 50);
  expect(apart(await held(page), leaf)).toBeLessThan(0.01);
  for (const side of ["above", "the side"] as const) {
    await from(page, side).click();
    await page.waitForTimeout(800);
    expect(apart(await held(page), leaf), side).toBeLessThan(0.01);
  }
});

test("whole_forest_returns_to_the_start", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await page.addStyleTag({ content: ".forest-water{visibility:hidden}" });
  const start = await page.screenshot({ clip: (await canvas(page).boundingBox())! }), whole = page.getByRole("button", { name: "Whole forest" });
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 200);
  await page.mouse.wheel(0, -900);
  await dragBy(page, 200, 90);
  await held(page);
  expect(await differing(page, await page.screenshot({ clip: box }), start)).toBeGreaterThan(5_000);
  await whole.click();
  await held(page);
  await page.mouse.move(5, 5);
  expect(await differing(page, await page.screenshot({ clip: box }), start), "angle, zoom and place, at once").toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await dragBy(page, 200, 90);
  await whole.click();
  await page.waitForTimeout(900);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await held(page);
  expect(await differing(page, await page.screenshot({ clip: box }), start), "after a flight").toBe(0);
});

test("zoom_survives_theme_and_window_size", async ({ page }) => {
  await watchSizes(page);
  await open(page);
  await drawn(page);
  const box = (await canvas(page).boundingBox())!, size = await leafSize(page);
  await page.mouse.move(box.x + 500, box.y + 300);
  await page.mouse.wheel(0, -700);
  const near = await leafSize(page);
  expect(near / size).toBeGreaterThan(2);
  await openLeaf(page, 5);
  await page.waitForTimeout(400);
  expect((await leafSize(page)) / near, "a story").toBeCloseTo(1, 1);
  await page.locator("#close").click();
  await page.evaluate(() => { document.documentElement.dataset.theme = "slate"; });
  await page.waitForTimeout(100);
  await drawn(page);
  expect((await leafSize(page)) / near, "a theme").toBeCloseTo(1, 1);
  await page.setViewportSize({ width: 1100, height: 700 });
  const small = await leafSize(page);
  expect(small).toBeGreaterThan(size * 1.3);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await leafSize(page)) / near, "a window size and back").toBeCloseTo(1, 1);
});

/** Notes what the last drawing holds: the numbers on the land with their places, and how strongly each leaf is painted. */
const watchGroves = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { clearRect, fill, fillText } = paint;
  const seen = Object.assign(window, { numbers: {} as Record<string, [number, number]>, strengths: [] as number[] });
  paint.clearRect = function (...box) { if (this.canvas.matches(".forest-map canvas[role]")) { seen.numbers = {}; seen.strengths = []; } clearRect.apply(this, box); };
  paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
    // The blade of a finished leaf is filled first, more weakly. Its line follows in full.
    if (rest[0] instanceof Path2D) seen.strengths.push(this.globalAlpha);
    return (fill as (...all: unknown[]) => void).apply(this, rest);
  } as typeof fill;
  paint.fillText = function (text, x, y, ...rest) { if (this.canvas.matches(".forest-map canvas[role]")) seen.numbers[text] = [x, y - 4]; fillText.call(this, text, x, y, ...rest); };
});
const grovesShown = async (page: Page) => {
  await held(page);
  return page.evaluate(() => {
    const { numbers, strengths } = window as unknown as { numbers: Record<string, [number, number]>; strengths: number[] };
    return { numbers, full: strengths.filter((one) => one === 1).length, faint: strengths.filter((one) => one < 0.2).length };
  });
};
const row = (page: Page, name: string) => page.locator(".forest-list > li > button").filter({ hasText: name });
const inside = (page: Page) => page.locator('.forest-list [aria-current="true"] .forest-name').allInnerTexts();
/** Presses a grove's number on the land. */
const pressNumber = async (page: Page, no: number) => {
  const { numbers } = await grovesShown(page), box = (await canvas(page).boundingBox())!, [x, y] = numbers[no]!;
  await page.mouse.click(box.x + x, box.y + y);
};

test("choosing_a_grove_goes_in_and_escape_comes_out", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchGroves(page);
  await open(page);
  await drawn(page);
  const start = await pixels(page), all = await grovesShown(page);
  expect(Object.keys(all.numbers)).toHaveLength(7);
  const rows = () => page.locator(".forest-list > li").evaluateAll((all) => all.slice(0, 5).map((one) => one.getBoundingClientRect().top)), before = await rows();
  // By keyboard alone.
  await row(page, "Lending").focus();
  await page.keyboard.press("Enter");
  expect(await rows(), "the rows down to the chosen one stay where they are").toEqual(before);
  await page.waitForTimeout(800);
  const near = await grovesShown(page);
  expect(await inside(page)).toEqual(["Lending"]);
  expect(near.full, "the seven leaves of this grove, and no others").toBe(7);
  expect(near.faint).toBeGreaterThan(0);
  expect(Object.keys(near.numbers), "one number is left").toEqual(["5"]);
  await expect(page.locator(".forest-text")).toHaveText("“Lending”: 3 of 7 stories are finished.");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(800);
  expect(await inside(page)).toEqual([]);
  expect(await pixels(page), "the whole land again, as at the start").toBe(start);
  await expect(page.locator(".forest-text")).toContainText("barest grove");
  await row(page, "Archive").click();
  await page.getByRole("button", { name: "Whole forest" }).click();
  await page.waitForTimeout(800);
  expect(await inside(page)).toEqual([]);
  expect(await pixels(page), "the button does the same").toBe(start);
});

test("list_and_disc_go_to_the_same_grove", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchGroves(page);
  await open(page);
  await drawn(page);
  const whole = page.getByRole("button", { name: "Whole forest" }), names = await page.locator(".forest-list .forest-name").allInnerTexts();
  for (const no of [1, 4, 7]) {
    await row(page, names[no - 1]!).click();
    await held(page);
    const fromList = await pixels(page);
    await whole.click();
    await pressNumber(page, no);
    expect(await inside(page)).toEqual([names[no - 1]]);
    await held(page);
    expect(await pixels(page), names[no - 1]).toBe(fromList);
    await whole.click();
  }
  // A drag that starts on a number turns the land and goes nowhere.
  const { numbers } = await grovesShown(page), box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + numbers[4]![0], box.y + numbers[4]![1]);
  await page.mouse.down();
  await page.mouse.move(box.x + numbers[4]![0] + 60, box.y + numbers[4]![1], { steps: 3 });
  await page.mouse.up();
  expect(await inside(page)).toEqual([]);
});

test("escape_closes_the_story_before_it_leaves_the_grove", async ({ page }) => {
  await open(page);
  await drawn(page);
  await row(page, "Archive").click();
  await page.waitForTimeout(800);
  await openLeaf(page, 5);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.keyboard.press("Escape");
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  expect(await inside(page), "still in the grove").toEqual(["Archive"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => inside(page)).toEqual([]);
});

test("in_a_grove_the_land_turns_about_the_grove_or_the_selected_leaf", async ({ page }) => {
  await open(page);
  await drawn(page);
  const land = await held(page);
  await row(page, "Reservations").click();
  await page.waitForTimeout(800);
  const grove = await held(page);
  expect(apart(grove, land), "about another place than outside").toBeGreaterThan(5);
  await dragBy(page, 200, 60);
  expect(apart(await held(page), grove)).toBeLessThan(0.01);
  await openLeaf(page, 5);
  await page.waitForTimeout(400);
  const leaf = await held(page);
  expect(apart(leaf, grove)).toBeGreaterThan(5);
  await canvas(page).focus();
  for (const key of ["ArrowLeft", "ArrowUp", "ArrowLeft"]) await page.keyboard.press(key);
  expect(apart(await held(page), leaf)).toBeLessThan(0.01);
});

test("reduced_motion_jumps_into_a_grove", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const start = await pixels(page);
  await row(page, "Events").click();
  await held(page);
  const there = await pixels(page);
  expect(there).not.toBe(start);
  await page.waitForTimeout(600);
  expect(await pixels(page), "nothing moves afterwards").toBe(there);
  await page.keyboard.press("Escape");
  await held(page);
  expect(await pixels(page)).toBe(start);
});

test("the_grove_survives_theme_and_window_size", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchGroves(page);
  await open(page);
  await drawn(page);
  await row(page, "Lending").click();
  await page.waitForTimeout(800);
  const there = await pixels(page), stays = async (what: string) => {
    expect(await inside(page), what).toEqual(["Lending"]);
    const { full, numbers } = await grovesShown(page), box = (await canvas(page).boundingBox())!, [x, y] = numbers[5]!;
    expect(full, what).toBe(7);
    expect(x > 0 && x < box.width && y > 0 && y < box.height, `${what}: in sight`).toBe(true);
  };
  await openLeaf(page, 5);
  await page.locator("#close").click();
  await page.waitForTimeout(400);
  expect(await pixels(page), "a story opened and closed").toBe(there);
  for (const theme of ["slate", "light"]) {
    await page.evaluate((name) => { document.documentElement.dataset.theme = name; }, theme);
    await page.waitForTimeout(100);
    await drawn(page);
    await stays(theme);
  }
  for (const size of [{ width: 1000, height: 700 }, { width: 1440, height: 900 }]) { await page.setViewportSize(size); await stays(`${size.width} px`); }
  const before = await pixels(page);
  await page.getByRole("button", { name: "New land" }).click();
  await expect.poll(() => pixels(page), { timeout: 15_000 }).not.toBe(before);
  await drawn(page);
  await stays("new land");
});

/** Where the leaf of a story is on the page: the land is held there while the story is open. */
const leafOf = async (page: Page, id: string) => {
  await page.evaluate((wanted) => VizzerTestDriver.open(VizzerTestDriver.data().nodes.findIndex((node) => node.id === wanted)), id);
  const at = await held(page);
  await page.locator("#close").click();
  await held(page);
  return at;
};
const card = (page: Page) => page.locator(".forest-card");
interface PageData { nodes: { id: string; g: string; t: string; q: string; foundation?: boolean; role?: string }[]; edges: [needed: number, by: number][] }
/** Opens the sample project with other stories or dependencies. */
const withData = (page: Page, change: (data: PageData, at: (id: string) => number) => void) => page.route("**/map-forest.html", async (route) => {
  const body = await (await route.fetch()).text();
  await route.fulfill({ contentType: "text/html", body: body.replace(/^const DATA=(\{.*\});$/m, (_all, json: string) => {
    const data = JSON.parse(json) as PageData;
    change(data, (id) => data.nodes.findIndex((node) => node.id === id));
    return `const DATA=${JSON.stringify(data)};`;
  }) });
});
interface Line { from: [number, number]; to: [number, number]; dashed: boolean; color: string; width: number }
/** What lies over the land while a leaf is pointed at or a story is selected. */
const watchLines = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { clearRect, quadraticCurveTo, moveTo, setLineDash, stroke, fillText } = paint;
  const seen = Object.assign(window, { lines: [] as object[], names: [] as string[] });
  let start: number[] = [], last: { from: number[]; to: number[] } | null = null, dashed = false;
  const over = (context: CanvasRenderingContext2D) => context.canvas.matches(".forest-over");
  paint.clearRect = function (...box) { if (over(this)) { seen.lines = []; seen.names = []; } clearRect.apply(this, box); };
  paint.moveTo = function (x, y) { if (over(this)) start = [x, y]; moveTo.call(this, x, y); };
  paint.quadraticCurveTo = function (a, b, x, y) { if (over(this)) last = { from: start, to: [x, y] }; quadraticCurveTo.call(this, a, b, x, y); };
  paint.setLineDash = function (dash: number[]) { dashed = dash.length > 0; setLineDash.call(this, dash); };
  paint.stroke = function (this: CanvasRenderingContext2D, ...rest: []) { if (over(this) && last) { seen.lines.push({ ...last, dashed, color: this.strokeStyle, width: this.lineWidth }); last = null; } stroke.apply(this, rest); };
  paint.fillText = function (text, ...rest) { if (over(this)) seen.names.push(text); fillText.call(this, text, ...rest); };
});

const linesOver = (page: Page) => page.evaluate(() => (window as unknown as { lines: Line[] }).lines);
const namesOver = (page: Page) => page.evaluate(() => (window as unknown as { names: string[] }).names);

test("pointing_at_a_leaf_names_what_it_waits_for", async ({ page }) => {
  await open(page);
  await drawn(page);
  // Every waiting story that can be pointed at is checked against the stories themselves.
  const stories = await page.evaluate(() => {
    const { nodes, edges } = VizzerTestDriver.data();
    return nodes.flatMap((node, index) => {
      const needs = [...new Set((edges ?? []).filter(([needed, by]) => by === index && needed !== index).map(([needed]) => needed))].filter((needed) => nodes[needed]!.g !== "shipped");
      return node.role === "reference" || node.g === "shipped" || !needs.length ? [] : [{ id: node.id, title: node.t, status: node.st!, needs: needs.map((needed) => nodes[needed]!.t) }];
    });
  });
  expect(stories.length).toBeGreaterThan(8);
  let read = 0;
  for (const { id, title, status, needs } of stories.slice(0, 12)) {
    await page.mouse.move(...await leafOf(page, id));
    if (!await card(page).count() || await card(page).locator("strong").innerText() !== title) continue;
    read += 1;
    await expect(card(page)).toContainText("Waiting");
    await expect(card(page)).toContainText(`Status: ${status}`);
    for (const need of needs) await expect(card(page).locator(".forest-needs")).toContainText(need);
  }
  expect(read, "at this size and angle each of them can be reached").toBe(12);
});

test("a_need_in_another_grove_is_named_with_its_grove", async ({ page }) => {
  await withData(page, (data, at) => {
    // Ground work has no leaf, but it has a grove.
    Object.assign(data.nodes[at("story:events-12")]!, { foundation: true });
    // Without a capability a story stands in the project's own grove.
    Object.assign(data.nodes[at("story:archive-14")]!, { c: undefined });
    data.edges = [[at("story:archive-14"), at("story:reading-room-04")], [at("story:events-12"), at("story:reading-room-04")], [at("story:archive-15"), at("story:reading-room-04")], [at("story:lending-00"), at("story:reading-room-04")]];
  });
  await open(page);
  await drawn(page);
  await page.mouse.move(...await leafOf(page, "story:reading-room-04"));
  await expect(card(page).locator("strong")).toHaveText("Reading room story 04");
  await expect(card(page).locator(".forest-needs"), "the finished one is not named").toHaveText(`Needs first: Archive story 14 (${await page.evaluate(() => (VizzerTestDriver.data() as unknown as { projectName: string }).projectName)}); Events story 12 (Events); Archive story 15 (Archive)`);
});

test("pointing_draws_lines_to_what_the_story_needs", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchLines(page);
  await open(page);
  await drawn(page);
  const box = (await canvas(page).boundingBox())!, story = "story:archive-09", need = await page.evaluate((id) => {
    const { nodes, edges } = VizzerTestDriver.data(), index = nodes.findIndex((node) => node.id === id);
    return edges!.filter(([, by]) => by === index).map(([needed]) => ({ id: nodes[needed]!.id, done: nodes[needed]!.g === "shipped" }));
  }, story);
  expect(need).toHaveLength(1);
  const [leaf, needed] = [await leafOf(page, story), await leafOf(page, need[0]!.id)];
  const before = await pixels(page);
  await page.mouse.move(...leaf);
  await expect(card(page).locator("strong")).toHaveText("Archive story 09");
  const lines = await page.evaluate(() => (window as unknown as { lines: { from: [number, number]; to: [number, number]; dashed: boolean }[] }).lines);
  const onPage = ([x, y]: [number, number]) => [x + box.x, y + box.y] as const;
  expect(lines).toHaveLength(1);
  expect(apart(onPage(lines[0]!.from), leaf)).toBeLessThan(1);
  expect(apart(onPage(lines[0]!.to), needed)).toBeLessThan(1);
  expect(lines[0]!.dashed, "broken while the needed story is unfinished").toBe(!need[0]!.done);
  expect(Number(await page.locator(".forest-sheets").evaluate((sheet) => getComputedStyle(sheet).opacity)), "the rest fades").toBeLessThan(0.5);
  expect(await pixels(page), "and is not drawn again").toBe(before);
});

test("moving_away_restores_the_forest", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await page.addStyleTag({ content: ".forest-water{visibility:hidden}" });
  const box = (await canvas(page).boundingBox())!, leaf = await leafOf(page, "story:archive-09"), look = async () => { await held(page); return page.screenshot({ clip: box }); };
  await page.mouse.move(box.x + 3, box.y + 3);
  const before = await look(), rows = await page.locator(".forest-map").boundingBox();
  const leave: [string, () => Promise<unknown>][] = [
    ["to the ground", () => page.mouse.move(box.x + 3, box.y + 3)],
    ["to the list, below its rows", () => page.mouse.move(box.x - 60, box.y + 500)],
  ];
  for (const [how, go] of leave) {
    await page.mouse.move(...leaf);
    await expect(card(page)).toBeVisible();
    expect(await page.locator(".forest-map").boundingBox(), "the map keeps its size").toEqual(rows);
    expect(await differing(page, await look(), before)).toBeGreaterThan(1_000);
    await go();
    await expect(card(page), how).toHaveCount(0);
    expect(await differing(page, await look(), before), how).toBe(0);
  }
  // So do pressing the button, another story, and a search that leaves the leaf out.
  await page.mouse.move(...leaf);
  await page.mouse.down();
  await expect(card(page), "a press").toHaveCount(0);
  await page.mouse.up();
  await page.mouse.move(box.x + 3, box.y + 3);
  await page.mouse.move(...leaf);
  await expect(card(page)).toBeVisible();
  await openLeaf(page, 5);
  await expect(card(page), "another story").toHaveCount(0);
  await page.locator("#close").click();
  await page.mouse.move(box.x + 3, box.y + 3);
  await page.mouse.move(...leaf);
  await expect(card(page)).toBeVisible();
  await page.locator("#searchinput").fill("no such story");
  await expect(card(page), "a search").toHaveCount(0);
  await page.keyboard.press("Escape");
  // What changes the view ends the pointing as well.
  for (const [how, go] of [["zooming", () => page.mouse.wheel(0, -200)], ["a key", async () => { await canvas(page).focus(); await page.keyboard.press("ArrowLeft"); }], ["a button", () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>(".forest-buttons button")].find((button) => button.textContent === "Whole forest")!.click())]] as const) {
    await page.getByRole("button", { name: "Whole forest" }).click();
    await page.waitForTimeout(700);
    await page.mouse.move(...leaf);
    await expect(card(page)).toBeVisible();
    await go();
    await expect(card(page), how).toHaveCount(0);
  }
});

test("a_long_list_of_needs_can_be_read_to_its_end", async ({ page }) => {
  await withData(page, (data, at) => {
    const story = at("story:reading-room-04");
    data.edges = data.nodes.flatMap((node, index): [number, number][] => (node.g !== "shipped" && index !== story && node.id.startsWith("story:") ? [[index, story]] : []));
  });
  await open(page);
  await drawn(page);
  await page.mouse.move(...await leafOf(page, "story:reading-room-04"));
  const [all, map] = [(await card(page).boundingBox())!, (await canvas(page).boundingBox())!];
  expect(await card(page).evaluate((box) => box.scrollHeight - box.clientHeight)).toBeLessThanOrEqual(0);
  expect(all.y >= map.y && all.y + all.height <= map.y + map.height).toBe(true);
  // In a low window not all of them fit. The card then says how many it leaves out.
  const named = (text: string) => text.split(";").length, total = named(await card(page).locator(".forest-needs").innerText());
  await page.setViewportSize({ width: 900, height: 480 });
  await drawn(page);
  await page.mouse.move(...await leafOf(page, "story:reading-room-04"));
  await expect(card(page)).toBeVisible();
  const text = await card(page).locator(".forest-needs").innerText(), more = Number(/; and (\d+) more$/.exec(text)?.[1]);
  expect(more).toBeGreaterThan(0);
  expect(named(text) - 1 + more).toBe(total);
  expect(await card(page).evaluate((box) => box.scrollHeight - box.clientHeight)).toBeLessThanOrEqual(0);
});

test("the_count_of_needs_that_do_not_fit_is_never_cut_off", async ({ page }) => {
  await withData(page, (data, at) => {
    const story = at("story:reading-room-04");
    data.edges = data.nodes.flatMap((node, index): [number, number][] => (node.g !== "shipped" && index !== story && node.id.startsWith("story:") ? [[index, story]] : []));
    // Each title nearly fills a line and cannot be broken, so the count always comes on a line of its own.
    for (const [index] of data.edges) data.nodes[index]!.t = "m".repeat(40);
  });
  await open(page);
  // The letters of a font may fill less or more than their line.
  await page.addStyleTag({ content: `.forest-card{font-family:var(--card-font)!important}
    @font-face{font-family:Flat;src:local("Arial"),local("Liberation Sans"),local("DejaVu Sans");ascent-override:60%;descent-override:10%;line-gap-override:0%}
    @font-face{font-family:Tall;src:local("Arial"),local("Liberation Sans"),local("DejaVu Sans");ascent-override:130%;descent-override:50%;line-gap-override:0%}` });
  for (const font of ["Flat", "Tall"]) {
    await page.evaluate((name) => { document.documentElement.style.setProperty("--card-font", name); return document.fonts.load(`14px ${name}`); }, font);
    // Each height leaves another part of a line over.
    for (let height = 470; height < 490; height += 2) {
      await page.setViewportSize({ width: 900, height });
      await drawn(page);
      await page.mouse.move(...await leafOf(page, "story:reading-room-04"));
      await expect(card(page).locator(".forest-needs")).toHaveText(/; and \d+ more$/);
      expect(await card(page).evaluate((box) => box.scrollHeight - box.clientHeight), `${font}, in a window ${height} high`).toBeLessThanOrEqual(0);
      await page.mouse.move(1, 1);
    }
  }
});

/* ---- a selected story ---- */

const ATTENTION = (page: Page) => page.evaluate(() => {
  const paint = document.createElement("canvas").getContext("2d")!;
  const theme = getComputedStyle(document.documentElement);
  paint.fillStyle = ["--red", "--owner-override", "--accent"].map((name) => theme.getPropertyValue(name).trim()).find(Boolean)!;
  return paint.fillStyle;
});
/** The sample: one story that needs two others, one of them finished, and that one other story needs. */
const SELECTED = "story:lending-04", NEEDS = { open: "story:reservations-10", done: "story:catalogue-01" }, NEEDED_BY = "story:reservations-05";
const linked = async (page: Page) => {
  // Wide enough to show all four beside the open panel.
  await page.setViewportSize({ width: 1700, height: 900 });
  await withData(page, (data, at) => { data.edges = [[at(NEEDS.open), at(SELECTED)], [at(NEEDS.done), at(SELECTED)], [at(SELECTED), at(NEEDED_BY)]]; });
};
const select = async (page: Page, id: string) => {
  await page.evaluate((wanted) => VizzerTestDriver.open(VizzerTestDriver.data().nodes.findIndex((node) => node.id === wanted)), id);
  await page.waitForTimeout(400);
  return held(page);
};
const selectedId = (page: Page) => page.evaluate(() => VizzerTestDriver.data().nodes[VizzerTestDriver.scope.sel as number]?.id ?? "none");
const titleOf = (page: Page, id: string) => page.evaluate((wanted) => VizzerTestDriver.data().nodes.find((node) => node.id === wanted)!.t, id);
const needed = (lines: Line[]) => lines.filter(({ width }) => width > 1.2), needing = (lines: Line[]) => lines.filter(({ width }) => width <= 1.2);

test("clicking_a_leaf_opens_the_story_panel_and_closing_returns", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await linked(page);
  await open(page);
  await drawn(page);
  await row(page, "Lending").click();
  await page.waitForTimeout(800);
  const leaf = await leafOf(page, SELECTED), before = await pixels(page);
  await page.mouse.click(...leaf);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await expect(page.locator("#dossier h2").first()).toHaveText("Lending story 04");
  await page.waitForTimeout(400);
  expect(apart(await held(page), leaf), "the leaf stays under the pointer").toBeLessThan(0.01);
  await page.locator("#close").click();
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  await page.waitForTimeout(400);
  expect(await pixels(page), "the same angle and grove").toBe(before);
  expect(await inside(page)).toEqual(["Lending"]);
  // A drag that starts on a leaf turns the land, and bare ground opens nothing.
  await page.mouse.move(...await leafOf(page, SELECTED));
  await page.mouse.down();
  await page.mouse.move(leaf[0] + 60, leaf[1], { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.click(box.x + 4, box.y + 4);
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
});

test("letting_go_far_from_the_press_opens_nothing", async ({ page }) => {
  await open(page);
  await drawn(page);
  const leaf = await leafOf(page, SELECTED);
  // The browser need not say how the pointer got there.
  const pressAndLetGo = (from: readonly [number, number], to: readonly [number, number]) => canvas(page).evaluate((sheet: HTMLCanvasElement, [[x, y], [u, v]]) => {
    sheet.setPointerCapture = () => undefined;
    const say = (type: string, clientX: number, clientY: number) => sheet.dispatchEvent(new PointerEvent(type, { clientX, clientY, bubbles: true, pointerId: 1, pointerType: "mouse", buttons: type === "pointerdown" ? 1 : 0 }));
    say("pointerdown", x, y);
    say("pointerup", u, v);
  }, [from, to] as const);
  await pressAndLetGo([leaf[0] + 150, leaf[1] + 90], leaf);
  await held(page);
  expect(await selectedId(page)).toBe("none");
  await pressAndLetGo(leaf, leaf);
  await expect.poll(() => selectedId(page)).toBe(SELECTED);
});

test("links_to_what_has_no_leaf_are_named_below_the_map", async ({ page }) => {
  await withData(page, (data, at) => {
    for (const id of ["story:events-12", "story:archive-16"]) Object.assign(data.nodes[at(id)]!, { foundation: true });
    data.edges = [[at("story:events-12"), at(SELECTED)], [at(SELECTED), at("story:archive-16")], [at(NEEDS.open), at(SELECTED)]];
  });
  await open(page);
  await drawn(page);
  await select(page, SELECTED);
  await expect(page.locator(".forest-text")).toContainText("Linked to it without a leaf: it needs “Events story 12”; it is needed by “Archive story 16”.");
  await page.locator("#close").click();
  await expect(page.locator(".forest-text")).not.toContainText("Linked to it");
});

test("a_tap_on_a_leaf_opens_its_story", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 820 } }), page = await context.newPage();
  await open(page);
  await drawn(page);
  const [x, y] = await leafOf(page, SELECTED);
  await page.touchscreen.tap(x + 2, y + 2);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await expect(page.locator("#dossier h2").first()).toHaveText("Lending story 04");
  await context.close();
});

test("a_line_is_dashed_while_the_needed_story_is_unfinished", async ({ page }) => {
  await watchLines(page);
  await linked(page);
  await open(page);
  await drawn(page);
  const box = (await canvas(page).boundingBox())!, places = { open: await leafOf(page, NEEDS.open), done: await leafOf(page, NEEDS.done), by: await leafOf(page, NEEDED_BY) };
  const own = await select(page, SELECTED), lines = await linesOver(page), to = (line: Line) => [line.to[0] + box.x, line.to[1] + box.y] as const;
  expect(lines).toHaveLength(3);
  for (const { from: [x, y] } of lines) expect(apart([x + box.x, y + box.y], own)).toBeLessThan(1);
  const attention = await ATTENTION(page);
  expect(needed(lines).map(({ color, dashed }) => ({ color, dashed }))).toEqual([{ color: attention, dashed: true }, { color: attention, dashed: false }]);
  expect(apart(to(needed(lines)[0]!), places.open)).toBeLessThan(1);
  expect(apart(to(needed(lines)[1]!), places.done)).toBeLessThan(1);
  const [by] = needing(lines);
  expect(by!.color).not.toBe(attention);
  expect(by!.dashed, "the selected story is the needed one here, and it is unfinished").toBe(true);
  expect(apart(to(by!), places.by)).toBeLessThan(1);
  // Another theme brings its own attention colour.
  await page.evaluate(() => { document.documentElement.dataset.theme = "orange"; });
  await expect.poll(async () => [...new Set(needed(await linesOver(page)).map(({ color }) => color))]).toEqual([await ATTENTION(page)]);
  expect(await ATTENTION(page)).not.toBe(attention);
  // For a finished story the line to the story that needs it is whole.
  await page.unroute("**/map-forest.html");
  await withData(page, (data, at) => { data.edges = [[at(NEEDS.done), at(SELECTED)]]; });
  await page.reload();
  await drawn(page);
  await select(page, NEEDS.done);
  expect((await linesOver(page)).map(({ dashed }) => dashed)).toEqual([false]);
});

test("links_of_the_selected_story_stay_while_turning_and_zooming", async ({ page }) => {
  await watchLines(page);
  await linked(page);
  await open(page);
  await drawn(page);
  await select(page, SELECTED);
  const box = (await canvas(page).boundingBox())!;
  const follow = async (how: string) => {
    const own = await held(page), lines = await linesOver(page);
    expect(lines, how).toHaveLength(3);
    for (const { from: [x, y] } of lines) expect(apart([x + box.x, y + box.y], own), how).toBeLessThan(1);
    return lines;
  };
  const first = await follow("at first");
  await dragBy(page, 120, 30);
  const turned = await follow("after a turn");
  expect(turned).not.toEqual(first);
  await canvas(page).focus();
  await page.keyboard.press("+");
  expect(await follow("after a zoom")).not.toEqual(turned);
  await page.getByRole("button", { name: "Whole forest" }).click();
  await page.waitForTimeout(800);
  await follow("after a flight");
  await page.locator("#close").click();
  await held(page);
  expect(await linesOver(page), "they go with the selection").toEqual([]);
});

test("another_grove_keeps_the_selected_story_and_its_links", async ({ page }) => {
  await watchLines(page);
  await linked(page);
  await open(page);
  await drawn(page);
  await select(page, SELECTED);
  await row(page, "Events").click();
  await page.waitForTimeout(800);
  expect(await selectedId(page)).toBe(SELECTED);
  const attention = await ATTENTION(page), lines = await linesOver(page), names = await namesOver(page);
  expect(needed(lines)).toHaveLength(2);
  expect(needing(lines)).toHaveLength(1);
  expect(needed(lines).every(({ color }) => color === attention)).toBe(true);
  // The story that is open is out of sight here, so its name stands at the edge.
  expect(names).toContain("Lending story 04");
});

test("a_link_to_a_story_out_of_sight_says_where_it_goes", async ({ page }) => {
  await watchLines(page);
  await linked(page);
  await open(page);
  await drawn(page);
  await select(page, SELECTED);
  expect(await namesOver(page), "everything is in sight").toEqual([]);
  await canvas(page).focus();
  for (let i = 0; i < 9; i += 1) await page.keyboard.press("+");
  await held(page);
  const size = await canvas(page).evaluate((sheet) => ({ width: sheet.clientWidth, height: sheet.clientHeight })), lines = await linesOver(page);
  expect((await namesOver(page)).sort()).toEqual(["2 in Reservations", await titleOf(page, NEEDS.done)]);
  expect(lines).toHaveLength(3);
  for (const { to: [x, y] } of lines) {
    expect(Math.min(x, y, size.width - x, size.height - y), "it ends where it leaves the map").toBeLessThan(16);
    expect(Math.min(x, y, size.width - x, size.height - y), "and still on it").toBeGreaterThan(4);
  }
});

test("ends_out_of_sight_in_one_grove_share_a_name", async ({ page }) => {
  await watchLines(page);
  await withData(page, (data, at) => { data.edges = [...["story:events-00", "story:events-01", "story:events-12", NEEDS.done].map((id): [number, number] => [at(id), at(SELECTED)])]; });
  await open(page);
  await drawn(page);
  await select(page, SELECTED);
  await row(page, "Lending").click();
  await page.waitForTimeout(800);
  expect((await namesOver(page)).sort()).toEqual(["3 in Events", await titleOf(page, NEEDS.done)]);
});

test("pointing_elsewhere_keeps_the_links_in_both_directions", async ({ page }) => {
  await watchLines(page);
  await withData(page, (data, at) => { data.edges = [[at(NEEDS.open), at(SELECTED)], [at(SELECTED), at(NEEDED_BY)], [at(NEEDS.open), at("story:archive-14")]]; });
  await open(page);
  await drawn(page);
  const other = await leafOf(page, "story:archive-14");
  await select(page, SELECTED);
  const before = await linesOver(page);
  expect(before).toHaveLength(2);
  await page.mouse.move(...other);
  await expect(card(page).locator("strong")).toHaveText("Archive story 14");
  const during = await linesOver(page);
  expect(during).toHaveLength(3);
  for (const line of before) expect(during).toContainEqual(line);
  await page.mouse.move((await canvas(page).boundingBox())!.x + 3, (await canvas(page).boundingBox())!.y + 3);
  await expect(card(page)).toHaveCount(0);
  expect(await linesOver(page)).toEqual(before);
});

test("selection_is_shared_with_the_map", async ({ page }) => {
  await watchLines(page);
  await linked(page);
  await page.goto("/map-forest.html");
  await page.evaluate((wanted) => VizzerTestDriver.open(VizzerTestDriver.data().nodes.findIndex((node) => node.id === wanted)), SELECTED);
  const goTo = (view: string) => page.evaluate((hash) => { location.hash = hash; }, view);
  expect(await selectedId(page)).toBe(SELECTED);
  await goTo("forest");
  await drawn(page);
  await held(page);
  expect(await linesOver(page)).toHaveLength(3);
  await page.mouse.click(...await held(page));
  expect(await selectedId(page)).toBe(SELECTED);
  await page.locator("#close").click();
  await held(page);
  const other = await leafOf(page, NEEDED_BY);
  await page.mouse.click(...other);
  await expect.poll(() => selectedId(page)).toBe(NEEDED_BY);
  await goTo("constellation");
  await expect(page.locator("#cv")).toBeVisible();
  expect(await selectedId(page)).toBe(NEEDED_BY);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
});

test("closing_a_story_returns_the_focus", async ({ page }) => {
  await open(page);
  await drawn(page);
  const leaf = await leafOf(page, SELECTED);
  for (const close of [() => page.locator("#close").click(), () => page.keyboard.press("Escape")]) {
    await page.mouse.click(...leaf);
    await expect(page.locator("#dossier")).toHaveClass(/open/);
    await page.locator("#close").focus();
    await close();
    await expect(page.locator("#dossier")).not.toHaveClass(/open/);
    await expect(canvas(page)).toBeFocused();
  }
});

/* ---- what a grove needs ---- */

const groveNames = (page: Page) => page.locator(".forest-list .forest-name").allInnerTexts();
/** The groves the bracket points at, and whether its arm is broken. */
const arms = (page: Page) => page.evaluate(() => [...document.querySelectorAll<SVGElement>(".forest-bracket [data-arm]")]
  .flatMap((arm) => arm.dataset.arm!.split(" ").map((no) => ({ no: Number(no), broken: getComputedStyle(arm).strokeDasharray !== "none", edge: arm.dataset.edge ?? "", y: arm.getBoundingClientRect().y + arm.getBoundingClientRect().height / 2 }))));

test("brackets_match_the_dependencies_between_groves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchGroves(page);
  await withData(page, (data, at) => {
    data.edges = [["archive-01", "lending-03"], ["events-02", "lending-04"], ["lending-00", "lending-05"], ["lending-01", "events-09"]].map(([needs, by]) => [at(`story:${needs}`), at(`story:${by}`)]);
  });
  await open(page);
  await drawn(page);
  expect(await arms(page), "none before a grove is chosen").toEqual([]);
  const names = await groveNames(page), no = (name: string) => names.indexOf(name) + 1;
  for (const [name, needed] of [["Lending", ["Archive", "Events"]], ["Events", ["Lending"]], ["Archive", []]] as const) {
    await row(page, name).click();
    await held(page);
    const shown = await arms(page);
    expect(shown.map((arm) => arm.no), name).toEqual(needed.map(no));
    // Each arm ends at the row of its grove.
    for (const arm of shown) { const box = (await row(page, names[arm.no - 1]!).boundingBox())!; expect(Math.abs(box.y + box.height / 2 - arm.y)).toBeLessThan(2); }
    await expect(page.locator(".forest-bracket [data-ring]")).toHaveCount(needed.length ? 1 : 0);
    const { numbers } = await grovesShown(page);
    expect(Object.keys(numbers).map(Number).sort(), "numbers on the land").toEqual([no(name), ...needed.map(no)].sort());
  }
  // The bracket stays between the list and the land.
  await row(page, "Lending").click();
  const [list, bracket, map] = [".forest-list", ".forest-bracket", ".forest-map"].map((name) => page.locator(name)), [a, b, c] = [(await list!.boundingBox())!, (await bracket!.boundingBox())!, (await map!.boundingBox())!];
  expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
  expect(b.x + b.width).toBeLessThanOrEqual(c.x);
});

test("an_arm_is_dashed_when_one_needed_story_is_unfinished", async ({ page }) => {
  await withData(page, (data, at) => {
    // Two finished ones in Archive. In Events one is finished and one is not.
    data.edges = [["archive-01", "lending-03"], ["archive-02", "lending-04"], ["events-02", "lending-04"], ["events-12", "lending-03"]].map(([needs, by]) => [at(`story:${needs}`), at(`story:${by}`)]);
  });
  await open(page);
  await drawn(page);
  await row(page, "Lending").click();
  const names = await groveNames(page);
  expect((await arms(page)).map(({ no, broken }) => [names[no - 1], broken])).toEqual([["Archive", false], ["Events", true]]);
  await expect(page.locator(".forest-bracket")).toHaveAccessibleName("“Lending” needs “Archive” (finished) and “Events” (not finished)".replace(" and ", ", "));
  await page.getByRole("button", { name: "Whole forest" }).click();
  await expect(page.locator(".forest-bracket")).toHaveCount(0);
});

test("pointing_at_a_grove_marks_it_in_the_list_and_on_the_land", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchGroves(page);
  await open(page);
  await drawn(page);
  const { numbers } = await grovesShown(page), names = await groveNames(page), map = (await canvas(page).boundingBox())!;
  const marked = page.locator(".forest-list [data-marked] .forest-name"), join = page.locator(".forest-join path"), ring = page.locator(".forest-join circle");
  const check = async (no: number, where: string) => {
    await expect(marked, where).toHaveText(names[no - 1]!);
    const [line, circle, line2] = [(await join.boundingBox())!, (await ring.boundingBox())!, (await row(page, names[no - 1]!).boundingBox())!];
    expect(apart([circle.x + circle.width / 2, circle.y + circle.height / 2], [map.x + numbers[no]![0], map.y + numbers[no]![1]]), where).toBeLessThan(1.5);
    expect(line.x, "it starts at the list").toBeLessThan(line2.x + line2.width + 8);
    expect(line.x + line.width, "and ends at the ring").toBeGreaterThan(circle.x - 2);
  };
  for (const no of [2, 5]) {
    await row(page, names[no - 1]!).hover();
    await check(no, "from the list");
    await page.mouse.move(map.x + numbers[no]![0], map.y + numbers[no]![1]);
    await check(no, "from the land");
  }
  await page.mouse.move(map.x + 4, map.y + 4);
  await expect(marked).toHaveCount(0);
  await expect(page.locator(".forest-join")).toHaveCount(0);
  // Nor does a mark stay while the land is dragged by a number, or when filters hide the land.
  await page.mouse.move(map.x + numbers[5]![0], map.y + numbers[5]![1]);
  await expect(marked).toHaveCount(1);
  await page.mouse.down();
  await page.mouse.move(map.x + numbers[5]![0] + 40, map.y + numbers[5]![1], { steps: 3 });
  await expect(page.locator(".forest-join"), "while dragging").toHaveCount(0);
  await page.mouse.move(map.x + numbers[5]![0], map.y + numbers[5]![1], { steps: 3 });
  await page.mouse.up();
  await row(page, names[1]!).hover();
  await expect(page.locator(".forest-join")).toHaveCount(1);
  await setStatuses(page, false);
  await expect(page.locator(".forest-map")).toHaveAttribute("data-hidden");
  await expect(page.locator(".forest-join"), "over a hidden land").toHaveCount(0);
  await setStatuses(page, true);
  // In a grove the land has no number for a grove it does not need. Pointing shows it.
  await row(page, "Lending").click();
  await page.waitForTimeout(800);
  const other = names.indexOf("Reading room") + 1;
  await row(page, "Reading room").hover();
  await expect(page.locator(".forest-join circle"), "off the map there is only the line to the edge").toHaveAttribute("r", "0");
  await canvas(page).focus();
  for (let i = 0; i < 7; i += 1) await page.keyboard.press("-");
  await held(page);
  expect(Object.keys((await grovesShown(page)).numbers)).not.toContain(String(other));
  await row(page, "Reading room").hover();
  await expect(page.locator(".forest-join text")).toHaveText(String(other));
  await page.getByRole("button", { name: "Whole forest" }).click();
  await page.waitForTimeout(800);
  await row(page, names[1]!).hover();
  await expect(page.locator(".forest-join text"), "its number is there already").toHaveText("");
  // The ring follows its number while the land turns.
  await canvas(page).focus();
  await row(page, names[1]!).hover();
  await page.keyboard.press("ArrowLeft");
  const turned = (await grovesShown(page)).numbers[2]!, circle = (await ring.boundingBox())!;
  expect(apart(turned, numbers[2]!)).toBeGreaterThan(3);
  expect(apart([circle.x + circle.width / 2, circle.y + circle.height / 2], [map.x + turned[0], map.y + turned[1]])).toBeLessThan(1.5);
});

test("a_long_list_scrolls_and_brackets_end_at_its_edge", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 330 });
  await withData(page, (data, at) => { data.edges = [["lending-00", "archive-09"], ["reservations-00", "archive-09"], ["reservations-05", "archive-10"]].map(([needs, by]) => [at(`story:${needs}`), at(`story:${by}`)]); });
  await open(page);
  await drawn(page);
  const list = page.locator(".forest-list"), names = await groveNames(page), last = names.indexOf("Reservations") + 1;
  expect(await list.evaluate((box) => box.scrollHeight - box.clientHeight)).toBeGreaterThan(20);
  await row(page, "Archive").click();
  const box = (await list.boundingBox())!, hidden = (await arms(page)).find(({ no }) => no === last)!;
  expect(hidden).toMatchObject({ edge: "below", broken: true });
  expect(hidden.y).toBeLessThanOrEqual(box.y + box.height);
  expect(hidden.y).toBeGreaterThan(box.y + box.height - 20);
  await list.evaluate((scrolled) => { scrolled.scrollTop = scrolled.scrollHeight; });
  await expect.poll(async () => (await arms(page)).find(({ no }) => no === last)!.edge).toBe("");
  const seen = (await arms(page)).find(({ no }) => no === last)!, target = (await row(page, "Reservations").boundingBox())!;
  expect(Math.abs(target.y + target.height / 2 - seen.y)).toBeLessThan(2);
});

test("a_need_without_a_grove_is_named_below_the_map", async ({ page }) => {
  await withData(page, (data, at) => {
    // A capability with ground work only has no leaves, so it has no grove.
    Object.assign(data.nodes[at("story:events-12")]!, { foundation: true, c: "cap:ground" });
    data.edges = [[at("story:events-12"), at("story:lending-04")]];
  });
  await open(page);
  await drawn(page);
  await row(page, "Lending").click();
  await expect(page.locator(".forest-text")).toContainText("It also needs work that has no grove here: “cap:ground”.");
  await expect(page.locator(".forest-bracket")).toHaveCount(0);
});

/* ---- filters and search ---- */

/** Turns all statuses in the Filters menu on or off, and leaves the pointer where it is. */
const setStatuses = (page: Page, on: boolean) => page.evaluate((wanted) => {
  for (const key of [...document.querySelectorAll<HTMLElement>("#chips .chip[data-group]")].map((chip) => chip.dataset.group)) {
    const chip = document.querySelector<HTMLElement>(`#chips .chip[data-group="${key}"]`)!;
    if (chip.classList.contains("on") !== wanted) chip.click();
  }
}, on);
/** How many leaves are painted in full and how many faintly. */
const leavesShown = async (page: Page) => {
  const all = await marksCount(page), { full } = await grovesShown(page);
  return { full, faint: all - full };
};

test("filters_and_counters_fade_leaves", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchGroves(page);
  await withData(page, (data, at) => { for (const id of ["story:archive-09", "story:events-12"]) Object.assign(data.nodes[at(id)]!, { oq: [{ id: `q-${id}`, text: "Which one?" }] }); });
  await open(page);
  await drawn(page);
  const all = await marksCount(page), shipped = await page.evaluate(() => VizzerTestDriver.data().nodes.filter((node) => node.g === "shipped" && node.id.startsWith("story:")).length);
  expect(await leavesShown(page)).toEqual({ full: all, faint: 0 });
  const painted = await page.evaluate(() => (window as unknown as { strengths: number[] }).strengths.length);
  await page.evaluate(() => document.querySelector<HTMLElement>('#chips .chip[data-group="shipped"]')!.click());
  expect(await leavesShown(page)).toEqual({ full: all - shipped, faint: shipped });
  expect(await page.evaluate(() => (window as unknown as { strengths: number[] }).strengths.length), "none is gone").toBe(painted);
  expect(await page.locator("#searchcount").innerText()).toBe(`${all - shipped} items`);
  await page.evaluate(() => document.querySelector<HTMLElement>('#chips .chip[data-group="shipped"]')!.click());
  expect(await leavesShown(page)).toEqual({ full: all, faint: 0 });
  await page.locator("#counters").getByRole("button", { name: /Questions/ }).click();
  expect(await leavesShown(page), "the two with an open question").toEqual({ full: 2, faint: all - 2 });
});

test("search_fades_leaves_and_keeps_the_counts", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchGroves(page);
  await open(page);
  await drawn(page);
  const all = await marksCount(page), list = await page.locator(".forest-done").allInnerTexts();
  await page.locator("#searchinput").fill("lending");
  await expect.poll(() => leavesShown(page)).toEqual({ full: 7, faint: all - 7 });
  expect(await page.locator(".forest-done").allInnerTexts()).toEqual(list);
  // Without a match every leaf is faint, and the land stays.
  await page.locator("#searchinput").fill("no such story");
  await expect.poll(() => leavesShown(page)).toEqual({ full: 0, faint: all });
  await expect(canvas(page)).toBeVisible();
  await page.locator("#searchinput").fill("");
  await expect.poll(() => leavesShown(page)).toEqual({ full: all, faint: 0 });
});

/** The rings on the sheet over the land, from its last drawing. */
const watchRings = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { clearRect, beginPath, arc, stroke } = paint;
  const seen = Object.assign(window, { rings: 0 });
  let radius = 0;
  paint.clearRect = function (...box) { if (this.canvas.matches(".forest-over")) seen.rings = 0; clearRect.apply(this, box); };
  paint.beginPath = function () { radius = 0; beginPath.call(this); };
  paint.arc = function (...circle) { radius = circle[2]; arc.apply(this, circle); };
  paint.stroke = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
    if (radius >= 8 && this.canvas.matches(".forest-over")) seen.rings += 1;
    return (stroke as (...all: unknown[]) => void).apply(this, rest);
  } as typeof stroke;
});
const ringsShown = async (page: Page) => { await held(page); return page.evaluate(() => (window as unknown as { rings: number }).rings); };
const matchesListed = async (page: Page) => (await page.locator(".land-matches").allInnerTexts()).map((text) => { expect(text).toMatch(/^\d+ match$/); return parseInt(text); });

test("a_search_rings_the_matches_and_counts_them_in_the_list", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchRings(page);
  await open(page);
  await drawn(page);
  expect(await ringsShown(page)).toBe(0);
  expect(await matchesListed(page)).toEqual([]);
  /** Where the numbers and names stand, as pairs of left edge and width. */
  const places = () => page.locator(".forest-list :is(.forest-no,.forest-name)").evaluateAll((all) => all.map((one) => { const { left, width } = one.getBoundingClientRect(); return [Math.round(left), Math.round(width)]; }));
  const before = await places();
  await page.locator("#searchinput").fill("lending");
  await expect.poll(() => ringsShown(page)).toBe(7);
  // Seen, not only drawn: seven rings of at least 8 pixels radius leave well over 200 dark points on their sheet.
  const ringed = () => page.locator(".forest-over").evaluate((sheet: HTMLCanvasElement) => sheet.getContext("2d")!.getImageData(0, 0, sheet.width, sheet.height).data.filter((value, i) => i % 4 === 3 && value > 100).length);
  expect(await ringed()).toBeGreaterThan(200);
  const listed = await matchesListed(page);
  expect(listed.reduce((sum, count) => sum + count, 0)).toBe(7);
  expect(listed.every((count) => count > 0), "a grove without a match says nothing").toBe(true);
  const [number, name] = before as [[number, number], [number, number]];
  expect(name[0], "the name stands beside its number").toBeGreaterThan(number[0]);
  expect(name[1], "and has most of the row").toBeGreaterThan(100);
  const after = await places();
  before.forEach(([left, width], i) => { expect(after[i]![0]).toBe(left); expect(after[i]![1]).toBeGreaterThan(width! - 12); });
  await page.locator("#searchinput").fill("no such story");
  await expect.poll(() => ringsShown(page)).toBe(0);
  expect(await matchesListed(page)).toEqual([]);
  await page.locator("#searchinput").fill("lending");
  await expect.poll(() => ringsShown(page)).toBe(7);
  await page.locator("#searchinput").fill("");
  await expect.poll(() => ringsShown(page), "the last rings go too").toBe(0);
  expect(await matchesListed(page)).toEqual([]);
});

test("more_than_fifty_matches_are_counted_but_not_ringed", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchRings(page);
  // All but the last twenty stories share a word: 57 of 77.
  await withData(page, (data) => { data.nodes.filter((node) => !node.foundation && (node.role || "delivery") === "delivery").slice(0, 57).forEach((node, index) => { node.q += index < 50 ? " quokka wombat" : " quokka"; }); });
  await open(page);
  await drawn(page);
  await page.locator("#searchinput").fill("quokka");
  await expect.poll(async () => (await matchesListed(page)).reduce((sum, count) => sum + count, 0)).toBe(57);
  expect(await ringsShown(page)).toBe(0);
  await page.locator("#searchinput").fill("wombat");
  await expect.poll(() => ringsShown(page)).toBe(50);
});

test("the_search_count_stays_clear_of_the_field", async ({ page }) => {
  await open(page);
  await page.locator("#searchinput").fill("lending");
  const count = page.locator("#searchcount");
  await expect(count).toHaveText("7 of 77 match");
  const field = (await page.locator("#searchinput").boundingBox())!, text = (await count.boundingBox())!;
  expect(text.y).toBeGreaterThanOrEqual(field.y + field.height);
});

test("an_excluded_leaf_cannot_be_pointed_at", async ({ page }) => {
  await open(page);
  await drawn(page);
  const out = await leafOf(page, "story:lending-04"), kept = await leafOf(page, "story:archive-09");
  await page.mouse.move(...out);
  await expect(card(page).locator("strong")).toHaveText("Lending story 04");
  await page.locator("#searchinput").fill("archive");
  await expect(card(page), "the one pointed at").toHaveCount(0);
  await page.mouse.move(out[0] + 1, out[1]);
  await page.mouse.move(...out);
  await held(page);
  await expect(card(page)).toHaveCount(0);
  await page.mouse.click(...out);
  await held(page);
  expect(await selectedId(page), "nor opened").toBe("none");
  await page.mouse.move(...kept);
  await expect(card(page).locator("strong")).toHaveText("Archive story 09");
});

test("a_filter_keeps_the_selected_story_and_its_links", async ({ page }) => {
  await watchLines(page);
  await linked(page);
  await open(page);
  await drawn(page);
  await select(page, SELECTED);
  const before = await linesOver(page);
  expect(before).toHaveLength(3);
  const stays = async () => {
    await held(page);
    expect(await selectedId(page)).toBe(SELECTED);
    await expect(page.locator("#dossier")).toHaveClass(/open/);
    expect(await linesOver(page)).toEqual(before);
  };
  await page.locator("#searchinput").fill("archive");
  await stays();
  await page.locator("#searchinput").fill("");
  const status = await page.evaluate((id) => VizzerTestDriver.data().nodes.find((node) => node.id === id)!.g, SELECTED);
  await page.evaluate((key) => document.querySelector<HTMLElement>(`#chips .chip[data-group="${key}"]`)!.click(), status);
  await expect(page.locator(`#chips .chip[data-group="${status}"]`)).not.toHaveClass(/\bon\b/);
  await stays();
});

test("the_size_of_a_story_shows_on_its_leaf_and_in_its_text", async ({ page }) => {
  const sizes: Record<string, number> = { "story:archive-09": 5, "story:archive-10": 1 };
  await withData(page, (data, at) => {
    Object.assign(data, { hasSizes: true });
    for (const [id, size] of Object.entries(sizes)) Object.assign(data.nodes[at(id)]!, { g: "specced", size: { state: "known", size } });
    Object.assign(data.nodes[at("story:archive-11")]!, { g: "specced" });
  });
  await open(page);
  await drawn(page);
  for (const [id, text] of [["story:archive-09", "Size 5 of 5."], ["story:archive-10", "Size 1 of 5."], ["story:archive-11", "Size not recorded."]] as const) {
    await page.mouse.move(...await leafOf(page, id));
    await expect(card(page)).toContainText(text);
  }
});

/* ---- the stories of a grove, in the list ---- */

const storiesButton = (page: Page) => page.locator(".forest-stories > button");
const entry = (page: Page, title: string) => page.locator(".forest-stories li button").filter({ hasText: title });
/** Opens the stories of a grove by keyboard. */
const list = async (page: Page, name: string) => {
  await row(page, name).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(storiesButton(page)).toBeFocused();
  if (await storiesButton(page).getAttribute("aria-expanded") === "false") await page.keyboard.press("Enter");
};

test("every_story_opens_from_the_keyboard", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await expect(storiesButton(page), "none before a grove is chosen").toHaveCount(0);
  const all = await page.evaluate(() => VizzerTestDriver.data().nodes.filter((node) => !node.foundation && (node.role || "delivery") === "delivery").map(({ id }) => id).sort());
  const opened: string[] = [];
  for (const name of await groveNames(page)) {
    await list(page, name);
    const count = await page.locator(".forest-stories li").count();
    for (let place = 0; place < count; place += 1) {
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(page.locator("#dossier")).toHaveClass(/open/);
      opened.push(await selectedId(page));
      await page.keyboard.press("Escape");
      await expect(page.locator("#dossier")).not.toHaveClass(/open/);
    }
  }
  expect(opened.sort()).toEqual(all);
  // Escape leaves the grove. Its stories go, and the focus stays in the list.
  await page.keyboard.press("Escape");
  await expect(page.locator(".forest-stories")).toHaveCount(0);
  await expect(row(page, (await groveNames(page)).at(-1)!)).toBeFocused();
});

test("spoken_names_say_finished_open_or_waiting", async ({ page }) => {
  await linked(page);
  await open(page);
  await drawn(page);
  await list(page, "Lending");
  await expect(storiesButton(page)).toHaveAttribute("aria-expanded", "true");
  const wanted = await page.evaluate(() => {
    const { nodes, edges } = VizzerTestDriver.data() as unknown as { nodes: { t: string; g: string; id: string }[]; edges: [number, number][] };
    return nodes.flatMap((node, index) => !node.id.startsWith("story:lending-") ? [] : [`${node.t}, ${node.g === "shipped" ? "finished"
      : edges.some(([needed, by]) => by === index && needed !== index && nodes[needed]!.g !== "shipped") ? "waiting" : "open"}`]).sort();
  });
  expect(new Set(wanted.map((name) => name.split(", ").at(-1))), "all three are in this grove").toEqual(new Set(["finished", "open", "waiting"]));
  const stories = page.getByRole("list", { name: "Stories of “Lending”" });
  for (const name of wanted) await expect(stories.getByRole("button", { name, exact: true })).toHaveCount(1);
  await expect(stories.getByRole("button")).toHaveCount(wanted.length);
});

test("excluded_stories_stay_in_the_list_and_say_so", async ({ page }) => {
  await open(page);
  await drawn(page);
  await list(page, "Lending");
  const count = await page.locator(".forest-stories li").count();
  await page.locator("#searchinput").fill("lending story 04");
  await expect(page.locator(".forest-stories li")).toHaveCount(count);
  const out = page.locator(".forest-stories").getByRole("button", { name: /, filtered out$/ });
  await expect(out).toHaveCount(count - 1);
  await expect(out.first()).toContainText("filtered out");
  await expect(entry(page, "Lending story 04")).not.toContainText("filtered out");
  // It still opens, and the filter stays.
  await entry(page, "Lending story 03").click();
  expect(await selectedId(page)).toBe("story:lending-03");
  await expect(entry(page, "Lending story 03")).toHaveAttribute("aria-current", "true");
  await expect(out).toHaveCount(count - 1);
});

test("closing_returns_the_focus_to_the_list_entry", async ({ page }) => {
  await linked(page);
  await open(page);
  await drawn(page);
  await list(page, "Lending");
  for (const close of [() => page.locator("#close").click(), () => page.keyboard.press("Escape")]) {
    await entry(page, "Lending story 04").click();
    await page.locator("#close").focus();
    await close();
    await expect(page.locator("#dossier")).not.toHaveClass(/open/);
    await expect(entry(page, "Lending story 04")).toBeFocused();
  }
  // Another story on the way changes nothing. A story opened on the land returns to the land.
  await entry(page, "Lending story 04").click();
  await page.locator("#dossier [data-j]").first().click();
  await expect.poll(() => selectedId(page)).not.toBe("story:lending-04");
  await page.locator("#close").click();
  await expect(entry(page, "Lending story 04")).toBeFocused();
  await held(page);
  await page.mouse.click(...await leafOf(page, "story:lending-04"));
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.locator("#close").click();
  await expect(canvas(page)).toBeFocused();
  // An entry scrolled out of sight comes back into it.
  await row(page, "Archive").click();
  const box = page.locator(".forest-stories ul"), first = page.locator(".forest-stories li button").first();
  await first.click();
  await box.evaluate((list) => { list.scrollTop = list.scrollHeight; });
  await expect(first).not.toBeInViewport();
  await page.locator("#close").click();
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport();
  await row(page, "Lending").click();
  // Without its entry, the grove you are in takes the focus.
  await entry(page, "Lending story 04").click();
  await storiesButton(page).click();
  await page.locator("#close").click();
  await expect(row(page, "Lending")).toBeFocused();
});

test("an_open_list_keeps_the_other_groves_and_their_brackets_near", async ({ page }) => {
  await withData(page, (data, at) => { data.edges = [["lending-00", "archive-09"]].map(([needs, by]) => [at(`story:${needs}`), at(`story:${by}`)]); });
  await open(page);
  await drawn(page);
  await list(page, "Archive");
  const stories = page.locator(".forest-stories ul");
  expect(await stories.evaluate((box) => box.scrollHeight - box.clientHeight), "its stories scroll by themselves").toBeGreaterThan(0);
  const target = (await row(page, "Lending").boundingBox())!;
  await expect.poll(async () => { const [arm] = await arms(page); return arm?.edge === "" && Math.abs(target.y + target.height / 2 - arm.y) < 2; }).toBe(true);
  // The stories stay open in the next grove, and can be closed.
  await row(page, "Lending").click();
  await expect(page.locator(".forest-stories li")).toHaveCount(7);
  await storiesButton(page).click();
  await expect(page.locator(".forest-stories li")).toHaveCount(0);
});

test("new_land_is_kept_for_the_project", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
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
  await expect(page.locator(".forest-text"), "one grove has none to compare with").not.toContainText("barest grove");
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
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = errorsOf(page);
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("refused", "SecurityError"); } }));
  await open(page);
  await drawn(page);
  const first = await pixels(page);
  await expect(page.getByRole("button", { name: "Hide key" })).toBeVisible();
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

test("a_newer_choice_replaces_a_drawing_in_progress", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint, seen = Object.assign(window, { shown: [] as string[] });
    // What a drawing leaves on the sheet is there once the code that made it has ended.
    paint.clearRect = function (...box) {
      if (this.canvas.matches(".forest-map canvas[role]")) queueMicrotask(() => seen.shown.push(this.canvas.toDataURL()));
      clearRect.apply(this, box);
    };
  });
  await open(page, "/constellation.html");
  await drawn(page);
  const first = await pixels(page);
  await page.evaluate(async () => {
    (window as unknown as { shown: string[] }).shown = [];
    const press = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(".forest-buttons button")].find((one) => one.textContent === name)!.click();
    press("New land");
    // The work begins after the frame that says "Drawing the forest". It takes many pieces, so the second choice comes in the middle of it.
    while (!document.querySelector(".forest-wait")) await new Promise(requestAnimationFrame);
    for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
    if (document.querySelector(".forest-map canvas[data-ready]")) throw new Error("the first drawing was already done");
    press("New trees");
  });
  await expect(page.locator(".forest-wait")).toHaveCount(0, { timeout: 15_000 });
  await drawn(page);
  const last = await pixels(page), shown = await page.evaluate(() => (window as unknown as { shown: string[] }).shown);
  expect(last).not.toBe(first);
  expect(shown.length).toBeGreaterThan(0);
  expect(shown.filter((picture) => picture !== first && picture !== last), "the older one never appears").toEqual([]);
  await page.reload();
  await drawn(page);
  expect(await pixels(page), "the land and the trees of both choices").toBe(last);
});

test("nothing_is_drawn_before_the_view_is_opened", async ({ page }) => {
  await page.addInitScript(() => {
    // Long work runs in pieces that are started by a message, or in a worker.
    const seen = Object.assign(window, { started: { channels: 0, workers: 0 } }).started;
    window.MessageChannel = class extends MessageChannel { constructor() { super(); seen.channels += 1; } };
    window.Worker = class extends Worker { constructor(...from: ConstructorParameters<typeof Worker>) { super(...from); seen.workers += 1; } };
  });
  await page.goto("/constellation.html#constellation");
  const started = () => page.evaluate(() => ({ ...(window as unknown as { started: { channels: number; workers: number } }).started }));
  await expect(page.locator("#cv")).toBeVisible();
  await page.waitForTimeout(1_500);
  const before = await started();
  expect(before.workers).toBe(0);
  expect(before.channels, "only the one React has").toBeLessThanOrEqual(1);
  await expect(canvas(page)).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#forest"; });
  await drawn(page);
  expect((await started()).channels, "the forest's own work is counted").toBeGreaterThan(before.channels);
});

test("the_cluster_map_is_not_painted_behind_another_view", async ({ page }) => {
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { stroke } = paint, seen = Object.assign(window, { behind: 0 });
    paint.stroke = function (this: CanvasRenderingContext2D, ...rest: []) { if (["cv", "bgcv"].includes(this.canvas.id)) seen.behind += 1; stroke.apply(this, rest); };
  });
  await open(page);
  await drawn(page);
  const strokesWhile = (act: () => Promise<unknown>) => page.evaluate(() => { (window as unknown as { behind: number }).behind = 0; }).then(act).then(() => page.evaluate(() => (window as unknown as { behind: number }).behind));
  const box = (await canvas(page).boundingBox())!;
  const move = async () => { for (let step = 0; step < 10; step += 1) await page.mouse.move(box.x + 200 + step * 20, box.y + 200); await page.waitForTimeout(300); };
  expect(await strokesWhile(move), "in the forest").toBe(0);
  const places = await page.evaluate(() => [0, 1].map((index) => (VizzerTestDriver as unknown as { point(at: number): { x: number; y: number } }).point(index)));
  expect(places[0], "asked for its places, the hidden map works them out").not.toEqual(places[1]);
  await page.evaluate(() => { location.hash = "#constellation"; });
  await expect(page.locator("#cv")).toBeVisible();
  expect(await strokesWhile(move), "on the cluster map itself").toBeGreaterThan(0);
});

test("the_cluster_map_comes_back_at_once_as_things_are_now", async ({ page }) => {
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { stroke } = paint, seen = Object.assign(window, { map: { strokes: 0, colors: new Map<string, number>() } }).map;
    paint.stroke = function (this: CanvasRenderingContext2D, ...rest: []) {
      if (this.canvas.id === "cv") { seen.strokes += 1; const color = `${this.strokeStyle}`; seen.colors.set(color, (seen.colors.get(color) ?? 0) + 1); }
      stroke.apply(this, rest);
    };
  });
  type Seen = { map: { strokes: number; colors: Map<string, number> } };
  /** What the map paints in the first two frames after a change, and in the time without any input after it. */
  const painted = (change: string) => page.evaluate(async (hash) => {
    const { map } = window as unknown as Seen;
    map.strokes = 0;
    map.colors.clear();
    if (hash) location.hash = hash;
    while (document.querySelector<HTMLElement>("#cv")!.hidden) await new Promise(requestAnimationFrame);
    for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
    const first = { strokes: map.strokes, color: [...map.colors].sort((a, b) => b[1] - a[1])[0]?.[0] };
    await new Promise((done) => setTimeout(done, 2_000));
    map.strokes = 0;
    await new Promise((done) => setTimeout(done, 600));
    return { ...first, idle: map.strokes };
  }, change);
  await page.goto("/map-forest.html#constellation");
  await page.waitForTimeout(500);
  const before = await painted("");
  await page.evaluate(() => { location.hash = "#forest"; });
  await drawn(page);
  await page.evaluate(() => { document.documentElement.dataset.theme = "cyber"; });
  await page.waitForTimeout(500);
  const back = await painted("#constellation");
  expect(back.strokes, "in its first frames").toBeGreaterThan(0);
  expect(back.color, "most lines have the color of the theme chosen meanwhile").not.toBe(before.color);
  expect(back.color).toBe((await painted("")).color);
  expect(back.idle, "and its glow goes on without input").toBeGreaterThan(0);
});

test("a_large_forest_has_all_its_marks_when_it_rests", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect, stroke, fill } = paint, seen = Object.assign(window, { drawings: [] as { strokes: number; leaves: number }[] });
    const isLand = (context: CanvasRenderingContext2D) => context.canvas.matches(".forest-map canvas[role]");
    paint.clearRect = function (...box) { if (isLand(this)) seen.drawings.push({ strokes: 0, leaves: 0 }); clearRect.apply(this, box); };
    paint.stroke = function (this: CanvasRenderingContext2D, ...rest: []) { if (isLand(this)) seen.drawings.at(-1)!.strokes += 1; stroke.apply(this, rest); };
    // Each leaf has a path of its own, and a finished one a second for its blade.
    paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) { if (isLand(this) && rest[0] instanceof Path2D) seen.drawings.at(-1)!.leaves += 1; return (fill as (...all: unknown[]) => void).apply(this, rest); } as typeof fill;
  });
  const drawings = () => page.evaluate(() => (window as unknown as { drawings: { strokes: number; leaves: number }[] }).drawings.splice(0));
  for (const [path, large] of [["/constellation.html", true], ["/map-forest.html", false]] as const) {
    await open(page, path);
    await drawn(page);
    await page.waitForTimeout(400);
    const rest = (await drawings()).at(-1)!, box = (await canvas(page).boundingBox())!;
    await page.mouse.move(box.x + 300, box.y + 300);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1) await page.mouse.move(box.x + 300 + step * 3, box.y + 300);
    const turned = await drawings(), moving = Math.max(...turned.map(({ strokes }) => strokes));
    await page.waitForTimeout(500);
    const paused = (await drawings()).at(-1);
    if (large) {
      expect(paused!.strokes, "all marks when a drag pauses").toBeGreaterThan(rest.strokes * 0.9);
      expect(paused!.leaves, "individual leaves while the button stays down").toBe(rest.leaves);
    }
    await page.mouse.up();
    await page.waitForTimeout(500);
    const after = (await drawings()).at(-1) ?? paused;
    expect(rest.leaves).toBeGreaterThan(100);
    if (large) {
      expect(moving, "fewer pen changes while it turns").toBeLessThan(rest.strokes * 0.7);
      expect(Math.min(...turned.map(({ leaves }) => leaves)), "its leaves share paths").toBeLessThan(rest.leaves * 0.5);
      expect(after!.strokes, "all marks once it rests").toBeGreaterThan(rest.strokes * 0.9);
      expect(after!.leaves, "and each leaf on its own").toBe(rest.leaves);
    } else {
      expect(moving, "a small forest turns with all its marks").toBeGreaterThan(rest.strokes * 0.9);
      expect(new Set(turned.map(({ leaves }) => leaves))).toEqual(new Set([rest.leaves]));
    }
  }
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

// Story: product-spec/stories/forest-water-and-wind.md
/** Count actual paints, even when a sheet is hidden or has been taken out of the page. */
const watchMovement = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
  const movement = Object.assign(window, { forestMovement: { water: 0, leaves: 0 } }).forestMovement;
  paint.clearRect = function (...box) {
    if (this.canvas.matches(".forest-water")) movement.water += 1;
    if (this.canvas.matches(".forest-leaves")) movement.leaves += 1;
    clearRect.apply(this, box);
  };
});
const movementPaints = (page: Page) => page.evaluate(() => ({ ...(window as unknown as { forestMovement: { water: number; leaves: number } }).forestMovement }));
const movingPixels = (page: Page, layer: "water" | "leaves") => page.locator(`.forest-${layer}`).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL());

test("leaves_move_at_rest_and_hold_while_one_is_read", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await watchMovement(page);
  await open(page);
  await drawn(page);
  const leaf = await leafOf(page, "story:archive-09");
  await page.mouse.move(5, 5);
  await page.waitForTimeout(1_000);
  const first = await movingPixels(page, "leaves"), wet = await movingPixels(page, "water");
  await expect.poll(() => movingPixels(page, "leaves")).not.toBe(first);
  await expect.poll(() => movingPixels(page, "water")).not.toBe(wet);
  await page.mouse.move(...leaf);
  await expect(card(page)).toBeVisible();
  await expect(page.locator(".forest-water")).toHaveAttribute("data-faded", "true");
  await expect(page.locator(".forest-leaves")).toHaveAttribute("data-faded", "true");
  await page.waitForTimeout(500);
  const still = await movingPixels(page, "leaves"), before = await movementPaints(page);
  await page.waitForTimeout(500);
  expect(await movingPixels(page, "leaves")).toBe(still);
  expect((await movementPaints(page)).leaves).toBe(before.leaves);
  expect((await movementPaints(page)).water).toBeGreaterThan(before.water);
  await page.mouse.click(...leaf);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.mouse.move(5, 5);
  await page.waitForTimeout(800);
  const selected = await movementPaints(page);
  await page.waitForTimeout(500);
  expect((await movementPaints(page)).leaves).toBe(selected.leaves);
  expect((await movementPaints(page)).water).toBeGreaterThan(selected.water);
  await page.locator("#close").click();
  await expect.poll(async () => (await movementPaints(page)).leaves).toBeGreaterThan(selected.leaves);
});

test("movement_waits_for_the_drag_to_end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await watchMovement(page);
  await open(page, "/constellation.html");
  await drawn(page);
  const initial = await movementPaints(page);
  await expect.poll(async () => (await movementPaints(page)).leaves).toBeGreaterThan(initial.leaves + 2);
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + 300, box.y + 300);
  await page.mouse.down();
  await page.mouse.move(box.x + 360, box.y + 320);
  await page.waitForTimeout(500);
  const paused = await movementPaints(page);
  await page.waitForTimeout(500);
  expect(await movementPaints(page)).toEqual(paused);
  await page.mouse.up();
  await page.mouse.move(5, 5);
  await expect.poll(async () => (await movementPaints(page)).water).toBeGreaterThan(paused.water + 2);
  await expect.poll(async () => (await movementPaints(page)).leaves).toBeGreaterThan(paused.leaves + 2);
});

test("nothing_moves_with_reduced_motion_or_in_another_view", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchMovement(page);
  await open(page);
  await drawn(page);
  await page.waitForTimeout(400);
  const first = await movementPaints(page), paper = await pixels(page), wet = await movingPixels(page, "water");
  await page.waitForTimeout(500);
  expect(await movementPaints(page)).toEqual(first);
  expect(await pixels(page)).toBe(paper);
  expect(await movingPixels(page, "water")).toBe(wet);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(async () => (await movementPaints(page)).leaves).toBeGreaterThan(first.leaves + 2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(400);
  const stopped = await movementPaints(page);
  await page.waitForTimeout(500);
  expect(await movementPaints(page)).toEqual(stopped);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(async () => (await movementPaints(page)).water).toBeGreaterThan(stopped.water + 2);
  await page.evaluate(() => { location.hash = "#dashboard"; });
  await expect(canvas(page)).toHaveCount(0);
  const other = await movementPaints(page);
  await page.waitForTimeout(500);
  expect(await movementPaints(page)).toEqual(other);
});

test("movement_stops_while_the_page_is_hidden", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await watchMovement(page);
  await open(page);
  await drawn(page);
  await expect.poll(async () => (await movementPaints(page)).leaves).toBeGreaterThan(3);
  // Deliver the browser's visibility event without relying on the test runner's window focus.
  const visibility = (hidden: boolean) => page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: hidden ? "hidden" : "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await visibility(true);
  const stopped = await movementPaints(page);
  await page.waitForTimeout(600);
  expect(await movementPaints(page)).toEqual(stopped);
  await visibility(false);
  await expect.poll(async () => (await movementPaints(page)).water).toBeGreaterThan(stopped.water + 2);
  await expect.poll(async () => (await movementPaints(page)).leaves).toBeGreaterThan(stopped.leaves + 2);
  await setStatuses(page, false);
  await expect(canvas(page)).toBeHidden();
  const filtered = await movementPaints(page);
  await page.waitForTimeout(500);
  expect(await movementPaints(page)).toEqual(filtered);
  await setStatuses(page, true);
  await expect.poll(async () => (await movementPaints(page)).water).toBeGreaterThan(filtered.water + 2);
});

test("movement_stops_behind_a_story_that_fills_the_page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await watchMovement(page);
  await open(page);
  await drawn(page);
  await page.evaluate(() => VizzerTestDriver.open(0));
  await expect.poll(async () => (await movementPaints(page)).water).toBeGreaterThan(3);
  // The mark a story reader sets while it fills the page; its own tests cover that it does.
  await page.evaluate(() => document.documentElement.toggleAttribute("data-story-page", true));
  await page.waitForTimeout(100);
  const covered = await movementPaints(page);
  await page.waitForTimeout(500);
  expect(await movementPaints(page)).toEqual(covered);
  await page.evaluate(() => document.documentElement.removeAttribute("data-story-page"));
  await expect.poll(async () => (await movementPaints(page)).water).toBeGreaterThan(covered.water + 3);
});

test("leaves_look_the_same_on_their_own_sheet", async ({ page }) => {
  // A selected story holds the leaves still, so both drawings can be compared.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchMovement(page);
  await open(page);
  await page.addStyleTag({ content: ".forest-water{visibility:hidden}" });
  await drawn(page);
  const box = (await canvas(page).boundingBox())!, clip = { ...box, width: 760 };
  for (const inside of [false, true]) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (inside) await page.getByRole("button", { name: /Lending/ }).first().click();
    await page.evaluate(() => VizzerTestDriver.open(0));
    await held(page);
    await page.waitForTimeout(300);
    const whole = await page.screenshot({ clip });
    const before = await movementPaints(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // The land is drawn, rests, and its leaves come on their own sheet.
    await expect.poll(async () => (await movementPaints(page)).water).toBeGreaterThan(before.water + 5);
    const marks = await page.locator(".forest-leaves").evaluate((sheet: HTMLCanvasElement) => sheet.getContext("2d")!.getImageData(0, 0, sheet.width, sheet.height).data.filter((value, i) => i % 4 === 3 && value > 0).length);
    expect(marks, "the leaves are on their own sheet").toBeGreaterThan(1_000);
    const share = await differing(page, await page.screenshot({ clip }), whole) / (clip.width * clip.height);
    console.log(`leaves on their own sheet${inside ? ", in a grove" : ""}: ${(share * 100).toFixed(3)} % of the picture differs`);
    expect(share).toBeLessThan(0.002);
  }
});

// Story: product-spec/stories/forest-key.md
test.describe("forest key", () => {
  const key = (page: Page) => page.locator(".land-key");
  const button = (page: Page) => page.locator(".land-key-button");
  const clock = async (page: Page) => {
    await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T12:00:01Z"));
  };
  const expanded = (page: Page, open: boolean) => expect(button(page)).toHaveAttribute("aria-expanded", String(open));
  const press = (page: Page) => button(page).evaluate((element: HTMLButtonElement) => element.click());

  test("key_is_open_once_then_folds_into_its_button", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await clock(page);
    await open(page);
    await expanded(page, true);
    await expect(key(page)).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("vizzer:forest-key-seen"))).toBe("1");
    await page.clock.fastForward(8999);
    await expanded(page, true);
    await page.clock.fastForward(1);
    await expanded(page, false);
    await expect(page.locator(".land-key-flight").first()).toBeAttached();
    await expect(key(page)).toBeHidden();
    await expect(button(page).locator("svg").first()).toBeVisible();
    await page.reload();
    await expanded(page, false);
    await expect(key(page)).toBeHidden();
  });

  test("key_stays_while_pointed_at_or_focused", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await clock(page);
    await open(page);
    await page.clock.fastForward(2000);
    await key(page).hover();
    await page.clock.fastForward(10000);
    await expanded(page, true);
    await button(page).hover();
    await page.clock.fastForward(10000);
    await expanded(page, true);
    await page.mouse.move(0, 0);
    await page.keyboard.press("Tab");
    await key(page).focus();
    await expect(key(page)).toBeFocused();
    expect(await key(page).evaluate((element) => element.matches(":focus-visible"))).toBe(true);
    await page.clock.fastForward(10000);
    await expanded(page, true);
    await button(page).focus();
    await page.clock.fastForward(10000);
    await expanded(page, true);
    await button(page).evaluate((element: HTMLButtonElement) => element.blur());
    await page.clock.fastForward(6999);
    await expanded(page, true);
    await page.clock.fastForward(1);
    await expanded(page, false);
  });

  test("key_button_works_during_the_movement_and_says_its_state", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);
    const id = await key(page).getAttribute("id");
    await expect(button(page)).toHaveAttribute("aria-controls", id!);
    await expect(page.getByRole("button", { name: "Hide key" })).toBeVisible();
    // Capture the actual animation and reverse it before another frame can move it.
    const reversal = await page.evaluate(async () => {
      const button = document.querySelector<HTMLButtonElement>(".land-key-button")!;
      button.click();
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      const mark = document.querySelector(".land-key-flight")!, animation = mark.getAnimations()[0]!;
      const before = mark.getBoundingClientRect();
      const closing = button.getAttribute("aria-expanded");
      button.click();
      const after = mark.getBoundingClientRect();
      return { closing, opening: button.getAttribute("aria-expanded"), same: mark.getAnimations()[0] === animation,
        distance: Math.hypot(before.x - after.x, before.y - after.y), reversed: animation.playbackRate === -1 };
    });
    expect(reversal).toMatchObject({ closing: "false", opening: "true", same: true, reversed: true });
    expect(reversal.distance).toBeLessThan(1);
    await expect(page.getByRole("button", { name: "Hide key" })).toBeVisible();
    await expect(page.locator(".land-key-flight")).toHaveCount(0);
    await expect(key(page)).toBeVisible();
    await press(page);
    await expect(page.getByRole("button", { name: "Show key" })).toBeVisible();
    // Changing the OS preference in flight settles at the requested end.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(key(page)).toBeHidden();
    await expect(page.locator(".land-key-flight")).toHaveCount(0);
  });

  test("closing_the_key_gives_the_keyboard_to_its_button", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page);
    await key(page).focus();
    await expect(key(page)).toBeFocused();
    // As a screen reader presses it, without moving the focus there first.
    await press(page);
    await expect(key(page)).toBeHidden();
    await expect(button(page)).toBeFocused();
  });

  test("the_key_arrives_at_once_when_the_view_changes_its_size", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await open(page);
    await drawn(page);
    // Slowed down, so that only the new size can end it within the time of this test.
    await press(page);
    await page.evaluate(() => { for (const one of document.getAnimations()) one.playbackRate = 0.01; });
    await expect(page.locator(".land-key-flight").first()).toBeAttached();
    await page.setViewportSize({ width: 1200, height: 800 });
    await expect(page.locator(".land-key-flight")).toHaveCount(0);
    await expect(key(page)).toBeHidden();
    await expanded(page, false);
  });

  test("the_card_of_a_leaf_stays_beside_the_open_key", async ({ page }) => {
    await withData(page, (data) => { for (const node of data.nodes) node.t += " with a title that goes on and on until the card of its leaf is as wide as it may become on this map"; });
    await open(page);
    await drawn(page);
    await button(page).click();
    await expect(key(page)).toBeHidden();
    await button(page).click();
    await expect(page.locator(".land-key-flight")).toHaveCount(0);
    const map = (await page.locator(".forest-map").boundingBox())!, card = page.locator(".forest-card"), box = (await key(page).boundingBox())!;
    for (let step = 0; step < 400 && !(await card.count()); step += 1) await page.mouse.move(map.x + map.width * (0.2 + ((step * 37) % 50) / 100), map.y + map.height * (0.15 + ((step * 53) % 40) / 100));
    const { x, width } = (await card.boundingBox())!;
    expect(width, "the card is as wide as it may be").toBeGreaterThan(300);
    expect(x + width).toBeLessThanOrEqual(box.x);
  });

  test("key_closes_after_the_same_time_without_movement", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await clock(page);
    await open(page);
    await page.clock.fastForward(8999);
    await expanded(page, true);
    await page.clock.fastForward(1);
    await expanded(page, false);
    await expect(key(page)).toBeHidden();
    await expect(page.locator(".land-key-flight")).toHaveCount(0);
  });

  test("key_explains_the_three_states_and_what_means_nothing", async ({ page }) => {
    await open(page);
    const region = page.getByRole("region", { name: "Key" });
    await expect(region).toContainText("Finished filled in");
    await expect(region).toContainText("Unfinished nothing in its way");
    await expect(region).toContainText("Waiting needs something unfinished");
    await expect(region).toContainText("The kind of tree, the land, the rivers and the wind have no meaning.");
    for (const slot of [0, 1, 2]) await expect(region.locator(`[data-slot="${slot}"] svg`)).toHaveCount(7);
    const filled = region.locator('[data-slot="0"] svg').first(), outline = region.locator('[data-slot="1"] svg').first(), waiting = region.locator('[data-slot="2"] svg').first();
    await expect(filled.locator("path")).toHaveCount(2);
    await expect(outline.locator("path")).toHaveCount(1);
    expect(await waiting.locator("path").getAttribute("d")).not.toBe(await outline.locator("path").getAttribute("d"));
    await page.setViewportSize({ width: 390, height: 780 });
    const map = (await page.locator(".forest-map").boundingBox())!, box = (await key(page).boundingBox())!;
    expect(box.width).toBeCloseTo(map.width, 0);
    expect(box.height).toBeLessThanOrEqual(map.height);
    await expect(region.locator('[data-slot="0"] svg:visible')).toHaveCount(3);
  });

  test("opening_the_key_moves_nothing_on_the_map", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
      const seen = Object.assign(window, { keyTestLandDrawings: 0 });
      paint.clearRect = function (...box) {
        if (this.canvas.matches(".forest-map canvas[role]")) seen.keyTestLandDrawings += 1;
        clearRect.apply(this, box);
      };
    });
    await open(page);
    await drawn(page);
    const evidence = async () => ({
      box: await canvas(page).boundingBox(), held: await canvas(page).getAttribute("data-held"),
      drawings: await page.evaluate(() => (window as unknown as { keyTestLandDrawings: number }).keyTestLandDrawings),
      button: await button(page).boundingBox(),
    });
    const before = await evidence();
    expect(before.drawings).toBeGreaterThan(0);
    expect(before.held).toBeTruthy();
    // A real press: the open key may not lie over its own button, or over any other.
    const map = (await page.locator(".forest-map").boundingBox())!, box = (await key(page).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height + 0.5);
    await button(page).click();
    await expect(key(page)).toBeHidden();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await evidence()).toEqual(before);
    await press(page);
    await expect(key(page)).toBeVisible();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await evidence()).toEqual(before);
  });

  test("a_key_opened_by_hand_stays_open", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await clock(page);
    await open(page);
    await page.clock.fastForward(9000);
    await expanded(page, false);
    await press(page);
    await expanded(page, true);
    await page.clock.fastForward(30000);
    await expanded(page, true);
    await press(page);
    await expect(key(page)).toBeHidden();
  });

  test("the_count_stops_while_the_page_is_hidden", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await clock(page);
    await page.addInitScript(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
    });
    await open(page);
    expect(await page.evaluate(() => localStorage.getItem("vizzer:forest-key-seen"))).toBeNull();
    await page.clock.fastForward(12000);
    await expanded(page, true);
    const visibility = (hidden: boolean) => page.evaluate((value) => {
      Object.defineProperty(document, "hidden", { configurable: true, value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await visibility(false);
    expect(await page.evaluate(() => localStorage.getItem("vizzer:forest-key-seen"))).toBe("1");
    await page.clock.fastForward(3000);
    await visibility(true);
    await page.clock.fastForward(12000);
    await visibility(false);
    await page.evaluate(() => document.documentElement.setAttribute("data-story-page", ""));
    await page.clock.fastForward(12000);
    await expanded(page, true);
    await page.evaluate(() => document.documentElement.removeAttribute("data-story-page"));
    await page.clock.fastForward(5999);
    await expanded(page, true);
    await page.clock.fastForward(1);
    await expanded(page, false);
  });

  test("the_key_follows_a_change_of_theme", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await open(page);
    const blade = key(page).locator('[data-slot="0"] svg path').first();
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const color = await blade.getAttribute("fill");
    await page.evaluate(() => { document.documentElement.dataset.theme = "cyber"; });
    await expect.poll(() => blade.getAttribute("fill")).not.toBe(color);
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await expect(blade).toHaveAttribute("fill", color!);
  });

  test("the_key_shows_sizes_only_in_a_project_with_sizes", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await withData(page, (data) => { Object.assign(data, { hasSizes: false }); });
    await open(page);
    await expect(key(page)).toContainText("Sizes not recorded.");
    await expect(key(page).locator(".land-key-row:not([data-slot]) svg")).toHaveCount(0);
    await page.unroute("**/map-forest.html");
    await withData(page, (data) => { Object.assign(data, { hasSizes: true }); });
    await page.reload();
    await press(page);
    await expect(key(page)).toContainText("A bigger leaf is a bigger story. A broken outline has no size yet.");
    await expect(key(page)).not.toContainText("Sizes not recorded.");
    await expect(key(page).locator(".land-key-row:not([data-slot]) svg")).toHaveCount(3);
  });
});
