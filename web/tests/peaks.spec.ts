import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";
import { skipKeys } from "./land-key-setup";

// Story: product-spec/stories/peaks-map.md
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 4_000 });
// The machine-load bar appears with an answer from the server and makes the map lower, sometimes after the land was first drawn.
// Without an answer there is no bar, so two pictures of the same land are the same.
const noLoadBar = (page: Page) => page.route("**/api/cluster-load", () => {});
test.beforeEach(async ({ page }, info) => { await noLoadBar(page); if (!info.titlePath.includes("peaks key")) await skipKeys(page); });

declare const VizzerTestDriver: { open(index: number): void; scope: { sel: number }; data(): { nodes: { id: string; t: string; role?: string; g?: string; foundation?: boolean }[] } };

const canvas = (page: Page) => page.locator(".peaks-map canvas[role=application]");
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
    const ours = (context: CanvasRenderingContext2D) => context.canvas.matches(".peaks-map canvas[role=application]");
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

/** The camera of the last drawing, and the place it turns about in the window. */
const view = (page: Page) => canvas(page).evaluate(async (sheet: HTMLCanvasElement) => {
  for (let frame = 0; frame < 3; frame += 1) await new Promise(requestAnimationFrame);
  const [turn, tilt, scale] = sheet.dataset.camera!.split(" ").map(Number), [x, y] = sheet.dataset.held!.split(" ").map(Number);
  const { left, top } = sheet.getBoundingClientRect();
  return { turn: turn!, tilt: tilt!, scale: scale!, held: [left + x!, top + y!] as [number, number] };
});
const apart = (a: readonly [number, number], b: readonly [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const row = (page: Page, name: string) => page.locator(".peaks-list > li > button").filter({ hasText: name });
const inside = (page: Page) => page.locator('.peaks-list [aria-current="true"] .peaks-name').allInnerTexts();
const openStone = (page: Page, which: number) => page.evaluate((nth) => {
  const delivery = VizzerTestDriver.data().nodes.flatMap((node, index) => !node.foundation && (node.role || "delivery") === "delivery" ? [index] : []);
  VizzerTestDriver.open(delivery.at(nth)!);
}, which);
const dragBy = async (page: Page, across: number, down: number) => {
  const box = (await canvas(page).boundingBox())!, x = box.x + box.width / 2, y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + across, y + down, { steps: 5 });
  await page.mouse.up();
};

/** Counts the actual numbers and stone bodies painted in the last frame. */
const watchPeaks = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { clearRect, fill, fillText } = paint;
  const seen = Object.assign(window, { peaksDrawn: { numbers: {} as Record<string, [number, number]>, strengths: [] as number[] } }).peaksDrawn;
  const ours = (context: CanvasRenderingContext2D) => context.canvas.matches(".peaks-map canvas[role=application]");
  paint.clearRect = function (...box) {
    if (ours(this)) { seen.numbers = {}; seen.strengths = []; }
    clearRect.apply(this, box);
  };
  paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
    if (ours(this) && this.globalAlpha < 1 && this.globalAlpha > 0) seen.strengths.push(this.globalAlpha);
    return (fill as (...all: unknown[]) => void).apply(this, rest);
  } as typeof fill;
  paint.fillText = function (text, x, y, ...rest) {
    if (ours(this)) seen.numbers[text] = [x, y - (this.font.includes("10.5px") ? 3.7 : 4.2)];
    fillText.call(this, text, x, y, ...rest);
  };
});
const shown = async (page: Page) => {
  await view(page);
  return page.evaluate(() => (window as unknown as { peaksDrawn: { numbers: Record<string, [number, number]>; strengths: number[] } }).peaksDrawn);
};
const pressDisc = async (page: Page, no: number) => {
  const { numbers } = await shown(page), box = (await canvas(page).boundingBox())!, [x, y] = numbers[no]!;
  await page.mouse.click(box.x + x, box.y + y);
};

test("dragging_turns_and_tilts_the_range", async ({ page }) => {
  await open(page);
  await drawn(page);
  const start = await view(page), picture = await pixels(page);
  await dragBy(page, 2, 1);
  expect(await view(page)).toEqual(start);
  await dragBy(page, 120, 0);
  const turned = await view(page);
  expect(turned.turn).toBeGreaterThan(start.turn);
  expect(turned.tilt).toBe(start.tilt);
  expect(await pixels(page)).not.toBe(picture);
  const side = await pixels(page);
  await dragBy(page, 0, 90);
  const tilted = await view(page);
  expect(tilted.turn).toBe(turned.turn);
  expect(tilted.tilt).toBeGreaterThan(turned.tilt);
  expect(await pixels(page)).not.toBe(side);
  await page.mouse.move(500, 400);
  expect(await view(page)).toEqual(tilted);
});

test("the_wheel_zooms_at_the_pointer", async ({ page }) => {
  await open(page);
  await drawn(page);
  const first = await view(page), before = await pixels(page), box = (await canvas(page).boundingBox())!;
  const pointer: [number, number] = [Math.round(box.x + box.width * 0.35), Math.round(box.y + box.height * 0.4)];
  const stays = (old: Awaited<ReturnType<typeof view>>, next: Awaited<ReturnType<typeof view>>) => {
    const ratio = next.scale / old.scale, expected: [number, number] = [
      pointer[0] + (old.held[0] - pointer[0]) * ratio, pointer[1] + (old.held[1] - pointer[1]) * ratio,
    ];
    expect(apart(expected, next.held)).toBeLessThan(0.01);
  };
  await page.mouse.move(...pointer);
  await page.mouse.wheel(0, -450);
  await expect.poll(async () => (await view(page)).scale).toBeGreaterThan(first.scale * 1.5);
  const near = await view(page);
  stays(first, near);
  expect(await pixels(page)).not.toBe(before);
  // Chrome's trackpad pinch and Safari's gesture both use the same pointer anchor.
  for (const kind of ["wheel", "gesture"]) {
    const old = await view(page);
    const prevented = await canvas(page).evaluate((sheet, [how, clientX, clientY]) => {
      const say = (type: string, scale: number) => !sheet.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX, clientY }));
      if (how === "wheel") return !sheet.dispatchEvent(new WheelEvent("wheel", { deltaY: -25, ctrlKey: true, clientX, clientY, bubbles: true, cancelable: true }));
      return [say("gesturestart", 1), say("gesturechange", 1.2), say("gestureend", 1.2)].every(Boolean);
    }, [kind, ...pointer] as const);
    expect(prevented).toBe(true);
    const next = await view(page);
    expect(next.scale).toBeGreaterThan(old.scale);
    stays(old, next);
  }
  const pinched = await view(page);
  await page.mouse.wheel(0, 200);
  await expect.poll(async () => (await view(page)).scale).toBeLessThan(pinched.scale);
  expect(await page.evaluate(() => [scrollY, document.querySelector("#viewpanel")!.scrollTop])).toEqual([0, 0]);
});

test("keyboard_turns_tilts_and_zooms", async ({ page }) => {
  await open(page);
  await drawn(page);
  const map = page.getByRole("application", { name: "Map of 7 peaks with cairns. Left and right arrows turn it, up and down arrows tilt it, plus and minus zoom." });
  for (let step = 0; step < 100 && !(await map.evaluate((sheet) => sheet === document.activeElement)); step += 1) await page.keyboard.press("Tab");
  await expect(map).toBeFocused();
  expect(await map.evaluate((sheet) => [getComputedStyle(sheet).outlineStyle, getComputedStyle(sheet).outlineWidth])).toEqual(["solid", "2px"]);
  const first = await view(page), pictures = new Set([await pixels(page)]);
  // Before any turn: the whole range is the furthest view, and from another angle it can be a little nearer.
  await page.keyboard.press("+");
  expect((await view(page)).scale).toBeCloseTo(first.scale * 1.2, 5);
  pictures.add(await pixels(page));
  await page.keyboard.press("-");
  expect((await view(page)).scale).toBeCloseTo(first.scale, 5);
  await page.keyboard.press("ArrowRight");
  const turned = await view(page);
  expect(turned.turn).toBeGreaterThan(first.turn);
  pictures.add(await pixels(page));
  await page.keyboard.press("ArrowUp");
  expect((await view(page)).tilt).toBeGreaterThan(turned.tilt);
  pictures.add(await pixels(page));
  expect(pictures.size).toBe(4);
  await page.keyboard.press("Tab");
  const last = await view(page);
  await page.keyboard.press("ArrowRight");
  expect(await view(page)).toEqual(last);
});

test("one_finger_turns_and_two_fingers_zoom", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 820, height: 1100 } }), page = await context.newPage();
  try {
    await noLoadBar(page);
    await open(page);
    await drawn(page);
    const first = await view(page), before = await pixels(page), box = (await canvas(page).boundingBox())!, touch = await context.newCDPSession(page);
    const say = (type: "touchStart" | "touchMove" | "touchEnd", fingers: readonly (readonly [number, number])[]) =>
      touch.send("Input.dispatchTouchEvent", { type, touchPoints: fingers.map(([x, y], id) => ({ x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y, id })) });
    await say("touchStart", [[0, 0]]);
    for (let step = 1; step <= 5; step += 1) await say("touchMove", [[step * 12, step * 8]]);
    await say("touchEnd", []);
    const turned = await view(page);
    expect(turned.turn).toBeGreaterThan(first.turn);
    expect(turned.tilt).toBeGreaterThan(first.tilt);
    expect(await pixels(page)).not.toBe(before);
    await say("touchStart", [[-40, 0]]);
    await say("touchStart", [[-40, 0], [40, 0]]);
    for (const reach of [50, 65, 80]) await say("touchMove", [[-reach, 0], [reach, 0]]);
    const near = await view(page);
    expect(near.scale / turned.scale).toBeCloseTo(2, 1);
    expect(near.turn).toBe(turned.turn);
    expect(near.tilt).toBe(turned.tilt);
    await say("touchEnd", []);
    expect(await page.evaluate(() => [scrollX, scrollY, document.querySelector("#viewpanel")!.scrollTop])).toEqual([0, 0, 0]);
    expect(await inside(page)).toEqual([]);
  } finally { await context.close(); }
});

test("turning_and_tilting_keep_the_selected_stone_in_place_and_size", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await row(page, "Archive").click();
  const peak = await view(page);
  await openStone(page, 5);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  const stone = await view(page);
  expect(apart(stone.held, peak.held)).toBeGreaterThan(1);
  expect(stone.scale).toBe(peak.scale);
  await canvas(page).focus();
  await page.keyboard.press("+");
  const zoomed = await view(page);
  expect(zoomed.scale).toBeGreaterThan(stone.scale);
  const picture = await pixels(page);
  const stays = async () => {
    const now = await view(page);
    expect(apart(now.held, zoomed.held)).toBeLessThan(0.01);
    expect(now.scale).toBe(zoomed.scale);
  };
  await dragBy(page, 80, 50);
  await stays();
  expect(await pixels(page)).not.toBe(picture);
  for (const key of ["ArrowLeft", "ArrowUp"]) { await canvas(page).focus(); await page.keyboard.press(key); await stays(); }
  for (const [name, tilt] of [["From above", Math.PI / 2], ["From the side", 0.16]] as const) { await button(page, name).click(); await stays(); expect((await view(page)).tilt).toBe(tilt); }
  expect(await inside(page)).toEqual(["Archive"]);
});

test("without_a_selection_the_view_turns_about_its_own_centre", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const land = await view(page);
  await dragBy(page, 100, 50);
  expect(apart((await view(page)).held, land.held)).toBeLessThan(0.01);
  await row(page, "Reservations").click();
  const peak = await view(page);
  expect(apart(peak.held, land.held)).toBeGreaterThan(1);
  await dragBy(page, 100, -50);
  const turned = await view(page);
  expect(turned.turn).not.toBe(peak.turn);
  expect(apart(turned.held, peak.held)).toBeLessThan(0.01);
  await openStone(page, 5);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.locator("#close").click();
  expect(apart((await view(page)).held, peak.held)).toBeLessThan(0.01);
});

test("list_and_disc_go_to_the_same_peak", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchPeaks(page);
  await open(page);
  await drawn(page);
  const names = await page.locator(".peaks-list .peaks-name").allInnerTexts();
  expect(Object.keys((await shown(page)).numbers)).toHaveLength(7);
  const range = await view(page);
  for (const no of [1, 4, 7]) {
    await row(page, names[no - 1]!).focus();
    await page.keyboard.press("Enter");
    const chosen = await shown(page), fromList = await pixels(page);
    expect((await view(page)).scale).toBeGreaterThan(range.scale);
    expect(await inside(page)).toEqual([names[no - 1]]);
    expect(Object.keys(chosen.numbers)).toEqual([String(no)]);
    const total = Number((await row(page, names[no - 1]!).locator(".peaks-done").innerText()).split(" of ")[1]);
    expect(chosen.strengths.filter((alpha) => alpha === 0.62 || alpha === 0.4)).toHaveLength(total);
    expect(chosen.strengths.some((alpha) => alpha < 0.2)).toBe(true);
    if (no === 1) await expect(page.locator(".peaks-text")).toHaveText("“Archive”: 8 of 17 stories are finished.");
    await button(page, "Whole range").click();
    await pressDisc(page, no);
    expect(await inside(page)).toEqual([names[no - 1]]);
    await view(page);
    expect(await pixels(page)).toBe(fromList);
    await button(page, "Whole range").click();
  }
  const { numbers } = await shown(page), box = (await canvas(page).boundingBox())!, [x, y] = numbers[4]!;
  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + 60, box.y + y, { steps: 3 });
  await page.mouse.up();
  expect(await inside(page)).toEqual([]);
});

test("escape_closes_the_story_before_it_leaves_the_peak", async ({ page }) => {
  await open(page);
  await drawn(page);
  await row(page, "Archive").click();
  await page.waitForTimeout(800);
  await openStone(page, 5);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await page.keyboard.press("Escape");
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  expect(await inside(page)).toEqual(["Archive"]);
  await page.keyboard.press("Escape");
  await expect.poll(() => inside(page)).toEqual([]);
});

test("whole_range_returns_to_the_start", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const start = await view(page), picture = await pixels(page);
  for (const motion of ["reduce", "no-preference"] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    await row(page, "Archive").click();
    await page.waitForTimeout(700);
    await dragBy(page, 100, 50);
    await canvas(page).focus();
    await page.keyboard.press("+");
    expect(await pixels(page)).not.toBe(picture);
    await button(page, "Whole range").click();
    await expect.poll(() => pixels(page)).toBe(picture);
    expect(await view(page)).toEqual(start);
    expect(await inside(page)).toEqual([]);
  }
});

test("reduced_motion_jumps", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const start = await pixels(page);
  for (const name of ["From above", "From the side", "Whole range", "Archive"]) {
    await (name === "Archive" ? row(page, name) : button(page, name)).click();
    const there = await view(page), picture = await pixels(page);
    await page.waitForTimeout(650);
    expect(await view(page)).toEqual(there);
    expect(await pixels(page)).toBe(picture);
    if (name === "From above") expect(there.tilt).toBe(Math.PI / 2);
    if (name === "From the side") expect(there.tilt).toBeCloseTo(0.16, 6);
    if (name === "Whole range") expect(picture).toBe(start);
    if (name === "Archive") expect(picture).not.toBe(start);
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const moving = await page.evaluate(async () => {
    const sheet = document.querySelector<HTMLCanvasElement>(".peaks-map canvas")!, seen = new Set<string>();
    [...document.querySelectorAll("button")].find((one) => one.textContent === "Whole range")!.click();
    for (let i = 0; i < 5; i += 1) { await new Promise(requestAnimationFrame); seen.add(sheet.dataset.camera!); }
    return seen.size;
  });
  expect(moving).toBeGreaterThan(1);
});

test("angle_zoom_and_peak_survive_theme_window_and_new_land", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await watchPeaks(page);
  await open(page);
  await drawn(page);
  await row(page, "Archive").click();
  await dragBy(page, 100, 30);
  const fitted = await view(page);
  await canvas(page).focus();
  await page.keyboard.press("+");
  const near = await view(page);
  expect(near.scale).toBeGreaterThan(fitted.scale);
  const stays = async () => {
    const now = await view(page);
    expect(now.turn).toBe(near.turn);
    expect(now.tilt).toBe(near.tilt);
    expect(await inside(page)).toEqual(["Archive"]);
    expect(Object.keys((await shown(page)).numbers)).toEqual(["1"]);
    return now;
  };
  await openStone(page, 5);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  expect((await stays()).scale).toBe(near.scale);
  await page.locator("#close").click();
  expect((await stays()).scale).toBe(near.scale);
  const before = await pixels(page);
  const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? "");
  await page.evaluate((name) => { document.documentElement.dataset.theme = name === "slate" ? "orange" : "slate"; }, theme);
  await expect.poll(() => pixels(page)).not.toBe(before);
  expect((await stays()).scale).toBe(near.scale);
  await page.evaluate((name) => { if (name) document.documentElement.dataset.theme = name; else delete document.documentElement.dataset.theme; }, theme);
  await page.setViewportSize({ width: 1100, height: 700 });
  expect((await stays()).scale).toBeLessThanOrEqual(near.scale);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await stays()).scale).toBeCloseTo(near.scale, 5);
  for (const name of ["New land", "New stones"]) {
    const old = await pixels(page);
    await button(page, name).click();
    await drawn(page);
    await expect.poll(() => pixels(page)).not.toBe(old);
    await stays();
  }
});

// Story: product-spec/stories/peaks-mist.md
const mist = (page: Page) => page.locator(".peaks-mist");
/** How much mist is on its sheet, and how much on the line from a place down to the lower edge. */
const mistSeen = (page: Page, from?: { x: number; y: number }) => mist(page).evaluate((sheet: HTMLCanvasElement, from) => {
  const { width, height } = sheet, { data } = sheet.getContext("2d")!.getImageData(0, 0, width, height);
  let all = 0, below = 0;
  for (let i = 3; i < data.length; i += 4) all += data[i]!;
  if (from) for (let y = Math.max(0, Math.round(from.y)); y < height; y += 1) below += data[(y * width + Math.round(from.x)) * 4 + 3]!;
  return { all, below, width, height };
}, from);
const mistPicture = (page: Page) => mist(page).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL());

test("no_mist_before_the_open_peak_or_from_above", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await expect(mist(page)).toHaveAttribute("data-shown", "");
  const whole = await mistSeen(page);
  expect(whole.all / 255 / (whole.width * whole.height)).toBeGreaterThan(0.01);
  const amounts: number[] = [];
  for (const at of [0, 3, 6]) {
    await page.locator(".peaks-list>li>button").nth(at).click();
    // It lifts with the first picture of the moving land and comes back once the land rests.
    await expect(mist(page)).not.toHaveAttribute("data-shown", "");
    await expect(mist(page)).toHaveAttribute("data-shown", "");
    const [x, y] = (await canvas(page).getAttribute("data-held"))!.split(" ").map(Number) as [number, number];
    const { all, below } = await mistSeen(page, { x, y });
    expect(below).toBe(0);
    amounts.push(all);
  }
  // Behind a peak in front there still is some.
  expect(Math.max(...amounts)).toBeGreaterThan(0);
  await button(page, "From above").click();
  await expect(mist(page)).not.toHaveAttribute("data-shown", "");
  await expect(mist(page)).toHaveAttribute("data-shown", "");
  expect((await mistSeen(page)).all).toBe(0);
});

test("the_thickest_mist_leaves_every_stone_and_the_cut_sides_readable", async ({ page }) => {
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { drawImage, beginPath, moveTo, lineTo, quadraticCurveTo, fill, clearRect } = paint;
    const seen = Object.assign(window, { stones: [] as [number, number][][], solid: [] as [number, number][][] });
    let path: [number, number][] = [];
    const ours = (context: CanvasRenderingContext2D) => context.canvas.matches(".peaks-map canvas[role=application]");
    // Every cloud becomes solid mist over the whole map, so that only what the land takes away is left to see.
    paint.drawImage = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
      if (this.canvas.matches(".peaks-mist") && this.globalCompositeOperation === "source-over") {
        this.save();
        this.globalAlpha = 1;
        this.setTransform(1, 0, 0, 1, 0, 0);
        this.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.restore();
      } else (drawImage as (...all: unknown[]) => void).apply(this, rest);
    } as typeof drawImage;
    paint.clearRect = function (...box) { if (ours(this)) { seen.stones = []; seen.solid = []; } clearRect.apply(this, box); };
    paint.beginPath = function () { path = []; beginPath.call(this); };
    paint.moveTo = function (x, y) { path.push([x, y]); moveTo.call(this, x, y); };
    paint.lineTo = function (x, y) { path.push([x, y]); lineTo.call(this, x, y); };
    paint.quadraticCurveTo = function (a, b, x, y) { path.push([x, y]); quadraticCurveTo.call(this, a, b, x, y); };
    // Only the bodies of stones are see-through.
    paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
      if (ours(this) && path.length) (this.globalAlpha < 1 ? seen.stones : seen.solid).push(path);
      (fill as (...all: unknown[]) => void).apply(this, rest);
    } as typeof fill;
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  for (const look of ["Whole range", "From the side"]) {
    await button(page, look).click();
    await page.waitForTimeout(100);
    await expect(mist(page)).toHaveAttribute("data-shown", "");
    const left = await mist(page).evaluate((sheet: HTMLCanvasElement) => {
      const { width, height } = sheet, { data } = sheet.getContext("2d")!.getImageData(0, 0, width, height);
      const at = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : data[(Math.floor(y) * width + Math.floor(x)) * 4 + 3]! / 255);
      let over = 0, points = 0, most = 0;
      for (const stone of (window as unknown as { stones: [number, number][][] }).stones) {
        const x = stone.reduce((sum, [px]) => sum + px, 0) / stone.length, y = stone.reduce((sum, [, py]) => sum + py, 0) / stone.length;
        // The outline is drawn on both sides of its path.
        for (const [px, py] of stone) { const far = Math.hypot(px - x, py - y) || 1; over = Math.max(over, at(px + (px - x) / far * 1.5, py + (py - y) / far * 1.5)); points += 1; }
      }
      for (let i = 3; i < data.length; i += 4) most = Math.max(most, data[i]! / 255);
      // The two cut sides are filled last. Each is the edge of the ground and then the two ends of its foot.
      let front = 0;
      for (const side of (window as unknown as { solid: [number, number][][] }).solid.slice(-2)) {
        const ground = side.slice(0, -2), [end, start] = side.slice(-2) as [[number, number], [number, number]];
        for (let share = 0.1; share < 0.95; share += 0.1) {
          const [x, y] = ground[Math.round(share * (ground.length - 1))]!, foot = start[1] + (end[1] - start[1]) * share;
          front = Math.max(front, at(x, (y + foot) / 2));
        }
      }
      return { over, points, most, front };
    });
    expect(left.points).toBeGreaterThan(300);
    expect(left.most).toBeGreaterThan(0.95);
    expect(left.over).toBeLessThanOrEqual(0.3);
    expect(left.front).toBeLessThan(0.02);
  }
});

test("new_land_keeps_its_own_weather", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  const gathered = async () => { await page.waitForTimeout(100); await expect(mist(page)).toHaveAttribute("data-shown", ""); return mistPicture(page); };
  await gathered();
  await button(page, "New land").click();
  await drawn(page);
  const first = await gathered();
  await button(page, "From the side").click();
  expect(await gathered()).not.toBe(first);
  await button(page, "Whole range").click();
  expect(await gathered()).toBe(first);
});

test("mist_button_choice_is_kept", async ({ page }) => {
  await open(page);
  await drawn(page);
  const errors = errorsOf(page), choice = button(page, "Mist");
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await expect(mist(page)).toHaveAttribute("data-shown", "");
  await choice.click();
  await expect(choice).toHaveAttribute("aria-pressed", "false");
  await expect(mist(page)).toBeHidden();
  await page.reload();
  await drawn(page);
  await expect(choice).toHaveAttribute("aria-pressed", "false");
  await page.waitForTimeout(500);
  await expect(mist(page)).not.toHaveAttribute("data-shown", "");
  await choice.click();
  await expect(mist(page)).toHaveAttribute("data-shown", "");
  expect((await mistSeen(page)).all).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test("mist_drifts_while_the_land_is_not_drawn_again", async ({ page }) => {
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint, painted = Object.assign(window, { painted: { land: 0, mist: 0 } }).painted;
    paint.clearRect = function (...box) {
      if (this.canvas.matches(".peaks-map canvas[role=application]")) painted.land += 1;
      if (this.canvas.matches(".peaks-mist")) painted.mist += 1;
      clearRect.apply(this, box);
    };
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  await drawn(page);
  await expect(mist(page)).toHaveAttribute("data-shown", "");
  const painted = () => page.evaluate(() => ({ ...(window as unknown as { painted: { land: number; mist: number } }).painted })), before = await painted(), picture = await mistPicture(page);
  await page.waitForTimeout(1_000);
  const after = await painted();
  expect(after.land).toBe(before.land);
  expect(after.mist).toBeGreaterThan(before.mist + 2);
  expect(await mistPicture(page)).not.toBe(picture);
  // A hand on the land comes first.
  const box = (await canvas(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 4 });
  await expect(mist(page)).not.toHaveAttribute("data-shown", "");
  await page.mouse.up();
  await expect(mist(page)).toHaveAttribute("data-shown", "");
});

test("mist_stands_still_with_reduced_motion_and_in_another_view", async ({ page }) => {
  const stands = async () => { const picture = await mistPicture(page); await page.waitForTimeout(500); expect(await mistPicture(page)).toBe(picture); };
  const drifts = async () => { const picture = await mistPicture(page); await expect.poll(() => mistPicture(page)).not.toBe(picture); };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await expect(mist(page)).toHaveAttribute("data-shown", "");
  await stands();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await drifts();
  // A story's own page lies over the map.
  await page.evaluate(() => document.documentElement.toggleAttribute("data-story-page", true));
  await page.waitForTimeout(100);
  await stands();
  await page.evaluate(() => document.documentElement.removeAttribute("data-story-page"));
  await drifts();
  // In another view there is no sheet and nothing is painted on it.
  await page.evaluate(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint, late = Object.assign(window, { late: { mist: 0 } }).late;
    paint.clearRect = function (...box) { if (this.canvas.matches(".peaks-mist")) late.mist += 1; clearRect.apply(this, box); };
  });
  await page.evaluate(() => { location.hash = "#constellation"; });
  await expect(page.locator(".peaks")).toHaveCount(0);
  const late = () => page.evaluate(() => (window as unknown as { late: { mist: number } }).late.mist), painted = await late();
  await page.waitForTimeout(400);
  expect(await late()).toBe(painted);
});

test("every_button_fits_beside_or_below_the_text", async ({ page }) => {
  await open(page);
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [text, ...buttons] = await page.evaluate(() => [...document.querySelectorAll(".peaks-text, .peaks-buttons button")].map((part) => {
      const { left, right, top, bottom, height } = part.getBoundingClientRect();
      return { left, right, top, bottom, height, name: part.textContent };
    }));
    expect(buttons.map(({ name }) => name)).toEqual(["From above", "From the side", "Whole range", "New land", "New stones", "Mist", "Show key"]);
    for (const part of buttons) {
      expect(part.left).toBeGreaterThanOrEqual(0);
      expect(part.right).toBeLessThanOrEqual(width);
      expect(part.left >= text!.right - 0.5 || part.top >= text!.bottom - 0.5).toBe(true);
    }
    expect(text!.height).toBeLessThan(60);
  }
});

test("what_the_owner_does_last_wins_before_the_next_drawing", async ({ page }) => {
  await open(page);
  await drawn(page);
  // All in one go, before the browser can draw: a button, then a key or a story.
  const hurry = (then: "key" | "story") => page.evaluate(async (what) => {
    const sheet = document.querySelector<HTMLCanvasElement>(".peaks-map canvas")!;
    sheet.focus();
    [...document.querySelectorAll("button")].find((one) => one.textContent === "From above")!.click();
    if (what === "key") sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    else VizzerTestDriver.open(VizzerTestDriver.data().nodes.findIndex((node) => !node.foundation && (node.role || "delivery") === "delivery"));
    await new Promise((done) => setTimeout(done, 800));
  }, then);
  const start = await view(page);
  await hurry("key");
  const turned = await view(page);
  expect(turned.turn).toBeCloseTo(start.turn + 0.12, 6);
  expect(turned.tilt).toBe(start.tilt);
  await hurry("story");
  expect((await view(page)).tilt).toBe(start.tilt);
  // Without a flight the button has done its work at once, and the key goes on from there.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#close").click();
  await hurry("key");
  const above = await view(page);
  expect(above.tilt).toBe(Math.PI / 2);
  expect(above.turn).toBeCloseTo(0.12, 6);
});

test("a_button_pressed_while_new_land_is_made_stays_in_the_peak", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await row(page, "Archive").click();
  await openStone(page, 5);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  const wasReady = await page.evaluate(async () => {
    const press = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === name)!.click(), sheet = document.querySelector<HTMLCanvasElement>(".peaks-map canvas")!;
    press("New land");
    while (sheet.dataset.ready) await new Promise((done) => setTimeout(done));
    press("From above");
    return sheet.dataset.ready ?? null;
  });
  expect(wasReady).toBeNull();
  await drawn(page);
  const now = await view(page);
  expect(now.tilt).toBe(Math.PI / 2);
  expect(await inside(page)).toEqual(["Archive"]);
  await page.locator("#close").click();
  const { held: [x, y] } = await view(page), box = (await canvas(page).boundingBox())!;
  expect(x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height, "the middle of the peak is on the map").toBe(true);
  await button(page, "Whole range").click();
  await button(page, "From above").click();
  expect(now.scale).toBeGreaterThan((await view(page)).scale * 1.5);
});

test("moving_the_land_while_new_land_is_made_wins_over_the_button_before_it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await drawn(page);
  await row(page, "Archive").click();
  const before = await view(page);
  await page.evaluate(async () => {
    const press = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === name)!.click(), sheet = document.querySelector<HTMLCanvasElement>(".peaks-map canvas")!;
    press("New land");
    while (sheet.dataset.ready) await new Promise((done) => setTimeout(done));
    press("From above");
    sheet.dispatchEvent(new WheelEvent("wheel", { deltaY: -40, clientX: 800, clientY: 400, bubbles: true, cancelable: true }));
  });
  await drawn(page);
  const after = await view(page);
  expect([after.turn, after.tilt]).toEqual([before.turn, before.tilt]);
  expect(await inside(page)).toEqual(["Archive"]);
});

/* ---- Reading stones ---- */

const CHOSEN = "story:archive-09", OPEN = "story:lending-04", DONE = "story:catalogue-01", BY = "story:reservations-05", OTHER = "story:events-12";
const card = (page: Page) => page.locator(".peaks-card");
const over = (page: Page) => page.locator(".peaks-over");
const selectedId = (page: Page) => page.evaluate(() => VizzerTestDriver.data().nodes[VizzerTestDriver.scope.sel]?.id ?? "none");
const select = async (page: Page, id: string) => {
  await page.evaluate((wanted) => VizzerTestDriver.open(VizzerTestDriver.data().nodes.findIndex((node) => node.id === wanted)), id);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  return (await view(page)).held;
};
const stoneOf = async (page: Page, id: string) => {
  const at = await select(page, id);
  await page.locator("#close").click();
  await view(page);
  return at;
};
const ground = async (page: Page): Promise<[number, number]> => {
  const box = (await canvas(page).boundingBox())!;
  return [box.x + 4, box.y + 4];
};

interface ReadingNode { id: string; t: string; role?: string; ek?: string; e?: string; group?: string; c?: string; g?: string; st?: string; size?: { state: string; size?: number }; foundation?: boolean; oq?: { id: string; text: string }[] }
/** Keep a handful of separate cairns, with known dependencies in both directions. */
const readingFixture = async (page: Page, extra: string[] = [], edges: [string, string][] = [[OPEN, CHOSEN], [DONE, CHOSEN], [CHOSEN, BY], [OPEN, OTHER]], change?: (nodes: ReadingNode[]) => void) => {
  await page.route("**/map-forest.html", async (route) => {
    const body = await (await route.fetch()).text();
    await route.fulfill({ contentType: "text/html", body: body.replace(/^const DATA=(\{.*\});$/m, (_all, json: string) => {
      const data = JSON.parse(json) as { nodes: ReadingNode[]; edges: [number, number][]; hasSizes?: boolean };
      const delivery = new Set([CHOSEN, OPEN, DONE, BY, OTHER, ...extra]);
      for (const node of data.nodes) {
        node.role = delivery.has(node.id) ? "delivery" : "reference";
        if (delivery.has(node.id)) node.ek = "epic:fixture-" + node.id;
        if (node.id === CHOSEN) { node.g = "ready"; node.st = "ready"; }
      }
      change?.(data.nodes);
      data.hasSizes = data.nodes.some(({ size }) => size?.state === "known");
      const at = (id: string) => data.nodes.findIndex((node) => node.id === id);
      data.edges = edges.map(([need, by]) => [at(need), at(by)]);
      return `const DATA=${JSON.stringify(data)};`;
    }) });
  });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  // The same address again would only follow the part after #, and keep the old page.
  await page.goto("about:blank");
  await open(page);
  await drawn(page);
  await button(page, "From above").click();
  await view(page);
};

interface Link { from: [number, number]; to: [number, number]; color: string; width: number; dash: number[] }
interface PaintLog {
  lines: Link[]; names: string[]; /** Names on a plate of their own, painted after the last line. */ clear: string[]; dots: { at: [number, number]; color: string }[];
  arrows: { points: [number, number][]; color: string }[];
  rings: { at: [number, number]; color: string }[];
  outlines: string[];
  bodies: { left: number; right: number; rightY: number; top: number; bottom: number; alpha: number }[];
  landDraws: number;
  /** The colored trails, in the order they were drawn. */ ways: { color: string; dash: number[]; points: [number, number][] }[];
}

/** Observe the actual pen, separating one curved link from a many-cornered stone. */
const watchReading = (page: Page) => page.addInitScript(() => {
  const paint = CanvasRenderingContext2D.prototype, { beginPath, clearRect, moveTo, lineTo, quadraticCurveTo, stroke, fill, arc, fillText, fillRect } = paint;
  const seen: PaintLog = { lines: [], names: [], clear: [], dots: [], arrows: [], rings: [], outlines: [], bodies: [], landDraws: 0, ways: [] };
  let plate: { left: number; top: number; right: number; bottom: number } | null = null;
  Object.assign(window, { readingPaint: seen });
  type XY = [number, number];
  const paths = new WeakMap<CanvasRenderingContext2D, { points: XY[]; moves: number; straight: number; curves: number; dot?: XY; ring?: XY }>();
  const layer = (context: CanvasRenderingContext2D) => context.canvas.matches(".peaks-over");
  const base = (context: CanvasRenderingContext2D) => context.canvas.matches(".peaks-map canvas[role=application]");
  paint.beginPath = function () { paths.set(this, { points: [], moves: 0, straight: 0, curves: 0 }); beginPath.call(this); };
  paint.clearRect = function (...args) {
    if (layer(this)) { seen.lines = []; seen.names = []; seen.clear = []; plate = null; seen.dots = []; seen.arrows = []; seen.rings = []; seen.outlines = []; seen.bodies = []; seen.ways = []; }
    if (base(this)) seen.landDraws += 1;
    clearRect.apply(this, args);
  };
  paint.moveTo = function (x, y) { const path = paths.get(this); if (path) { path.moves += 1; path.points.push([x, y]); } moveTo.call(this, x, y); };
  paint.lineTo = function (x, y) { const path = paths.get(this); if (path) { path.straight += 1; path.points.push([x, y]); } lineTo.call(this, x, y); };
  paint.quadraticCurveTo = function (a, b, x, y) { const path = paths.get(this); if (path) { path.curves += 1; path.points.push([a, b], [x, y]); } quadraticCurveTo.call(this, a, b, x, y); };
  paint.arc = function (x, y, radius, start, end, reverse) {
    const path = paths.get(this); if (path) path[radius === 3.2 ? "dot" : "ring"] = [x, y];
    arc.call(this, x, y, radius, start, end, reverse);
  };
  paint.stroke = function (this: CanvasRenderingContext2D, ...args: []) {
    const path = paths.get(this);
    if (layer(this) && path) {
      const width = Math.round(this.lineWidth * 100) / 100, isWay = !path.curves && !path.ring && (width === 2.4 || width === 3.4);
      if (isWay && width === 2.4) seen.ways.push({ color: String(this.strokeStyle), dash: this.getLineDash(), points: path.points });
      if (path.ring) seen.rings.push({ at: path.ring, color: String(this.strokeStyle) });
      if (path.moves === 1 && !path.straight && path.curves === 1) seen.clear = [], plate = null, seen.lines.push({ from: path.points[0]!, to: path.points.at(-1)!, color: String(this.strokeStyle), width: Math.round(this.lineWidth * 100) / 100, dash: this.getLineDash() });
      else if (!isWay && (path.curves > 2 || path.straight > 3)) seen.outlines.push(String(this.strokeStyle));
    }
    stroke.apply(this, args);
  };
  paint.fill = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
    const path = paths.get(this);
    if (layer(this) && path) {
      if (path.dot) seen.dots.push({ at: path.dot, color: String(this.fillStyle) });
      if (path.moves === 1 && path.straight === 2 && !path.curves) seen.arrows.push({ points: path.points, color: String(this.fillStyle) });
      if (this.globalAlpha < 1 && path.points.length) {
        const xs = path.points.map(([x]) => x), ys = path.points.map(([, y]) => y);
        seen.bodies.push({ left: Math.min(...xs), right: Math.max(...xs), rightY: path.points[xs.indexOf(Math.max(...xs))]![1], top: Math.min(...ys), bottom: Math.max(...ys), alpha: this.globalAlpha });
      } else if (path.curves > 2) seen.outlines.push(String(this.fillStyle));
    }
    return (fill as (...all: unknown[]) => void).apply(this, args);
  } as typeof fill;
  paint.fillRect = function (x, y, width, height) {
    if (layer(this)) plate = this.globalAlpha === 1 && /^#\w{6}$/.test(String(this.fillStyle)) ? { left: x, top: y, right: x + width, bottom: y + height } : null;
    fillRect.call(this, x, y, width, height);
  };
  paint.fillText = function (name, x, y, ...more) {
    if (layer(this)) {
      seen.names.push(name);
      const { width, actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = this.measureText(name);
      if (plate && plate.left <= x && plate.right >= x + width && plate.top <= y - up && plate.bottom >= y + down) seen.clear.push(name);
    }
    fillText.call(this, name, x, y, ...more);
  };
});
const reading = async (page: Page) => {
  await view(page);
  return page.evaluate(() => (window as unknown as { readingPaint: PaintLog }).readingPaint);
};
const themeColors = (page: Page) => page.evaluate(() => {
  const paint = document.createElement("canvas").getContext("2d")!, theme = getComputedStyle(document.documentElement);
  paint.fillStyle = theme.getPropertyValue("--ink").trim();
  const ink = paint.fillStyle;
  paint.fillStyle = ["--red", "--owner-override", "--accent"].map((name) => theme.getPropertyValue(name).trim()).find(Boolean)!;
  return { ink: String(ink), attention: String(paint.fillStyle) };
});
const local = async (page: Page, [x, y]: [number, number]): Promise<[number, number]> => {
  const box = (await canvas(page).boundingBox())!;
  return [x - box.x, y - box.y];
};

// Story: product-spec/stories/peaks-stones.md
test("pointing_at_a_stone_says_the_size_of_its_story", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page, [], undefined, (nodes) => {
    for (const [id, size] of [[CHOSEN, 5], [BY, 2], [OTHER, 5]] as const) nodes.find((node) => node.id === id)!.size = { state: "known", size };
    Object.assign(nodes.find((node) => node.id === OTHER)!, { g: "shipped", st: "shipped" });
  });
  const says = async (id: string) => { await page.mouse.move(...await stoneOf(page, id)); await expect(card(page)).toBeVisible(); return card(page).locator("p").first().innerText(); };
  expect(await says(CHOSEN)).toContain(" Size 5 of 5: it may need splitting.");
  expect(await says(BY)).toContain(" Size 2 of 5.");
  expect(await says(OTHER), "a finished one needs no splitting").toContain(" Size 5 of 5.");
  expect(await says(OPEN)).toContain(" Size not recorded.");
  expect(await says(DONE), "a finished one without a size lacks nothing").not.toContain("Size");
});

test("without_any_sizes_every_stone_is_bare_and_the_key_says_so", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page);
  for (const id of [CHOSEN, OPEN, DONE]) {
    await page.mouse.move(...await stoneOf(page, id));
    await expect(card(page)).toBeVisible();
    await expect(card(page)).not.toContainText("Size");
  }
  const box = page.locator(".land-key");
  await page.locator(".land-key-button").click();
  await expect(box).toContainText("Sizes not recorded.");
  await expect(box).toContainText("The size and shape of a stone,");
  await expect(box).not.toContainText("A bigger stone");
});

test("the_key_shows_sizes_once_a_project_has_one", async ({ page }) => {
  await readingFixture(page, [], undefined, (nodes) => { nodes.find((node) => node.id === CHOSEN)!.size = { state: "known", size: 2 }; });
  const box = page.locator(".land-key"), row = box.locator(".land-key-row").filter({ hasText: "A bigger stone is a bigger story. One without a size yet is as big as a 3 of 5." });
  await page.locator(".land-key-button").click();
  await expect(row).toBeVisible();
  const wide = await row.locator("svg").evaluateAll((pictures) => pictures.map((picture) => Math.max(...[...picture.querySelectorAll("path")].map((path) => path.getBBox().width))));
  expect(wide).toHaveLength(3);
  expect(wide[1]! / wide[0]!, "at one scale: each two steps are 1.7 times as wide").toBeCloseTo(1.68, 0);
  expect(wide[2]! / wide[1]!).toBeGreaterThan(1.5);
  await expect(box).toContainText("The shape of a stone,");
  await expect(box).not.toContainText("Sizes not recorded.");
});

test("pointing_at_a_stone_names_what_it_needs", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page, [], [[OPEN, CHOSEN], [DONE, CHOSEN], [OPEN, DONE]]);
  await page.mouse.move(...await stoneOf(page, CHOSEN));
  await expect(card(page).locator("strong")).toHaveText("Archive story 09");
  await expect(card(page)).toContainText("Waiting. Archive, Archive basics. Status: ready.");
  await expect(card(page).locator(".peaks-needs")).toHaveText("Needs first: Lending story 04 (Lending)");
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  await page.mouse.move(...await stoneOf(page, OPEN));
  await expect(card(page)).toContainText("Unfinished, with nothing in its way");
  await page.mouse.move(...await stoneOf(page, DONE));
  await expect(card(page)).toContainText("Finished");
  await expect(card(page).locator(".peaks-needs")).toHaveText("It needs, still unfinished: Lending story 04 (Lending)");

  // A short map counts the needs that cannot be read, just like the forest card.
  await page.unroute("**/map-forest.html");
  await page.setViewportSize({ width: 900, height: 460 });
  const many = await page.evaluate((own) => VizzerTestDriver.data().nodes.filter((node) => node.id.startsWith("story:") && node.id !== own && node.g !== "shipped").map((node) => node.id), CHOSEN);
  await readingFixture(page, [], many.map((id) => [id, CHOSEN]));
  await row(page, "Archive").click();
  await page.mouse.move(...await stoneOf(page, CHOSEN));
  const needs = card(page).locator(".peaks-needs");
  await expect(needs).toHaveText(/; and \d+ more$/);
  const shown = await needs.locator("span").count();
  await expect(needs).toContainText(`and ${many.length - shown} more`);
  expect(await card(page).evaluate((box) => box.scrollHeight - box.clientHeight)).toBeLessThanOrEqual(0);
});

test("pointing_draws_lines_and_moving_away_restores_the_range", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await watchReading(page);
  await readingFixture(page);
  const own = await stoneOf(page, CHOSEN), needs = [await stoneOf(page, OPEN), await stoneOf(page, DONE)];
  await page.mouse.move(...await ground(page));
  const base = await pixels(page), blank = await over(page).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL()), before = await reading(page);
  await page.mouse.move(...own);
  await expect(card(page)).toBeVisible();
  const pointed = await reading(page), from = await local(page, own), ends = await Promise.all(needs.map((at) => local(page, at)));
  expect(pointed.lines).toHaveLength(2);
  for (const line of pointed.lines) expect(apart(line.from, from)).toBeLessThan(1);
  expect(pointed.lines.map((line) => line.dash)).toEqual([[7, 5], []]);
  for (const end of ends) expect(pointed.lines.some((line) => apart(line.to, end) < 1)).toBe(true);
  expect(pointed.bodies.map((body) => body.alpha).sort()).toEqual([0.4, 0.4, 0.62]);
  expect(Number(await canvas(page).evaluate((sheet) => getComputedStyle(sheet).opacity))).toBeLessThan(0.5);
  expect(await pixels(page)).toBe(base);
  expect(pointed.landDraws).toBe(before.landDraws);
  for (const end of ["ground", "outside"]) {
    await page.mouse.move(...(end === "ground" ? await ground(page) : [1, 1] as [number, number]));
    await expect(card(page)).toHaveCount(0);
    expect(await canvas(page).evaluate((sheet) => getComputedStyle(sheet).opacity)).toBe("1");
    expect(await over(page).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL())).toBe(blank);
    expect((await reading(page)).landDraws).toBe(before.landDraws);
    if (end === "ground") { await page.mouse.move(...own); await expect(card(page)).toBeVisible(); }
  }
  // Turning and zooming clear pointing even without leaving the map.
  for (const key of ["ArrowRight", "+"]) {
    await page.mouse.move(...await stoneOf(page, CHOSEN));
    await expect(card(page)).toBeVisible();
    await canvas(page).focus();
    await page.keyboard.press(key);
    await expect(card(page)).toHaveCount(0);
  }
});

test("in_a_peak_only_its_own_stones_answer", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page);
  await page.mouse.move(...await stoneOf(page, OPEN));
  await expect(card(page).locator("strong")).toHaveText("Lending story 04");
  await row(page, "Archive").click();
  await button(page, "From above").click();
  // Turn the two peaks to lie along the wide map, then zoom out without leaving the peak.
  const own = await stoneOf(page, CHOSEN), other = await stoneOf(page, OPEN);
  await dragBy(page, Math.atan2(other[1] - own[1], other[0] - own[0]) / 0.0065, 0);
  await canvas(page).focus();
  for (let i = 0; i < 10; i += 1) await page.keyboard.press("-");
  const at = await stoneOf(page, OPEN), box = (await canvas(page).boundingBox())!;
  expect(at[0]).toBeGreaterThan(box.x + 20);
  expect(at[0]).toBeLessThan(box.x + box.width - 20);
  expect(at[1]).toBeGreaterThan(box.y + 20);
  expect(at[1]).toBeLessThan(box.y + box.height - 20);
  await page.mouse.move(...at);
  await expect(card(page)).toHaveCount(0);
  await page.mouse.click(...at);
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  await page.mouse.move(...await stoneOf(page, CHOSEN));
  await expect(card(page).locator("strong")).toHaveText("Archive story 09");
  expect(await inside(page)).toEqual(["Archive"]);
});

test("clicking_a_stone_opens_the_story_panel_and_does_not_move_the_view", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page);
  await row(page, "Archive").click();
  const at = await stoneOf(page, CHOSEN), before = await view(page), land = await pixels(page);
  await page.mouse.move(...at);
  await expect(card(page)).toBeVisible();
  await page.mouse.click(...at);
  await expect(page.locator("#dossier h2").first()).toHaveText("Archive story 09");
  await expect(card(page)).toHaveCount(0);
  const { held, ...camera } = await view(page);
  expect(apart(held, at)).toBeLessThan(0.01);
  expect(camera).toEqual({ turn: before.turn, tilt: before.tilt, scale: before.scale });
  await page.locator("#close").click();
  await expect(canvas(page)).toBeFocused();
  expect(await view(page)).toEqual(before);
  expect(await pixels(page)).toBe(land);
});

test("a_tap_on_a_stone_opens_its_story", async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 900 } }), page = await context.newPage();
  try {
    await noLoadBar(page);
    await watchReading(page);
    await readingFixture(page);
    await row(page, "Archive").click();
    await button(page, "From above").click();
    const at = await select(page, CHOSEN), [x, y] = await local(page, at), body = (await reading(page)).bodies.find((one) => x >= one.left && x <= one.right && y >= one.top && y <= one.bottom)!;
    expect(body).toBeDefined();
    const beside: [number, number] = [at[0] + body.right - x + 12, at[1] + body.rightY - y];
    await page.locator("#close").click();
    await view(page);
    // A mouse would be too far away; the finger has twenty pixels of reach.
    await page.mouse.move(...beside);
    await expect(card(page)).toHaveCount(0);
    await page.touchscreen.tap(...beside);
    await expect(page.locator("#dossier h2").first()).toHaveText("Archive story 09");
  } finally { await context.close(); }
});

test("clicking_the_stone_again_or_bare_ground_lets_go", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page);
  await row(page, "Archive").click();
  const at = await stoneOf(page, CHOSEN), start = await view(page);
  for (const target of [at, await ground(page)]) {
    await page.mouse.click(...at);
    await expect(page.locator("#dossier")).toHaveClass(/open/);
    await page.mouse.click(...target);
    await expect(page.locator("#dossier")).not.toHaveClass(/open/);
    expect(await selectedId(page)).toBe("none");
    expect(await view(page)).toEqual(start);
  }
  await page.mouse.click(...at);
  await dragBy(page, 60, 0);
  expect(await selectedId(page)).toBe(CHOSEN);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  expect((await view(page)).turn).not.toBe(start.turn);
});

test("links_of_the_selected_story_stay_while_turning_and_zooming", async ({ page }) => {
  await page.setViewportSize({ width: 3000, height: 820 });
  await watchReading(page);
  await readingFixture(page);
  const ends: [number, number][] = [];
  for (const id of [OPEN, DONE, BY]) ends.push(await stoneOf(page, id));
  const own = await select(page, CHOSEN), { attention, ink } = await themeColors(page);
  const first = await reading(page), from = await local(page, own);
  expect(first.lines).toHaveLength(3);
  expect(first.outlines).toContain(attention);
  expect(first.rings).toHaveLength(1);
  expect(first.rings[0]!.color).toBe(attention);
  expect(apart(first.rings[0]!.at, from)).toBeLessThan(1);
  const places = await Promise.all(ends.map((at) => local(page, at)));
  expect(first.lines.map(({ width, color, dash }) => ({ width, color, dash }))).toEqual([
    { width: 1.8, color: attention, dash: [7, 5] }, { width: 1.8, color: attention, dash: [] }, { width: 1, color: ink, dash: [7, 5] },
  ]);
  first.lines.forEach((line, i) => { expect(apart(line.from, from)).toBeLessThan(1); expect(apart(line.to, places[i]!)).toBeLessThan(1); });
  expect(first.dots).toEqual(first.lines.slice(0, 2).map(({ to }) => ({ at: to, color: attention })));
  await canvas(page).focus();
  await page.keyboard.press("ArrowRight");
  const turned = await reading(page);
  expect(turned.lines).not.toEqual(first.lines);
  await page.keyboard.press("+");
  const zoomed = await reading(page);
  expect(zoomed.lines).not.toEqual(turned.lines);
  for (const frame of [turned, zoomed]) {
    expect(frame.lines.map(({ width, color, dash }) => ({ width, color, dash }))).toEqual(first.lines.map(({ width, color, dash }) => ({ width, color, dash })));
    expect(frame.outlines).toContain(attention);
    for (const line of frame.lines) expect(apart(line.from, from)).toBeLessThan(1);
  }
});

test("a_link_that_leaves_the_view_names_its_other_end", async ({ page }) => {
  await page.setViewportSize({ width: 1800, height: 900 });
  await watchReading(page);
  const lending = [OPEN, "story:lending-05", "story:lending-06"];
  await readingFixture(page, lending.slice(1), [...lending, DONE].map((id) => [id, CHOSEN]));
  await row(page, "Archive").click();
  await select(page, CHOSEN);
  await canvas(page).focus();
  for (let i = 0; i < 5; i += 1) await page.keyboard.press("+");
  const { names, clear, arrows, lines, dots } = await reading(page);
  expect(clear, "no line runs through a name").toEqual(names);
  expect(names.sort()).toEqual(["3 in Lending", "Catalogue story 01"]);
  expect(arrows).toHaveLength(2);
  expect(dots).toEqual([]);
  const box = (await canvas(page).boundingBox())!;
  for (const { to: [x, y] } of lines) expect(Math.min(x, y, box.width - x, box.height - y)).toBeCloseTo(12, 0);
  for (const { points } of arrows) expect(points).toHaveLength(3);
});

test("another_peak_keeps_the_selected_story_and_its_links", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await watchReading(page);
  await readingFixture(page);
  await select(page, CHOSEN);
  await row(page, "Events").click();
  const before = await reading(page), held = (await view(page)).held;
  expect(await selectedId(page)).toBe(CHOSEN);
  expect(await inside(page)).toEqual(["Events"]);
  expect(before.names).toContain("Archive story 09");
  expect(before.lines.filter(({ width }) => width === 1.8)).toHaveLength(2);
  expect(before.lines.filter(({ width }) => width === 1)).toHaveLength(1);
  await canvas(page).focus();
  await page.keyboard.press("ArrowRight");
  expect(apart((await view(page)).held, held)).toBeLessThan(0.01);
  expect((await reading(page)).lines).not.toEqual(before.lines);
});

test("pointing_elsewhere_keeps_the_links", async ({ page }) => {
  await page.setViewportSize({ width: 3000, height: 820 });
  await watchReading(page);
  await readingFixture(page);
  const other = await stoneOf(page, OTHER);
  await select(page, CHOSEN);
  const before = await reading(page);
  expect(before.lines).toHaveLength(3);
  await page.mouse.move(...other);
  await expect(card(page).locator("strong")).toHaveText("Events story 12");
  const during = await reading(page);
  expect(during.lines).toHaveLength(4);
  for (const line of before.lines) expect(during.lines).toContainEqual(line);
  expect(during.landDraws).toBe(before.landDraws);
  await page.mouse.move(...await ground(page));
  expect((await reading(page)).lines).toEqual(before.lines);
});

test("selection_is_shared_with_the_other_drawings", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await watchReading(page);
  await readingFixture(page);
  const go = (hash: string) => page.evaluate((view) => { location.hash = view; }, hash);
  await go("constellation");
  await expect(page.locator("#cv")).toBeVisible();
  await page.evaluate((id) => VizzerTestDriver.open(VizzerTestDriver.data().nodes.findIndex((node) => node.id === id)), CHOSEN);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await go("peaks");
  await drawn(page);
  expect(await selectedId(page)).toBe(CHOSEN);
  const first = await reading(page);
  expect(first.lines.length).toBeGreaterThan(0);
  await select(page, OTHER);
  const changed = await reading(page);
  expect(changed.lines).not.toEqual(first.lines);
  expect(changed.landDraws).toBe(first.landDraws);
  await page.locator("#close").click();
  await button(page, "From above").click();
  const other = await stoneOf(page, OTHER);
  await page.mouse.click(...other);
  await expect.poll(() => selectedId(page)).toBe(OTHER);
  await go("forest");
  await expect(page.locator(".forest-map canvas[role=application]")).toHaveAttribute("data-ready", "true");
  expect(await selectedId(page)).toBe(OTHER);
  await expect(page.locator("#dossier h2").first()).toHaveText("Events story 12");
});

test("links_to_what_has_no_stone_are_named_below_the_map", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page, [], [["story:archive-16", CHOSEN], [CHOSEN, "story:archive-15"], [OPEN, CHOSEN]]);
  await select(page, CHOSEN);
  await expect(page.locator(".peaks-text")).toContainText("Linked to it without a stone: it needs “Archive story 16”; it is needed by “Archive story 15”.");
  await page.locator("#close").click();
  await expect(page.locator(".peaks-text")).not.toContainText("Linked to it");
});

/* ---- The list ---- */

const entries = (page: Page) => page.locator(".peaks-stories li button");
const entry = (page: Page, name: string) => page.locator(".peaks-stories").getByRole("button", { name, exact: true });
const storyBox = (page: Page) => page.locator(".peaks-story-box");

test("a_capability_opens_to_epics_and_stories_unfinished_first", async ({ page }) => {
  const extra = ["00", "01", "02", "03", "04", "05", "06", "07"].map((no) => "story:archive-" + no);
  await watchPeaks(page);
  await readingFixture(page, extra, [[extra[6]!, extra[7]!]], (nodes) => {
    const setup = [
      ["Z epic", "Story 10", "ready"], ["Z epic", "Story 2", "ready"], ["Z epic", "Story 1", "shipped"],
      ["B epic", "Open", "ready"], ["A epic", "Done", "shipped"], ["C epic", "Done too", "shipped"],
      ["", "Loose 2", "ready"], ["", "Loose 10", "ready"], ["", "Loose 1", "shipped"],
    ];
    [...extra, CHOSEN].forEach((id, index) => {
      const [epic, t, g] = setup[index]!;
      Object.assign(nodes.find((node) => node.id === id)!, { ek: epic ? "epic:" + epic : undefined, e: epic, group: undefined, t, g, st: g });
    });
    Object.assign(nodes.find((node) => node.id === OPEN)!, { ek: undefined, group: undefined, e: undefined });
  });
  await expect(entries(page)).toHaveCount(0);
  await row(page, "Archive").click();
  await expect(page.locator(".peaks-stories h3")).toHaveText(["B epic, 0 of 1", "Z epic, 1 of 3", "A epic, 1 of 1", "C epic, 1 of 1", "Without an epic"]);
  await expect(entries(page)).toHaveText(["Open", "Story 2", "Story 10", "Story 1", "Done", "Done too", "Loose 2", "Loose 10", "Loose 1"]);
  const group = storyBox(page).getByRole("group", { name: "Z epic, 1 of 3", exact: true });
  await expect(group.getByRole("button")).toHaveCount(3);
  await button(page, "Stories").click();
  await expect(entries(page)).toHaveCount(0);
  await row(page, "Lending").click();
  await expect(button(page, "Stories")).toHaveAttribute("aria-expanded", "false");
  await button(page, "Stories").click();
  await expect(entries(page)).toHaveText(["Lending story 04"]);
  await expect(page.locator(".peaks-stories h3")).toHaveCount(0);
  await row(page, "Archive").click();
  await expect(entries(page)).toHaveCount(9);
  await expect(page.locator(".peaks-stories")).toHaveCount(1);
  const no = Number(await row(page, "Archive").locator(".peaks-no").innerText());
  await button(page, "Whole range").click();
  await pressDisc(page, no);
  await expect(entries(page)).toHaveCount(9);
});

test("list_entries_and_stones_mark_each_other", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await watchReading(page);
  const extra = Array.from({ length: 17 }, (_, i) => "story:archive-" + String(i).padStart(2, "0")).filter((id) => id !== CHOSEN);
  await readingFixture(page, extra, [[OPEN, CHOSEN], [DONE, CHOSEN]], (nodes) => {
    for (const node of nodes.filter((node) => node.id.startsWith("story:archive-"))) {
      Object.assign(node, { ek: undefined, group: undefined, e: undefined, g: "ready", st: "ready" });
      if (node.id === CHOSEN) node.t = "Z story";
    }
  });
  await row(page, "Archive").click();
  await button(page, "From above").click();
  const at = await stoneOf(page, CHOSEN), target = entry(page, "Z story, waiting");
  await page.mouse.move(...await ground(page));
  const original = await pixels(page), before = await reading(page), camera = await view(page);
  await target.hover();
  await expect(canvas(page)).toHaveAttribute("data-faded", "true");
  await expect(card(page)).toHaveCount(0);
  const marked = await reading(page);
  expect(marked.lines).toHaveLength(2);
  const from = await local(page, at);
  for (const line of marked.lines) expect(apart(line.from, from)).toBeLessThan(1);
  expect(marked.bodies).toHaveLength(3);
  await page.mouse.move(...await ground(page));
  await expect(canvas(page)).not.toHaveAttribute("data-faded", "true");
  // Back from the next peak's row, the way the keyboard gets there. A click alone does not mark.
  await row(page, "Catalogue").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(target).toBeFocused();
  await expect(canvas(page)).toHaveAttribute("data-faded", "true");
  await expect(card(page)).toHaveCount(0);
  expect((await reading(page)).lines).toEqual(marked.lines);
  // The mouse comes first while it is on an entry. Without it the entry with the keyboard counts again.
  await entry(page, "Archive story 16, open").hover();
  expect((await reading(page)).lines).toHaveLength(0);
  await page.mouse.move(...await ground(page));
  expect((await reading(page)).lines).toEqual(marked.lines);
  await canvas(page).focus();
  await expect(canvas(page)).not.toHaveAttribute("data-faded", "true");
  await storyBox(page).evaluate((box) => { box.scrollTop = 0; });
  expect(await storyBox(page).evaluate((box) => box.scrollHeight - box.clientHeight)).toBeGreaterThan(0);
  await expect(target).not.toBeInViewport();
  const scroll = () => page.evaluate(() => [window.scrollX, window.scrollY, document.querySelector(".peaks-list")!.scrollTop]);
  const outer = await scroll();
  await page.mouse.move(...at);
  await expect(card(page).locator("strong")).toHaveText("Z story");
  await expect(target).toHaveAttribute("data-marked", "true");
  await expect(target).toHaveCSS("text-decoration-line", "underline");
  await expect(target).toBeInViewport();
  expect(await storyBox(page).evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  expect(await scroll()).toEqual(outer);
  expect((await reading(page)).lines).toEqual(marked.lines);
  expect((await reading(page)).landDraws).toBe(before.landDraws);
  expect(await pixels(page)).toBe(original);
  expect(await view(page)).toEqual(camera);
  await page.mouse.move(...await ground(page));
  await expect(target).not.toHaveAttribute("data-marked", "true");
  await expect(canvas(page)).not.toHaveAttribute("data-faded", "true");
  // Once its story is open, the stone has its ring and the land comes back, though the mouse is still on the entry.
  await target.click();
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await expect(canvas(page)).not.toHaveAttribute("data-faded", "true");
  await page.mouse.move(...await ground(page));
  await page.locator("#close").click();
  await expect(target).toBeFocused();
  await expect(canvas(page)).not.toHaveAttribute("data-faded", "true");
});

test("every_story_opens_from_the_keyboard", async ({ page }) => {
  await readingFixture(page);
  const expected = [
    ["Archive", "Archive story 09, waiting", CHOSEN], ["Catalogue", "Catalogue story 01, finished", DONE],
    ["Events", "Events story 12, waiting", OTHER], ["Lending", "Lending story 04, open", OPEN], ["Reservations", "Reservations story 05, waiting", BY],
  ];
  for (const [peak, name, id] of expected) {
    await row(page, peak!).focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(button(page, "Stories")).toBeFocused();
    await page.keyboard.press("Tab");
    const current = entry(page, name!);
    await expect(current).toBeFocused();
    const dot = await current.evaluate((element) => {
      const style = getComputedStyle(element, "::before");
      return { filled: style.backgroundColor === style.color, border: style.borderTopStyle };
    });
    expect(dot).toEqual({ filled: name!.endsWith(", finished"), border: name!.endsWith(", waiting") ? "dotted" : "solid" });
    await page.keyboard.press("Enter");
    await expect(page.locator("#dossier")).toHaveClass(/open/);
    expect(await selectedId(page)).toBe(id);
    await page.keyboard.press("Escape");
    await expect(page.locator("#dossier")).not.toHaveClass(/open/);
    await expect(entry(page, name!)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await button(page, "Stories").click();
  await page.locator("#close").click();
  await expect(row(page, "Reservations")).toBeFocused();
});

test("escape_in_the_stories_goes_to_the_row_of_the_peak", async ({ page }) => {
  await readingFixture(page);
  await row(page, "Archive").click();
  await entry(page, "Archive story 09, waiting").focus();
  await page.keyboard.press("Escape");
  await expect(page.locator(".peaks-stories")).toHaveCount(0);
  await expect(row(page, "Archive")).toBeFocused();
  expect(await inside(page)).toEqual([]);
});

test("the_chosen_peak_has_a_bracket_to_each_peak_it_needs", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await readingFixture(page, ["story:reading-room-00", "story:childrens-corner-00"], [[DONE, CHOSEN], [BY, CHOSEN], ["doc:rules", CHOSEN]], (nodes) => {
    Object.assign(nodes.find((node) => node.id === BY)!, { g: "ready", st: "ready" });
    Object.assign(nodes.find((node) => node.id === "doc:rules")!, { c: "cap:ground" });
  });
  const bracket = page.locator(".peaks-bracket"), list = page.locator(".peaks-list");
  await expect(bracket).toHaveCount(0);
  await row(page, "Archive").click();
  await expect(bracket).toHaveAccessibleName("“Archive” needs “Catalogue” (finished), “Reservations” (not finished)");
  await expect(page.locator(".peaks-text")).toContainText("It also needs work that has no peak here: “cap:ground”.");
  await expect(bracket.locator("[data-ring]")).toHaveCount(1);
  const arm = async (name: string) => bracket.locator(`[data-arm~="${await row(page, name).locator(".peaks-no").innerText()}"]`);
  const catalogue = await arm("Catalogue"), reservations = await arm("Reservations");
  await expect(catalogue).toHaveCSS("stroke-dasharray", "none");
  await expect(reservations).toHaveCSS("stroke-dasharray", "4px, 3px");
  const aligned = async (name: string) => {
    const [a, r] = [(await (await arm(name)).boundingBox())!, (await row(page, name).boundingBox())!];
    return Math.abs(a.y - (r.y + r.height / 2)) < 2;
  };
  await expect.poll(() => aligned("Reservations")).toBe(true);
  await button(page, "Stories").click();
  await expect.poll(() => aligned("Reservations")).toBe(true);
  await page.setViewportSize({ width: 1100, height: 330 });
  await expect(reservations).toHaveAttribute("data-edge", "below");
  const edge = await reservations.evaluate((path) => path.getBoundingClientRect().y);
  const bottom = await list.evaluate((box) => box.getBoundingClientRect().bottom);
  expect(bottom - edge).toBeGreaterThanOrEqual(0);
  expect(bottom - edge).toBeLessThan(20);
  await list.evaluate((box) => { box.scrollTop = box.scrollHeight; });
  await expect(reservations).not.toHaveAttribute("data-edge", "below");
  await expect.poll(() => aligned("Reservations")).toBe(true);
  await page.setViewportSize({ width: 700, height: 900 });
  await expect.poll(async () => {
    const [a, b] = [(await list.boundingBox())!, (await bracket.boundingBox())!];
    return Math.abs(b.x - (a.x + a.width)) < 2;
  }).toBe(true);
  await button(page, "Whole range").click();
  await expect(bracket).toHaveCount(0);
});

test("the_way_is_solid_when_finished_and_dashed_when_not", async ({ page }) => {
  await watchReading(page);
  await watchPeaks(page);
  await page.setViewportSize({ width: 1300, height: 900 });
  await readingFixture(page, ["story:reading-room-00", "story:childrens-corner-00"], [[DONE, CHOSEN], [BY, CHOSEN]], (nodes) => {
    Object.assign(nodes.find((node) => node.id === BY)!, { g: "ready", st: "ready" });
  });
  const { attention } = await themeColors(page), text = page.locator(".peaks-text"), archive = row(page, "Archive");
  const ways = async () => (await reading(page)).ways.map(({ color, dash }) => ({ color, dash }));
  // Solid to “Catalogue”, which is finished, and then dashed to “Reservations”, which is not.
  const both = [{ color: attention, dash: [] }, { color: attention, dash: [7, 4] }];
  const number = async (name: string) => (await shown(page)).numbers[await row(page, name).locator(".peaks-no").innerText()]!;
  const to = async (name: string) => { const box = (await canvas(page).boundingBox())!, [x, y] = await number(name); await page.mouse.move(box.x + x, box.y + y); };
  await expect.poll(ways).toEqual([]);

  // In the list, with the pointer.
  await archive.hover();
  await expect.poll(ways).toEqual(both);
  await expect(archive).toHaveAttribute("data-marked", "true");
  for (const { points } of (await reading(page)).ways) expect(points.length).toBeGreaterThan(5);
  // A peak that needs nothing has no way.
  await row(page, "Catalogue").hover();
  await expect.poll(ways).toEqual([]);
  // On the land, at its number.
  await to("Archive");
  await expect.poll(ways).toEqual(both);
  await expect(archive).toHaveAttribute("data-marked", "true");
  await page.mouse.move(2, 2);
  await expect.poll(ways).toEqual([]);
  await expect(page.locator(".peaks-list [data-marked]")).toHaveCount(0);
  // With the keyboard.
  await row(page, "Catalogue").focus();
  const names = await page.locator(".peaks-list .peaks-name").allInnerTexts();
  const steps = names.indexOf("Archive") - names.indexOf("Catalogue");
  for (let i = 0; i < Math.abs(steps); i += 1) await page.keyboard.press(steps > 0 ? "Tab" : "Shift+Tab");
  await expect(archive).toBeFocused();
  await expect.poll(ways).toEqual(both);

  // Pointing at another peak and away again comes back to the one the keyboard is on.
  await row(page, "Catalogue").hover();
  await expect.poll(ways).toEqual([]);
  await page.mouse.move(2, 2);
  await expect.poll(ways).toEqual(both);

  // The chosen peak keeps its ways, and the text says what they are.
  await page.keyboard.press("Enter");
  await expect(text).toContainText("The colored trails lead to what it needs, dashed where that is not finished.");
  await archive.blur();
  await expect.poll(ways).toEqual(both);
  await button(page, "Whole range").click();
  await page.mouse.move(2, 2);
  await expect.poll(ways).toEqual([]);
  await expect(text).not.toContainText("colored");
});

/* ---- filters and search ---- */

/** Count the paper-filled stone bodies on the land, not the overlay. */
const stonesShown = async (page: Page) => {
  const { strengths } = await shown(page);
  const near = (value: number, target: number) => Math.abs(value - target) < 0.00001;
  return {
    full: strengths.filter((a) => near(a, 0.4) || near(a, 0.62)).length,
    faint: strengths.filter((a) => near(a, 0.4 * 0.16) || near(a, 0.62 * 0.16)).length,
  };
};

test("filters_and_counters_fade_stones_and_keep_counts", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await watchPeaks(page);
  await watchReading(page);
  await readingFixture(page, [], undefined, (nodes) => {
    for (const node of nodes.filter(({ id }) => id === CHOSEN || id === OTHER)) node.oq = [{ id: `q-${node.id}`, text: "Which one?" }];
  });
  const list = await page.locator(".peaks-list").innerText(), camera = await view(page), before = await reading(page);
  expect(await stonesShown(page)).toEqual({ full: 5, faint: 0 });
  const shipped = await page.evaluate(() => VizzerTestDriver.data().nodes.filter((node) => node.role === "delivery" && node.g === "shipped").length);
  expect(shipped).toBeGreaterThan(0);
  await page.evaluate(() => document.querySelector<HTMLElement>('#chips .chip[data-group="shipped"]')!.click());
  await expect.poll(() => stonesShown(page)).toEqual({ full: 5 - shipped, faint: shipped });
  expect((await reading(page)).landDraws).toBe(before.landDraws + 1);
  expect(await view(page)).toEqual(camera);
  expect(await page.locator(".peaks-list").innerText()).toBe(list);
  await page.evaluate(() => document.querySelector<HTMLElement>('#chips .chip[data-group="shipped"]')!.click());
  await expect.poll(() => stonesShown(page)).toEqual({ full: 5, faint: 0 });
  await page.locator("#counters").getByRole("button", { name: /Questions/ }).click();
  await expect.poll(() => stonesShown(page)).toEqual({ full: 2, faint: 3 });
  expect(await page.locator(".peaks-list").innerText()).toBe(list);
  expect(await view(page)).toEqual(camera);
});

test("search_fades_stones_and_without_a_match_all_are_faint", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await watchPeaks(page);
  await watchReading(page);
  await readingFixture(page);
  const list = await page.locator(".peaks-list").innerText(), camera = await view(page);
  await page.locator("#searchinput").fill("archive");
  await expect.poll(() => stonesShown(page)).toEqual({ full: 1, faint: 4 });
  expect(await page.locator(".peaks-list").innerText()).toBe(list);
  const draws = (await reading(page)).landDraws;
  await page.locator("#searchinput").fill("archive story");
  await expect(page.locator("#searchinput")).toHaveValue("archive story");
  await view(page);
  expect((await reading(page)).landDraws).toBe(draws);
  await page.locator("#searchinput").fill("no such story");
  await expect.poll(() => stonesShown(page)).toEqual({ full: 0, faint: 5 });
  await expect(canvas(page)).toBeVisible();
  expect(await view(page)).toEqual(camera);
  expect(await page.locator(".peaks-list").innerText()).toBe(list);
});

test("an_excluded_stone_cannot_be_pointed_at", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await readingFixture(page);
  const out = await stoneOf(page, OPEN), kept = await stoneOf(page, CHOSEN);
  await page.mouse.move(...out);
  await expect(card(page).locator("strong")).toHaveText("Lending story 04");
  await page.locator("#searchinput").fill("archive");
  await expect(card(page)).toHaveCount(0);
  await page.mouse.move(out[0] + 1, out[1]);
  await page.mouse.move(...out);
  await expect(card(page)).toHaveCount(0);
  await page.mouse.click(...out);
  expect(await selectedId(page)).toBe("none");
  await page.mouse.move(...kept);
  await expect(card(page).locator("strong")).toHaveText("Archive story 09");
});

test("a_filter_keeps_the_selected_story_and_its_links", async ({ page }) => {
  await page.setViewportSize({ width: 3000, height: 820 });
  await watchReading(page);
  await readingFixture(page);
  await select(page, CHOSEN);
  const before = await reading(page), colors = await themeColors(page);
  expect(before.lines).toHaveLength(3);
  expect(before.rings).toHaveLength(1);
  expect(before.outlines).toContain(colors.attention);
  await page.locator("#searchinput").fill("lending");
  await expect.poll(async () => (await reading(page)).landDraws).toBeGreaterThan(before.landDraws);
  const after = await reading(page);
  expect(await selectedId(page)).toBe(CHOSEN);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  expect(after.lines).toEqual(before.lines);
  expect(after.rings).toEqual(before.rings);
  expect(after.outlines).toContain(colors.attention);
  expect(after.bodies).toEqual(before.bodies);
});

test("excluded_stories_stay_in_the_list_and_say_so", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  await watchReading(page);
  await readingFixture(page, ["story:archive-10"]);
  await row(page, "Archive").click();
  const count = await page.locator(".peaks-stories li").count();
  expect(count).toBe(2);
  await page.locator("#searchinput").fill("archive story 09");
  const out = page.locator(".peaks-stories").getByRole("button", { name: /, filtered out$/ });
  await expect(page.locator(".peaks-stories li")).toHaveCount(count);
  await expect(out).toHaveCount(1);
  await expect(out).toContainText("filtered out");
  await expect(out).toHaveAttribute("data-out", "true");
  await out.hover();
  await expect(canvas(page)).toHaveAttribute("data-faded", "true");
  expect((await reading(page)).bodies.some(({ alpha }) => alpha === 0.4 || alpha === 0.62)).toBe(true);
  await out.click();
  expect(await selectedId(page)).toBe("story:archive-10");
  await expect(out).toHaveAttribute("aria-current", "true");
  await expect(out).toContainText("filtered out");
});

/* ---- large projects. Story: product-spec/stories/peaks-large-projects.md ---- */

const LARGE = "/constellation.html";
const waiting = (page: Page) => page.locator(".peaks-wait");

test("a_newer_choice_replaces_a_range_in_progress", async ({ page }) => {
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect, clip } = paint, seen = Object.assign(window, { shown: [] as string[], whole: [] as string[] });
    let isBand = false;
    paint.clip = function (this: CanvasRenderingContext2D, ...rest: []) { isBand ||= this.canvas.matches(".peaks-map canvas[role]"); clip.apply(this, rest); } as typeof clip;
    // What a drawing leaves on the sheet is there once the code that made it has ended.
    paint.clearRect = function (...box) {
      if (this.canvas.matches(".peaks-map canvas[role]")) {
        const pictures = isBand ? [seen.shown] : [seen.shown, seen.whole];
        isBand = false;
        queueMicrotask(() => { const picture = this.canvas.toDataURL(); for (const all of pictures) all.push(picture); });
      }
      clearRect.apply(this, box);
    };
  });
  await open(page, LARGE);
  await drawn(page);
  await page.waitForTimeout(400);
  const first = await pixels(page);
  await page.evaluate(async () => {
    const { shown, whole } = window as unknown as Record<"shown" | "whole", string[]>;
    shown.length = whole.length = 0;
    const press = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(".peaks-buttons button")].find((one) => one.textContent === name)!.click();
    press("New land");
    // The work begins after the frame that says "Drawing the peaks". The second choice comes in the middle of it.
    while (!document.querySelector(".peaks-wait")) await new Promise(requestAnimationFrame);
    for (let frame = 0; frame < 2; frame += 1) await new Promise(requestAnimationFrame);
    if (document.querySelector(".peaks-map canvas[data-ready]")) throw new Error("the first range was already done");
    press("New stones");
  });
  await expect(waiting(page)).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(500);
  // A new range is drawn quickly at first. Once it rests, bands with all its marks go over that one drawing.
  const last = await pixels(page), { shown, whole } = await page.evaluate(() => { const { shown, whole } = window as unknown as Record<"shown" | "whole", string[]>; return { shown, whole }; });
  expect(last).not.toBe(first);
  expect(shown.at(-1)).toBe(last);
  expect(new Set(whole.filter((picture) => picture !== first)).size, "the older one never appears").toBe(1);
  await page.reload();
  await drawn(page);
  await page.waitForTimeout(400);
  expect(await pixels(page), "the land and the stones of both choices").toBe(last);
});

test("nothing_is_drawn_before_the_view_is_opened", async ({ page }) => {
  await page.addInitScript(() => {
    // Long work runs in pieces that are started by a message.
    const seen = Object.assign(window, { started: { channels: 0 } }).started;
    window.MessageChannel = class extends MessageChannel { constructor() { super(); seen.channels += 1; } };
  });
  await page.goto(`${LARGE}#constellation`);
  const channels = () => page.evaluate(() => (window as unknown as { started: { channels: number } }).started.channels);
  await expect(page.locator("#cv")).toBeVisible();
  await page.waitForTimeout(1_500);
  const before = await channels();
  expect(before, "only the one React has").toBeLessThanOrEqual(1);
  await expect(canvas(page)).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#peaks"; });
  await drawn(page);
  expect(await channels(), "the work for the peaks is counted").toBeGreaterThan(before);
});

test("a_large_range_has_all_its_marks_when_it_rests", async ({ page }) => {
  interface Drawn { strokes: number; fills: number; bodies: number; isBand: boolean }
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect, stroke, fill, clip } = paint, seen = Object.assign(window, { drawings: [] as Drawn[] });
    const isLand = (context: CanvasRenderingContext2D) => context.canvas.matches(".peaks-map canvas[role]");
    let isBand = false;
    paint.clip = function (this: CanvasRenderingContext2D, ...rest: []) { if (isLand(this)) isBand = true; clip.apply(this, rest); } as typeof clip;
    paint.clearRect = function (...box) { if (isLand(this)) { seen.drawings.push({ strokes: 0, fills: 0, bodies: 0, isBand }); isBand = false; } clearRect.apply(this, box); };
    paint.stroke = function (this: CanvasRenderingContext2D, ...rest: []) { if (isLand(this)) seen.drawings.at(-1)!.strokes += 1; stroke.apply(this, rest); };
    paint.fill = function (this: CanvasRenderingContext2D, ...rest: unknown[]) {
      if (isLand(this)) seen.drawings.at(-1)![this.globalAlpha < 1 ? "bodies" : "fills"] += 1;
      return (fill as (...all: unknown[]) => void).apply(this, rest);
    } as typeof fill;
  });
  const drawings = () => page.evaluate(() => (window as unknown as { drawings: Drawn[] }).drawings.splice(0));
  /** What is on the sheet at last: a whole drawing, and over it a large range's bands with all its marks. */
  const atRest = (all: Drawn[]) => {
    const whole = all.findLastIndex(({ isBand }) => !isBand), bands = all.slice(whole + 1);
    const sum = (of: "strokes" | "fills" | "bodies") => (bands.length ? bands : [all[whole]!]).reduce((so, one) => so + one[of], 0);
    return { bands: bands.length, strokes: sum("strokes"), fills: sum("fills"), bodies: sum("bodies"), stones: all[whole]!.bodies };
  };
  for (const [path, stones] of [[LARGE, 1_500], ["/map-forest.html", 77]] as const) {
    await open(page, path);
    await drawn(page);
    // Close enough that finished stones have their uneven outline, at both sizes of project.
    await canvas(page).focus();
    for (let step = 0; step < 2; step += 1) await page.keyboard.press("+");
    await page.waitForTimeout(500);
    const rest = atRest(await drawings()), box = (await canvas(page).boundingBox())!;
    await page.mouse.move(box.x + 300, box.y + 300);
    await page.mouse.down();
    for (let step = 1; step <= 12; step += 1) await page.mouse.move(box.x + 300 + step * 3, box.y + 300);
    const turned = await drawings();
    await page.mouse.up();
    await page.waitForTimeout(500);
    const after = atRest([...turned, ...await drawings()]);
    await page.waitForTimeout(400);
    expect(await drawings(), "nothing is drawn while it rests").toEqual([]);
    expect(rest.stones).toBeGreaterThan(stones * 0.5);
    expect([rest.bands, after.bands], "a large range is finished in bands, a small one at once").toEqual(stones > 500 ? [4, 4] : [0, 0]);
    // A stone on the edge of a band is painted in both.
    expect(after.bodies, "every stone is there when it is finished").toBeGreaterThanOrEqual(after.stones);
    for (const { bodies } of turned.filter(({ isBand }) => !isBand)) expect(Math.abs(bodies - rest.stones), "every stone on the map is there while it turns").toBeLessThan(stones * 0.1);
    if (stones > 500) {
      expect(Math.max(...turned.map(({ strokes }) => strokes)), "fewer changes of the pen while it turns").toBeLessThan(rest.strokes * 0.9);
      expect(after.strokes, "all marks once it rests").toBeGreaterThan(Math.max(rest.strokes * 0.8, ...turned.map(({ strokes }) => strokes)));
      expect(after.fills, "and each outline uneven again").toBeGreaterThan(Math.max(...turned.map(({ fills }) => fills)));
    } else for (const { strokes } of turned) expect(strokes, "a small range turns with all its marks").toBeGreaterThan(rest.strokes * 0.9);
  }
});

test("a_large_range_is_finished_after_an_interruption", async ({ page }) => {
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { clip } = paint, seen = Object.assign(window, { bands: [] as number[], interrupt: false });
    paint.clip = function (this: CanvasRenderingContext2D, ...rest: []) {
      if (this.canvas.matches(".peaks-map canvas[role]")) {
        seen.bands.push(Number(document.timeline.currentTime));
        if (seen.interrupt) {
          // Too low for a picture, in the middle of the work, and then as it was.
          seen.interrupt = false;
          const map = this.canvas.parentElement!;
          map.style.flex = "none";
          map.style.height = map.style.minHeight = "20px";
          setTimeout(() => map.removeAttribute("style"), 200);
        }
      }
      clip.apply(this, rest);
    } as typeof clip;
  });
  const bands = () => page.evaluate(() => (window as unknown as { bands: number[] }).bands.splice(0));
  await open(page, LARGE);
  await drawn(page);
  await page.waitForTimeout(600);
  const frames = await bands(), finished = await pixels(page);
  expect(frames).toHaveLength(4);
  expect(new Set(frames).size, "one band in each frame").toBe(4);
  await page.evaluate(() => { (window as unknown as { interrupt: boolean }).interrupt = true; });
  await canvas(page).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(1_200);
  expect((await bands()).length, "it began again").toBeGreaterThan(4);
  expect(await pixels(page), "all marks are there").toBe(finished);
});

test("coming_back_shows_the_range_as_it_was_made_last", async ({ page }) => {
  await open(page, LARGE);
  await drawn(page);
  await button(page, "New stones").click();
  await expect(waiting(page)).toBeVisible();
  await expect(waiting(page)).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(400);
  const before = await pixels(page);
  await page.evaluate(() => {
    const seen = Object.assign(window, { waited: 0 });
    new MutationObserver(() => { if (document.querySelector(".peaks-wait")) seen.waited += 1; }).observe(document.body, { childList: true, subtree: true });
    location.hash = "#constellation";
  });
  await expect(canvas(page)).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#peaks"; });
  await drawn(page);
  await page.waitForTimeout(400);
  expect(await pixels(page)).toBe(before);
  expect(await page.evaluate(() => (window as unknown as { waited: number }).waited), "it is not made again").toBe(0);
  // It can be used like one that was just made.
  await row(page, (await page.locator(".peaks-list .peaks-name").first().innerText())).click();
  await page.waitForTimeout(900);
  expect(await pixels(page)).not.toBe(before);
  await button(page, "New stones").click();
  await expect(waiting(page)).toBeVisible();
  await expect(waiting(page)).toHaveCount(0, { timeout: 15_000 });
});

test("a_click_opens_the_stone_that_is_painted_while_a_filter_is_on_its_way", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  // With more than 500 stories the page answers a search first, and the land follows.
  await readingFixture(page, [], [], (nodes) => {
    for (let i = 0; i < 600; i += 1) nodes.push({ ...nodes.find((node) => node.id === BY)!, id: `story:many-${i}`, t: `Many ${i}`, c: "cap:many" });
  });
  const at = await stoneOf(page, CHOSEN);
  const opened = await page.evaluate(async ([x, y]) => {
    const search = document.querySelector<HTMLInputElement>("#searchinput")!, sheet = document.querySelector<HTMLCanvasElement>(".peaks-map canvas[role]")!;
    const press = (type: string) => sheet.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 73, pointerType: "mouse", button: 0, buttons: type === "pointerdown" ? 1 : 0 }));
    let draws = 0;
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
    paint.clearRect = function (...box) { if (this.canvas === sheet) draws += 1; clearRect.apply(this, box); };
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "no such story");
    search.dispatchEvent(new InputEvent("input", { bubbles: true }));
    await new Promise((done) => setTimeout(done));
    const before = draws;
    press("pointerdown");
    press("pointerup");
    return { before, selected: VizzerTestDriver.data().nodes[VizzerTestDriver.scope.sel]?.id };
  }, at);
  expect(opened).toEqual({ before: 0, selected: CHOSEN });
});

// Story: product-spec/stories/peaks-key.md. The key's own behavior is the forest's, and tested there.
test.describe("peaks key", () => {
  const key = (page: Page) => page.getByRole("region", { name: "Key" }), keyButton = (page: Page) => page.locator(".land-key-button");
  const expanded = (page: Page, isOpen: boolean) => expect(keyButton(page)).toHaveAttribute("aria-expanded", String(isOpen));

  test("key_opens_once_for_this_view", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    // The forest's key has been seen before, and that changes nothing here.
    await page.addInitScript(() => localStorage.setItem("vizzer:forest-key-seen", "1"));
    await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T12:00:01Z"));
    await open(page);
    await expanded(page, true);
    await expect(key(page)).toBeVisible();
    await page.clock.fastForward(8999);
    await expanded(page, true);
    await page.clock.fastForward(1);
    await expanded(page, false);
    await expect(page.locator(".land-key-flight").first()).toBeAttached();
    await expect(page.locator(".land-key")).toBeHidden();
    await expect(keyButton(page).locator("svg").first()).toBeVisible();
    await page.reload();
    await expanded(page, false);
    await expect(page.locator(".land-key")).toBeHidden();
  });

  test("key_explains_the_marks_and_what_means_nothing", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await open(page);
    for (const text of ["Finished a thick outline", "Unfinished a dotted outline, waiting or not", "Cairn an epic, built from its stories. A loose stone has no epic.",
      "Peak a capability. A higher one has more stories.", "Trail joins neighbours, no more. A colored one leads to what a peak needs, dashed where that is not finished.",
      "The size and shape of a stone, the place of a peak, the mist and the rest of the land have no meaning."]) await expect(key(page)).toContainText(text);
    const marks = (name: string) => key(page).locator(".land-key-row").filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) }).locator("svg");
    const dotted = 'path[stroke-dasharray^="0.10 "]';
    await expect(marks("Finished")).toHaveCount(3);
    await expect(marks("Finished").locator(dotted)).toHaveCount(0);
    await expect(marks("Unfinished")).toHaveCount(3);
    await expect(marks("Unfinished").locator(dotted)).toHaveCount(3);
    // A cairn of three, the last one unfinished and on top, and a loose stone.
    await expect(marks("Cairn")).toHaveCount(2);
    await expect(marks("Cairn").first().locator(dotted)).toHaveCount(1);
    const tops = await marks("Cairn").first().locator("path").evaluateAll((paths) => paths.map((path) => ({ isDotted: path.hasAttribute("stroke-dasharray"), top: (path as SVGPathElement).getBBox().y })));
    expect(tops.reduce((best, one) => (one.top < best.top ? one : best)).top).toBeCloseTo(tops.find(({ isDotted }) => isDotted)!.top, 1);
    // Every stone lies wholly in its picture, with the width of its line.
    const stones = key(page).locator(".land-key-row[data-slot] svg");
    expect(await stones.count()).toBe(8);
    for (const box of await stones.locator("path").evaluateAll((paths) => paths.map((path) => {
      const { x, y, width, height } = (path as SVGPathElement).getBBox(), half = path.getAttribute("stroke") ? Number(path.getAttribute("stroke-width")) / 2 : 0;
      return { left: x - half, top: y - half, right: x + width + half, bottom: y + height + half };
    }))) {
      expect(Math.min(box.left, box.top)).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(32);
      expect(box.bottom).toBeLessThanOrEqual(30);
    }
    // The ways have the color they have on the land.
    const { attention } = await themeColors(page), colored = await marks("Trail").locator("path:nth-of-type(3)").evaluateAll((paths) => paths.map((path) => ({ color: getComputedStyle(path).stroke, dash: path.getAttribute("stroke-dasharray") })));
    const rgb = `rgb(${[1, 3, 5].map((at) => parseInt(attention.slice(at, at + 2), 16)).join(", ")})`;
    expect(colored).toEqual([{ color: rgb, dash: null }, { color: rgb, dash: "7 4" }]);
  });

  test("the_key_fits_over_the_map_and_moves_nothing", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [1440, 820, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("about:blank");
      await page.addInitScript(() => localStorage.removeItem("vizzer:peaks-key-seen"));
      await open(page);
      await drawn(page);
      const evidence = async () => ({ map: await canvas(page).boundingBox(), camera: await canvas(page).getAttribute("data-camera"), held: await canvas(page).getAttribute("data-held"), button: await keyButton(page).boundingBox() });
      const before = await evidence(), map = before.map!, box = (await key(page).boundingBox())!;
      expect(box.x, `${width}: over the map`).toBeGreaterThanOrEqual(map.x - 0.5);
      expect(box.y).toBeGreaterThanOrEqual(map.y - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(map.x + map.width + 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(map.y + map.height + 0.5);
      await keyButton(page).click();
      await expanded(page, false);
      await expect(page.locator(".land-key")).toBeHidden();
      await view(page);
      expect(await evidence()).toEqual(before);
    }
  });

  test("the_map_keeps_its_height_when_a_peak_is_chosen", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await readingFixture(page);
    await button(page, "Whole range").click();
    const height = async () => { await view(page); return (await page.locator(".peaks-map").boundingBox())!.height; };
    const before = await height(), first = await canvas(page).getAttribute("data-camera");
    let isColored = false;
    for (const one of await page.locator(".peaks-list > li > button").all()) {
      await one.click();
      isColored ||= (await page.locator(".peaks-text").innerText()).includes("colored");
      expect(await height()).toBe(before);
    }
    expect(isColored, "one of them has the longer text").toBe(true);
    await button(page, "Whole range").click();
    expect(await height()).toBe(before);
    await expect.poll(() => canvas(page).getAttribute("data-camera")).toBe(first);
  });

  test("the_card_of_a_stone_stays_beside_the_open_key", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1300, height: 900 });
    await open(page);
    await drawn(page);
    await keyButton(page).click();
    await keyButton(page).click();
    await expect(key(page)).toBeVisible();
    const map = (await canvas(page).boundingBox())!, card = page.locator(".peaks-card"), box = (await key(page).boundingBox())!;
    for (let step = 0; step < 400 && !(await card.count()); step += 1) await page.mouse.move(map.x + map.width * (0.2 + ((step * 37) % 60) / 100), map.y + map.height * (0.2 + ((step * 53) % 30) / 100));
    const { x, width } = (await card.boundingBox())!;
    expect(x + width).toBeLessThanOrEqual(box.x);
  });
});
