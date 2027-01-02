import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { expect, test, type Page } from "@playwright/test";
import { skipForestKey } from "./forest-key-setup";

test.beforeEach(async ({ page }) => { await skipForestKey(page); });

// Story: product-spec/stories/constellation-submenu.md
test.use({ viewport: { width: 1440, height: 900 }, actionTimeout: 4_000 });

declare const VizzerTestDriver: { open(index: number): void; scope: { sel: number }; data(): { nodes: { id: string; role?: string }[]; projectId: string } };
declare global { interface Window { VizzerReact?: { renderRegion(name: string, model: unknown, actions: unknown): void } } }

const PAGE = "/map-forest.html";
const button = (page: Page) => page.locator("#viewsbutton");
const view = (page: Page) => page.locator("html").getAttribute("data-view");
const shows = (page: Page, name: string) => expect(page.locator("html")).toHaveAttribute("data-view", name);
const choose = async (page: Page, name: string) => {
  await button(page).click();
  await page.locator("#viewmenu").getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await expect(page.locator("#viewmenu"), "the view has changed").not.toHaveAttribute("open");
};
const remembered = (page: Page) => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith("vizzer:last-view:")).map(([, value]) => value));
/** Leaves the page and comes back, as opening it again does. */
const reopen = async (page: Page, address = "") => { await page.goto("about:blank"); await page.goto(PAGE + address); };

test("lists_only_the_drawings_that_exist", async ({ page }) => {
  await page.goto(PAGE);
  await button(page).click();
  const group = page.locator("#viewmenu").getByRole("group", { name: "Constellation" });
  expect(await group.getByRole("link").allInnerTexts()).toEqual(["Map\nSee every link, and answer questions", "Forest\nSee which capability is held up", "Garden: sand\nSee how far each capability is, and what leans on it", "Peaks\nSee how much is built and how much is left"]);
  const all = await page.locator("#viewmenu a[data-view]").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  expect(all.slice(0, 6)).toEqual(["#constellation", "#forest", "#garden", "#peaks", "#dashboard", "#velocity"]);
  expect(new Set(all).size).toBe(all.length);
});

test("one_drawing_leaves_a_plain_entry", async ({ page }) => {
  await page.goto(PAGE);
  await page.evaluate(() => {
    const model = { drawings: [{ id: "constellation", name: "Map", use: "See every link" }], current: "constellation" };
    window.VizzerReact!.renderRegion("drawings", model, {});
    window.VizzerReact!.renderRegion("viewsbutton", model, {});
  });
  await button(page).click();
  await expect(button(page)).toHaveText("Views");
  await expect(page.locator("#drawings")).toHaveText("Constellation");
  await expect(page.locator("#drawings a")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#drawings [role=group]")).toHaveCount(0);
});

test("button_and_submenu_name_the_drawing_in_use", async ({ page }) => {
  await page.goto(PAGE);
  for (const [name, text] of [["Map", "Views: Map"], ["Forest", "Views: Forest"], ["Peaks", "Views: Peaks"], ["Dashboard", "Views"]] as const) {
    if (name !== "Map") await choose(page, name);
    await expect(button(page)).toHaveText(text);
    const marked = page.locator('#viewmenu a[aria-current="page"]');
    await expect(marked).toHaveCount(1);
    await expect(marked).toContainText(name);
  }
});

test("the_header_stays_one_row_with_the_longest_name", async ({ page }) => {
  await page.goto("/map-top.html#forest");
  for (const width of [761, 800, 900, 901, 1000, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const { ends, scrolls } = await page.locator("#top").evaluate((top) => ({ ends: document.getElementById("exportmenu")!.getBoundingClientRect().right, scrolls: top.scrollWidth > top.clientWidth }));
    expect(scrolls, `${width} px`).toBe(false);
    expect(ends, `${width} px`).toBeLessThanOrEqual(width);
  }
});

test("changing_the_drawing_keeps_selection_search_filters_and_theme", async ({ page }) => {
  await page.goto(PAGE);
  await page.locator("#searchinput").fill("reading");
  await page.locator("#filtermenu summary").click();
  await page.locator('#chips .chip[data-group="specced"]').click();
  await page.keyboard.press("Escape");
  await page.locator("#lookmenu summary").click();
  await page.locator("#themepick select").first().selectOption("slate");
  await page.keyboard.press("Escape");
  await page.evaluate(() => VizzerTestDriver.open(1));
  const state = () => page.evaluate(() => ({
    selected: VizzerTestDriver.scope.sel, search: document.querySelector<HTMLInputElement>("#searchinput")!.value,
    off: [...document.querySelectorAll("#chips .chip[data-group]:not(.on)")].map((chip) => (chip as HTMLElement).dataset.group),
    theme: document.documentElement.dataset.theme, panel: document.getElementById("dossier")!.classList.contains("open"), story: document.querySelector("#dossieridentity h2")!.textContent,
  }));
  const before = await state();
  expect(before).toMatchObject({ selected: 1, search: "reading", off: ["specced"], theme: "slate", panel: true });
  for (const name of ["Forest", "Map"]) {
    await choose(page, name);
    await shows(page, name === "Map" ? "constellation" : "forest");
    expect(await state(), name).toEqual(before);
  }
});

test("a_drawing_without_the_selected_story_says_so_and_keeps_the_panel", async ({ page }) => {
  await page.goto(PAGE);
  const index = await page.evaluate(() => {
    const at = VizzerTestDriver.data().nodes.findIndex((node) => node.role === "reference");
    VizzerTestDriver.open(at);
    return at;
  });
  await choose(page, "Forest");
  await expect(page.locator(".forest-text")).toContainText("“House rules” is not in the forest");
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  expect(await page.evaluate(() => VizzerTestDriver.scope.sel)).toBe(index);
});

test("address_and_back_button_choose_the_drawing", async ({ page }, info) => {
  const file = info.outputPath("map.html");
  await page.goto(PAGE);
  writeFileSync(file, await (await page.request.get(PAGE)).text());
  expect(readFileSync(file, "utf8")).toContain("vizzer-views");
  for (const address of [PAGE, pathToFileURL(file).href]) {
    await page.goto(address);
    await shows(page, "constellation");
    await choose(page, "Forest");
    await shows(page, "forest");
    expect(new URL(page.url()).hash).toBe("#forest");
    await expect(page.locator(".forest")).toBeVisible();
    await page.goBack();
    await shows(page, "constellation");
    await expect(page.locator("#viewpanel")).toBeHidden();
    await page.goForward();
    await shows(page, "forest");
    await page.reload();
    await shows(page, "forest");
  }
});

test("last_view_is_remembered_for_the_project", async ({ page }) => {
  await page.goto(PAGE);
  await shows(page, "constellation");
  for (const [name, id] of [["Forest", "forest"], ["Dashboard", "dashboard"], ["Map", "constellation"]] as const) {
    await choose(page, name);
    await reopen(page);
    await shows(page, id);
    if (id !== "constellation") expect(new URL(page.url()).hash).toBe(`#${id}`);
  }
});

test("a_view_that_is_gone_falls_back_to_the_map", async ({ page }) => {
  await page.goto(PAGE);
  await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith("vizzer:last-view:")) localStorage.setItem(key, "canyons"); });
  expect(await remembered(page)).toEqual(["canyons"]);
  await reopen(page);
  await shows(page, "constellation");
  await expect(button(page)).toHaveText("Views: Map");
});

test("a_story_link_opens_the_map_and_is_not_remembered", async ({ page }) => {
  await page.goto(PAGE);
  await choose(page, "Forest");
  const id = await page.evaluate(() => VizzerTestDriver.data().nodes[2]!.id);
  for (const address of [`#?story=${encodeURIComponent(id)}`, `#constellation?story=${encodeURIComponent(id)}`]) {
    await reopen(page, address);
    await shows(page, "constellation");
    expect(await page.evaluate(() => VizzerTestDriver.scope.sel)).toBe(2);
    expect(await remembered(page)).toEqual(["forest"]);
  }
  await reopen(page, `#forest?story=${encodeURIComponent(id)}`);
  expect(await view(page)).toBe("forest");
  expect(await page.evaluate(() => VizzerTestDriver.scope.sel)).toBe(2);
});

test("a_journey_link_keeps_its_step", async ({ page }) => {
  await page.goto("/map-full.html#roadmap");
  await page.goto("about:blank");
  await page.goto("/map-full.html#journeys?journey=route-two&step=step-2");
  await shows(page, "journeys");
  expect(new URL(page.url()).hash).toBe("#journeys?journey=route-two&step=step-2");
  await page.reload();
  expect(new URL(page.url()).hash).toBe("#journeys?journey=route-two&step=step-2");
  expect(await remembered(page)).toEqual(["roadmap"]);
});

test("projects_with_the_same_name_do_not_share_the_last_view", async ({ page }) => {
  await page.route("**/other/map-forest.html", async (route) => route.fulfill({ response: await page.request.get(PAGE) }));
  await page.goto(PAGE);
  await choose(page, "Forest");
  await page.goto("/other/map-forest.html");
  await shows(page, "constellation");
  await reopen(page);
  await shows(page, "forest");
});

test("keyboard_and_narrow_screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(PAGE);
  await expect(button(page)).toHaveAccessibleName(/^Views: Map/);
  const boxes = await page.locator("#title, #lookmenu, #viewmenu, #exportmenu").evaluateAll((parts) => parts.map((part) => part.getBoundingClientRect().toJSON() as DOMRect).sort((a, b) => a.left - b.left));
  for (const [at, box] of boxes.entries()) if (at) expect(box.left).toBeGreaterThanOrEqual(boxes[at - 1]!.right);
  await button(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#viewmenu > div")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(button(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.locator('#drawings [data-view="forest"]')).toBeFocused();
  await page.keyboard.press("Enter");
  await shows(page, "forest");
  await expect(page.locator("#viewmenu")).not.toHaveAttribute("open");
});

test.describe("touch", () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true });
  test("works_by_touch_at_390_px", async ({ page }) => {
    await page.goto(PAGE);
    await button(page).tap();
    const entry = page.locator('#drawings [data-view="forest"]');
    expect((await entry.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await entry.tap();
    await shows(page, "forest");
    await expect(button(page)).toHaveText("Views: Forest");
  });
});

test("the_page_opens_on_the_map_without_browser_storage", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => Object.defineProperty(window, "localStorage", { get() { throw new DOMException("refused", "SecurityError"); } }));
  await page.goto(PAGE);
  await shows(page, "constellation");
  await choose(page, "Forest");
  await shows(page, "forest");
  expect(errors).toEqual([]);
});

test("every_view_opens_at_start_up", async ({ browser }) => {
  for (const view of ["constellation", "forest", "garden", "peaks", "dashboard", "velocity", "journeys", "roadmap", "structure", "features", "completion", "workstreams", "reviews", "ledgers"]) {
    const page = await browser.newPage(), errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    // First by its address, then as the view last used.
    for (const address of [`/map-full.html#${view}`, "/map-full.html"]) {
      await page.goto("about:blank");
      await page.goto(address);
      await expect(page.locator("html"), address).toHaveAttribute("data-view", view);
      await expect(page.locator("#boot"), `${view} at ${address}`).toBeHidden();
    }
    expect(errors, view).toEqual([]);
    await page.close();
  }
});
