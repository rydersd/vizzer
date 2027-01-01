import { writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";

// Stories: product-spec/stories/garden-*.md
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 4_000, contextOptions: { reducedMotion: "reduce" } });

interface Seen { x: number; y: number; zoom: number; turn: number }
interface Spot { x: number; y: number; r: number }
const garden = (page: Page) => page.locator(".garden-over");
const text = (page: Page) => page.locator(".garden-text");
const row = (page: Page, name: string) => page.locator(".garden-list button", { hasText: name });
const drawn = (page: Page) => expect(garden(page)).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
const open = async (page: Page, address = "#garden", path = "/map-garden.html") => {
  await page.goto(path + address);
  await drawn(page);
};
const seen = (page: Page) => page.locator(".garden-map").evaluate((box) => ({ ...(box as unknown as { vizzerGarden: { seen: Seen } }).vizzerGarden.seen }));
/** Where a story's pebble is on the page. */
const placeOf = (page: Page, id: string) => page.locator(".garden-map").evaluate((box, story) => {
  const index = VizzerTestDriver.data().nodes.findIndex((node) => node.id === story), { left, top } = box.getBoundingClientRect();
  const { x, y, r } = (box as unknown as { vizzerGarden: { placeOf(index: number): Spot } }).vizzerGarden.placeOf(index);
  return { x: x + left, y: y + top, r };
}, `story:${id}`);
const links = (page: Page) => garden(page).getAttribute("data-links").then(Number);
const settled = (page: Page) => expect(async () => {
  const before = await seen(page);
  await page.waitForTimeout(80);
  expect(await seen(page)).toEqual(before);
}).toPass();
const near = (a: { x: number; y: number }, b: { x: number; y: number }, by = 0.6) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(by);
const choose = async (page: Page, id: string) => {
  const { x, y } = await placeOf(page, id);
  await page.mouse.click(x, y);
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await settled(page);
};
const drag = async (page: Page, from: { x: number; y: number }, dx: number, dy: number) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 });
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 });
  await page.mouse.up();
};

test("garden_opens_from_the_constellation_submenu_and_from_disk", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error" && message.text().includes("Vizzer")) errors.push(message.text()); });
  const file = info.outputPath("garden.html");
  writeFileSync(file, await (await page.request.get("/map-garden.html")).text());
  for (const address of ["/map-garden.html", pathToFileURL(file).href]) {
    await page.goto(address);
    await page.locator("#viewsbutton").click();
    await page.locator('#viewmenu [data-view="garden"]').click();
    await drawn(page);
    await expect(page.locator(".garden-list li")).toHaveCount(7);
    await expect(text(page).locator("h2")).toHaveText("Most still to do: Archive");
    expect(page.url()).toMatch(/#garden\?garden=1&formations=1$/);
  }
  expect(errors).toEqual([]);
});

test("island_counts_equal_the_map_clusters", async ({ page }) => {
  await open(page);
  const wanted = await page.evaluate(() => {
    const counts: Record<string, [number, number]> = {};
    for (const node of VizzerTestDriver.data().nodes) {
      if (node.foundation || (node.role || "delivery") !== "delivery") continue;
      const count = counts[node.c ?? ""] ??= [0, 0];
      count[1] += 1;
      if (node.g === "shipped") count[0] += 1;
    }
    return Object.values(counts).map(([done, all]) => `${done} of ${all}`).sort();
  });
  expect((await page.locator(".garden-done").allTextContents()).sort()).toEqual(wanted);
});

test("project_without_groups_is_one_island_and_empty_project_says_so", async ({ page }) => {
  await open(page, "#garden", "/map-flat.html");
  await expect(page.locator(".garden-done")).toHaveText(/ of 12$/);
  await page.goto("/map-empty.html#garden");
  await expect(page.locator(".garden-none")).toHaveText("No delivery stories in this project.");
  await expect(page.locator(".garden-map")).toHaveCount(0);
});

test("island_text_states_share_reach_and_waiting", async ({ page }) => {
  await open(page);
  await row(page, "Catalogue").hover();
  await expect(text(page)).toContainText("4 of 9 stories finished.");
  await expect(text(page)).toContainText("2 other capabilities need it.");
  await row(page, "Lending").hover();
  await expect(text(page)).toContainText("Needs 2 other capabilities. Still unfinished there: 1 in Archive, 1 in Catalogue.");
});

test("key_opens_once_then_stays_folded", async ({ page }) => {
  await page.clock.install();
  await page.goto("/map-garden.html#garden");
  const key = page.locator(".garden-key dl"), before = await page.locator(".garden-map").boundingBox();
  await expect(key).toContainText("Moss");
  // Its words fit in the strip.
  const [inner, outer] = [(await key.boundingBox())!, (await page.locator(".garden-foot").boundingBox())!];
  expect(inner.y + inner.height).toBeLessThanOrEqual(outer.y + outer.height);
  await page.clock.runFor(15_000);
  await expect(key).toHaveCount(0);
  expect(await page.locator(".garden-map").boundingBox()).toEqual(before);
  await page.reload();
  await expect(page.locator(".garden-key button")).toHaveText("Show key");
  await page.locator(".garden-key button").click();
  await page.clock.runFor(30_000);
  await expect(key).toBeVisible();
});

test("key_makes_room_for_a_chosen_story", async ({ page }) => {
  await open(page);
  const key = page.locator(".garden-key dl");
  await expect(key).toBeVisible();
  await choose(page, "lending-00");
  await expect(key).toHaveCount(0);
  // Someone who asks for the key keeps it, whatever they choose next.
  await page.locator(".garden-key button").click();
  await choose(page, "catalogue-00");
  await expect(key).toBeVisible();
});

test("pebble_text_names_unfinished_needs", async ({ page }) => {
  await open(page);
  const { x, y } = await placeOf(page, "lending-06");
  await page.mouse.move(x, y);
  await expect(text(page).locator("h2")).toHaveText("Lending story 06");
  await expect(text(page)).toContainText("Needs first: Catalogue story 08 (Catalogue); Archive story 12 (Archive)");
  await expect(page.locator(".garden-list button[data-marked]")).toContainText("Lending");
  expect(await links(page)).toBe(3);
  await page.mouse.move(5, 500);
  await expect.poll(() => links(page)).toBe(0);
});

test("island_and_list_name_mark_each_other", async ({ page }) => {
  await open(page);
  const plain = await garden(page).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL());
  await row(page, "Lending").hover();
  await expect.poll(() => garden(page).evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL())).not.toBe(plain);
  const pebble = await placeOf(page, "lending-00");
  await page.mouse.move(pebble.x + pebble.r + 9, pebble.y);
  await expect(page.locator(".garden-list button[data-marked]")).toHaveCount(1);
  await expect(page.locator(".garden-list button[data-marked]")).toContainText("Lending");
});

test("click_goes_closer_and_escape_returns", async ({ page }) => {
  await open(page);
  const whole = await seen(page);
  await expect(page.getByRole("button", { name: "Whole garden" })).toHaveCount(0);
  await row(page, "Lending").click();
  await settled(page);
  expect((await seen(page)).zoom).toBeGreaterThan(whole.zoom * 1.3);
  // The bracket reaches from Lending to Archive and Catalogue, which are above it.
  await expect(page.locator(".garden-list li[data-need]")).toHaveCount(2);
  await expect(page.locator(".garden-list li[data-span]")).toHaveCount(5);
  await choose(page, "lending-05");
  await page.keyboard.press("Escape");
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  await expect(row(page, "Lending")).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("Escape");
  await expect.poll(() => seen(page)).toEqual(whole);
  await expect(page.locator(".garden-list [aria-current]")).toHaveCount(0);
  // A double click on a pebble opens its story and goes closer as well.
  const { x, y } = await placeOf(page, "childrens-corner-00");
  await page.mouse.dblclick(x, y);
  await expect(row(page, "Children's corner")).toHaveAttribute("aria-current", "true");
});

test("one_click_opens_the_story_and_does_not_move_the_view", async ({ page }) => {
  // In this garden both pebbles lie where the story panel does not cover them.
  await open(page, "#garden?garden=2&formations=1");
  const before = await placeOf(page, "lending-00"), other = await placeOf(page, "catalogue-00");
  await choose(page, "lending-00");
  await expect(page.locator("#dossier")).toContainText("Lending story 00");
  near(await placeOf(page, "lending-00"), before);
  near(await placeOf(page, "catalogue-00"), other);
  await page.locator("#close").click();
  await settled(page);
  near(await placeOf(page, "lending-00"), before);
  await expect(garden(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Whole garden" })).toHaveCount(0);
});

test("links_of_the_chosen_story_survive_turning_zooming_and_pointing_elsewhere", async ({ page }) => {
  await open(page);
  await choose(page, "lending-06");
  expect(await links(page)).toBe(3);
  await garden(page).focus();
  for (const key of ["ArrowLeft", "ArrowLeft", "+", "+", "Shift+ArrowUp"]) await page.keyboard.press(key);
  expect(await links(page)).toBe(3);
  await row(page, "Events").hover();
  await settled(page);
  expect(await links(page)).toBe(3);
  await row(page, "Lending").click();
  await settled(page);
  expect(await links(page)).toBe(3);
  await expect(text(page).locator("h2")).toHaveText("Lending");
});

test("keyboard_reaches_every_island_and_pebble", async ({ page }) => {
  await open(page);
  await row(page, "Archive").focus();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press("Tab");
  await expect(row(page, "Reservations")).toBeFocused();
  await page.keyboard.press("Enter");
  await settled(page);
  await garden(page).focus();
  const titles = new Set<string>();
  for (let i = 0; i < 11; i += 1) {
    await page.keyboard.press("ArrowDown");
    titles.add((await text(page).locator("h2").textContent())!);
  }
  expect([...titles].sort()).toEqual(Array.from({ length: 11 }, (_, i) => `Reservations story ${String(i).padStart(2, "0")}`));
  await page.keyboard.press("Enter");
  await expect(page.locator("#dossier")).toContainText("Reservations story");
  await expect(text(page)).toHaveAttribute("aria-live", "polite");
});

test("address_restores_the_selection", async ({ page }) => {
  await open(page);
  await row(page, "Lending").click();
  await choose(page, "lending-06");
  await expect.poll(() => page.url()).toContain("island=lending&story=story%3Alending-06");
  const address = page.url();
  await page.goto("about:blank");
  await page.goto(address);
  await drawn(page);
  await expect(row(page, "Lending")).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#dossier")).toContainText("Lending story 06");
  await expect.poll(() => links(page)).toBe(3);
});

test("choosing_and_the_first_turn_do_not_move_the_view", async ({ page }) => {
  // In this garden both pebbles lie where the story panel does not cover them.
  await open(page, "#garden?garden=2&formations=1");
  await choose(page, "lending-00");
  const before = await placeOf(page, "lending-00"), { zoom } = await seen(page);
  await drag(page, { x: before.x + 130, y: before.y }, 0, 60);
  near(await placeOf(page, "lending-00"), before);
  expect((await seen(page)).turn).toBeGreaterThan(0.2);
  // A drag that starts on the pebble itself turns too.
  const { turn } = await seen(page);
  await drag(page, before, 80, 0);
  near(await placeOf(page, "lending-00"), before);
  expect((await seen(page)).turn).toBeGreaterThan(turn + 0.3);
  expect((await seen(page)).zoom).toBe(zoom);
  await expect(page.locator("#dossier")).toContainText("Lending story 00");
});

test("drag_arrows_and_two_fingers_turn", async ({ page }) => {
  await open(page);
  const box = (await garden(page).boundingBox())!, middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const pebble = await placeOf(page, "archive-00"), hand = { x: pebble.x, y: pebble.y };
  await drag(page, hand, 20, 35);
  // The sand follows the hand round the middle: the pebble keeps its angle to the hand.
  const moved = await placeOf(page, "archive-00"), angle = (at: { x: number; y: number }) => Math.atan2(at.y - middle.y, at.x - middle.x);
  expect(Math.abs(angle(moved) - angle({ x: hand.x + 20, y: hand.y + 35 }))).toBeLessThan(0.03);
  await garden(page).focus();
  const { turn } = await seen(page);
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await seen(page)).turn).toBeCloseTo(turn + 0.12, 6);
  const held = await seen(page);
  await garden(page).evaluate((sheet: HTMLCanvasElement) => {
    sheet.setPointerCapture = () => undefined;
    const { left, top } = sheet.getBoundingClientRect();
    const finger = (type: string, pointerId: number, x: number, y: number) => sheet.dispatchEvent(new PointerEvent(type, { pointerId, pointerType: "touch", clientX: left + x, clientY: top + y, bubbles: true }));
    finger("pointerdown", 1, 300, 300); finger("pointerdown", 2, 400, 300);
    for (let i = 1; i <= 10; i += 1) finger("pointermove", 2, 300 + Math.cos(i * 0.05) * (100 + i * 5), 300 + Math.sin(i * 0.05) * (100 + i * 5));
    finger("pointerup", 1, 300, 300); finger("pointerup", 2, 300 + Math.cos(0.5) * 150, 300 + Math.sin(0.5) * 150);
  });
  const after = await seen(page);
  expect(after.turn - held.turn).toBeGreaterThan(0.35);
  expect(after.zoom / held.zoom).toBeGreaterThan(1.3);
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
});

test("numbers_stay_upright_with_their_islands", async ({ page }) => {
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { fillText } = paint, shown = Object.assign(window, { numbers: [] as { text: string; x: number; y: number; upright: boolean }[] }).numbers;
    paint.fillText = function (this: CanvasRenderingContext2D, words: string, x: number, y: number, width?: number) {
      const { b, c } = this.getTransform();
      if (/^\d+$/.test(words)) shown.push({ text: words, x, y, upright: !b && !c });
      if (width === undefined) fillText.call(this, words, x, y);
      else fillText.call(this, words, x, y, width);
    };
  });
  await open(page);
  await garden(page).focus();
  for (let i = 0; i < 6; i += 1) await page.keyboard.press("ArrowRight");
  await settled(page);
  const numbers = await page.evaluate(() => (window as unknown as { numbers: { text: string; x: number; y: number; upright: boolean }[] }).numbers.slice(-7)), box = (await garden(page).boundingBox())!;
  expect(numbers.every(({ upright }) => upright)).toBe(true);
  for (const [no, name] of [["1", "archive"], ["5", "lending"]] as const) {
    const at = numbers.find(({ text: words }) => words === no)!, pebbles = await Promise.all(["00", "01", "02"].map((i) => placeOf(page, `${name}-${i}`)));
    expect(Math.min(...pebbles.map((one) => Math.hypot(one.x - box.x - at.x, one.y - box.y - at.y)))).toBeLessThan(210);
  }
});

test("whole_garden_returns_to_the_straight_view", async ({ page }) => {
  await open(page);
  const whole = await seen(page);
  await garden(page).focus();
  await page.keyboard.press("ArrowLeft");
  await page.getByRole("button", { name: "Whole garden" }).click();
  await expect.poll(() => seen(page)).toEqual(whole);
  await expect(page.getByRole("button", { name: "Whole garden" })).toHaveCount(0);
});

test("back_returns_to_the_last_garden", async ({ page }) => {
  await open(page);
  const first = await placeOf(page, "archive-00"), old = page.url();
  await page.getByRole("button", { name: "New garden" }).click();
  await expect.poll(() => page.url()).not.toBe(old);
  await drawn(page);
  const second = await placeOf(page, "archive-00");
  expect(Math.hypot(first.x - second.x, first.y - second.y)).toBeGreaterThan(2);
  await page.goBack();
  await expect.poll(async () => { const at = await placeOf(page, "archive-00"); return Math.hypot(at.x - first.x, at.y - first.y); }).toBeLessThan(0.5);
  expect(page.url()).toBe(old);
});

test("back_returns_to_the_story_that_was_open", async ({ page }) => {
  /** Opens a story whose pebble the panel will not cover: the gardens here are left to chance. */
  const openOne = async (not = "") => {
    const story = await page.locator(".garden-map").evaluate((box, last) => {
      const { left } = box.getBoundingClientRect(), { vizzerGarden: stage } = box as unknown as { vizzerGarden: { placeOf(index: number): Spot | null } };
      return VizzerTestDriver.data().nodes.map(({ id, t }, index) => ({ id, title: String(t), x: stage.placeOf(index)?.x ?? Infinity })).find(({ id, x }) => id !== last && x + left < 850)!;
    }, not);
    await choose(page, story.id.replace("story:", ""));
    await expect.poll(() => page.url()).toContain(`story=${encodeURIComponent(story.id)}`);
    await expect(page.locator("#dossier")).toContainText(story.title);
    return story;
  };
  await open(page);
  const plain = page.url();
  await page.getByRole("button", { name: "New garden" }).click();
  await drawn(page);
  const first = await openOne(), withStory = page.url();
  await page.getByRole("button", { name: "New formations" }).click();
  await drawn(page);
  await openOne(first.id);
  await page.goBack();
  await expect(page.locator("#dossier")).toContainText(first.title);
  await expect.poll(() => page.url()).toBe(withStory);
  await page.goBack();
  await expect(page.locator("#dossier")).not.toHaveClass(/open/);
  await expect.poll(() => page.url()).toBe(plain);
});

test("a_link_to_a_story_wins_over_the_one_that_is_open", async ({ page }) => {
  await page.goto("/map-garden.html#constellation");
  for (const [from, to] of [["catalogue-00", "lending-00"], ["lending-00", "catalogue-00"]] as const) {
    await page.evaluate((id) => { location.hash = `#constellation?story=story:${id}`; }, from);
    await expect(page.locator("#dossier")).toContainText(from === "lending-00" ? "Lending story 00" : "Catalogue story 00");
    await page.evaluate((id) => { location.hash = `#garden?garden=2&formations=1&story=story:${id}`; }, to);
    await drawn(page);
    await expect(page.locator("#dossier")).toContainText(to === "lending-00" ? "Lending story 00" : "Catalogue story 00");
    await expect.poll(() => page.url()).toContain(`story=story%3A${to}`);
  }
});

test("an_island_chosen_while_it_is_being_added_is_entered", async ({ page }) => {
  await open(page);
  await page.locator(".garden-map").evaluate((box) => {
    interface Made { layout: { islands: { island: { id: string } }[] } }
    const { vizzerGarden: stage } = box as unknown as { vizzerGarden: { show(made: Made, signal: AbortSignal): Promise<void>; enter(id: string): void } }, show = stage.show.bind(stage);
    stage.show = (made, signal) => {
      const islands = made.layout.islands.map((one, place) => (place ? one : { ...one, island: { ...one.island, id: "added" } }));
      const shown = show({ ...made, layout: { ...made.layout, islands } }, signal);
      stage.enter("added");
      return shown;
    };
  });
  const { zoom } = await seen(page);
  await page.getByRole("button", { name: "New garden" }).click();
  await drawn(page);
  await expect.poll(async () => (await seen(page)).zoom).toBeGreaterThan(zoom * 1.3);
});

test("address_forgets_what_is_no_longer_there", async ({ page }) => {
  await open(page, "#garden?garden=1&formations=1&island=gone&story=story%3Agone");
  await expect.poll(() => page.url()).toMatch(/#garden\?garden=1&formations=1$/);
  await expect(text(page).locator("h2")).toHaveText("Most still to do: Archive");
});

test("escape_straightens_a_turned_garden", async ({ page }) => {
  await open(page);
  const whole = await seen(page);
  await garden(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(async () => (await seen(page)).turn).not.toBe(whole.turn);
  await page.keyboard.press("Escape");
  await expect.poll(() => seen(page)).toEqual(whole);
});

test("escape_in_the_garden_leaves_the_story_that_is_being_read", async ({ page }) => {
  await open(page);
  await row(page, "Lending").click();
  await settled(page);
  await choose(page, "lending-05");
  await page.locator("#dossier [data-read-item]").first().click();
  const reader = page.locator("#dossier .storyreader");
  await expect(reader).toBeVisible();
  const before = await seen(page);
  await garden(page).focus();
  await page.keyboard.press("Escape");
  await settled(page);
  await expect(reader).toBeVisible();
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await expect(row(page, "Lending")).toHaveAttribute("aria-current", "true");
  expect(await seen(page)).toEqual(before);
  // Choosing another pebble closes the reader and opens that story.
  await choose(page, "lending-04");
  await expect(reader).toHaveCount(0);
});

test("a_drag_that_loses_the_pointer_ends", async ({ page }) => {
  await open(page);
  const { x, y } = (await page.locator(".garden-map").boundingBox())!;
  await page.mouse.move(x + 100, y + 100);
  await page.mouse.down();
  await page.mouse.move(x + 180, y + 140, { steps: 4 });
  await garden(page).evaluate((sheet) => sheet.releasePointerCapture(1));
  await page.mouse.move(x + 200, y + 160, { steps: 2 });
  const after = await seen(page);
  await page.mouse.move(x + 320, y + 260, { steps: 4 });
  await page.waitForTimeout(80);
  expect(await seen(page)).toEqual(after);
  await expect(garden(page)).toHaveAttribute("data-held", "");
});

const picture = (page: Page) => page.locator(".garden-base canvas").evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL());
/** Pictures are only compared after the machine-load bar, which arrives a moment after the page and makes the map lower. */
const arrived = async (page: Page) => { await drawn(page); await expect(page.locator("#clusterload")).toBeVisible(); await page.waitForTimeout(400); };

test("finish_chosen_while_raking_is_the_one_drawn", async ({ page }) => {
  await open(page);
  await arrived(page);
  await page.locator(".garden-map").evaluate((box) => {
    const { vizzerGarden: stage } = box as unknown as { vizzerGarden: { show(...all: unknown[]): Promise<void> } }, show = stage.show.bind(stage);
    stage.show = (...all) => {
      const shown = show(...all);
      [...document.querySelectorAll<HTMLElement>(".garden-buttons button")].find((one) => one.textContent === "Draw in ink")!.click();
      return shown;
    };
  });
  await page.getByRole("button", { name: "New garden" }).click();
  await expect(page.getByRole("button", { name: "Draw in sand" })).toBeVisible();
  await arrived(page);
  const raked = await picture(page);
  await page.reload();
  await arrived(page);
  expect(await picture(page) === raked).toBe(true);
});

test("finish_choice_is_remembered", async ({ page }) => {
  await open(page);
  await arrived(page);
  const sand = await picture(page);
  await page.getByRole("button", { name: "Draw in ink" }).click();
  await expect(page.getByRole("button", { name: "Draw in sand" })).toBeVisible();
  await expect.poll(async () => await picture(page) === sand).toBe(false);
  await page.waitForTimeout(400);
  const ink = await picture(page);
  await page.goto("about:blank");
  await open(page);
  await arrived(page);
  await expect(page.getByRole("button", { name: "Draw in sand" })).toBeVisible();
  expect(await picture(page) === ink).toBe(true);
});

test("raking_can_be_interrupted_and_is_skipped_with_reduced_motion", async ({ page }) => {
  // The machine-load bar arrives a moment after the page and makes the map lower, so pictures are only compared after it.
  const arrive = async () => { await drawn(page); await expect(page.locator("#clusterload")).toBeVisible(); await page.waitForTimeout(250); };
  const picture = () => page.locator(".garden-base canvas").evaluate((sheet: HTMLCanvasElement) => sheet.toDataURL());
  await open(page);
  await arrive();
  const still = await picture();
  await page.waitForTimeout(200);
  expect(await picture()).toBe(still);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.reload();
  await arrive();
  const raking = await picture();
  await page.waitForTimeout(100);
  expect(await picture()).not.toBe(raking);
  // A turn in the middle of it ends the raking at once: nothing changes any more in the time it would have taken.
  await garden(page).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(400);
  const ended = await picture();
  await page.waitForTimeout(1500);
  expect(await picture()).toBe(ended);
});
