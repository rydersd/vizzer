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
  const ours = (context: CanvasRenderingContext2D) => context.canvas.matches(".peaks-map canvas");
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

test("every_button_fits_beside_or_below_the_text", async ({ page }) => {
  await open(page);
  for (const width of [390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const [text, ...buttons] = await page.evaluate(() => [...document.querySelectorAll(".peaks-text, .peaks-buttons button")].map((part) => {
      const { left, right, top, bottom, height } = part.getBoundingClientRect();
      return { left, right, top, bottom, height, name: part.textContent };
    }));
    expect(buttons.map(({ name }) => name)).toEqual(["From above", "From the side", "Whole range", "New land", "New stones"]);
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
