import { expect, test, type Page } from "@playwright/test";

// Every listed story and the figures above the map. The open story's row is marked, which is no filter.
const listAndCounts = (page: Page) => page.evaluate(() => ({
  stories: [...document.querySelectorAll<HTMLElement>(".railstory[data-story-id]")]
    .map(row => row.dataset.storyId),
  counts: [...document.querySelectorAll("#meter, #counters")].map(node => node.textContent),
}));

async function hideReadyAndOpenDependent(page: Page) {
  await page.goto("/constellation.html");
  const menu = page.locator("#filtermenu");
  if (await menu.count() && !await menu.evaluate((node: HTMLDetailsElement) => node.open))
    await menu.locator("summary").first().click();
  await page.locator('#chips [data-group="ready"]').click();
  const before = await listAndCounts(page);
  const index = await page.evaluate(() => window.VizzerTestDriver.data().nodes.findIndex(n => n.id === "story:external-mid"));
  expect(index).toBeGreaterThanOrEqual(0);
  await page.evaluate(i => window.VizzerTestDriver.open(i), index);
  return before;
}

test("marks_name_and_open_the_hidden_story", async ({ page }) => {
  await hideReadyAndOpenDependent(page);
  const mark = page.getByRole("button", { name: "Open related story: Focus target" });
  await expect(mark).toBeVisible();
  await mark.focus();
  await expect(mark).toBeFocused();
  await expect(page.locator("#tip")).toHaveText("Focus target");
  await page.keyboard.press("Enter");
  await expect(page.locator("#dossieridentity")).toContainText("Focus target");
  // The mark is gone; the keyboard stays on the map.
  await expect(page.locator("canvas:focus")).toHaveCount(1);
});

test("a_filtered_story_stays_out_of_the_list_and_counts", async ({ page }) => {
  const before = await hideReadyAndOpenDependent(page);
  await expect(page.getByRole("button", { name: "Open related story: Focus target" })).toBeVisible();
  expect(await listAndCounts(page)).toEqual(before);
});

const indexOf = (page: Page, id: string) =>
  page.evaluate((id) => window.VizzerTestDriver.data().nodes.findIndex((n) => n.id === id), id);

// The sample project has few links: give one story links to many others.
async function linkedToMany(page: Page, count: number) {
  await page.goto("/constellation.html");
  const from = await indexOf(page, "story:external-mid");
  const pairs = await page.evaluate(({ from, count }) => window.VizzerTestDriver.data().nodes
    .map((_, i) => [from, i]).filter(([, i]) => i !== from).slice(-count), { from, count });
  await page.route("**/constellation.html", async (route) => {
    const body = await (await route.fetch()).text();
    expect(body).toMatch(/"edges": ?\[/);
    await route.fulfill({ contentType: "text/html", body: body.replace(/"edges": ?\[/, (found) => found + JSON.stringify(pairs).slice(1, -1) + ",") });
  });
  await page.goto("/constellation.html");
  return from;
}
const openStory = (page: Page, index: number) => page.evaluate((i) => window.VizzerTestDriver.open(i), index);
const grouped = (page: Page) => page.getByRole("button", { name: /^\d+ related stories: / }).first();
const linkList = (page: Page) => page.locator("[data-selected-link-list]");

test("a_mark_for_several_opens_their_list_in_the_panel", async ({ page }) => {
  const from = await linkedToMany(page, 300);
  await openStory(page, from);
  // A pointer resting on the map does not take the name away.
  await page.mouse.move(500, 600);
  const mark = grouped(page);
  const several = Number(await mark.textContent());
  await mark.focus();
  // The name shows for the keyboard too, not only under the pointer.
  await expect(page.locator("#tip")).toBeVisible();
  await expect(page.locator("#tip")).toContainText("more");
  await page.waitForTimeout(400);
  await expect(page.locator("#tip")).toContainText("more");
  await page.keyboard.press("Enter");
  await expect(linkList(page).getByRole("button")).toHaveCount(several);
  await expect(page.locator("#tip")).toBeHidden();
  const first = linkList(page).getByRole("button").first();
  await expect(first).toBeFocused();
  const title = (await first.textContent())!;
  await page.keyboard.press("Enter");
  await expect(page.locator("#dossieridentity")).toContainText(title);
  await expect(linkList(page)).toHaveCount(0);
  await expect(page.locator("canvas:focus")).toHaveCount(1);
  // Closing the panel ends a list as well.
  await openStory(page, from);
  await grouped(page).press("Enter");
  await expect(linkList(page)).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".selected-link-mark")).toHaveCount(0);
  await openStory(page, from);
  await expect(linkList(page)).toHaveCount(0);
});

test("on_a_phone_a_mark_brings_the_panel_back_with_its_list", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const from = await linkedToMany(page, 300);
  await openStory(page, from);
  await expect(page.locator(".selected-link-mark:visible")).toHaveCount(0);
  await page.evaluate(() => document.getElementById("dossier")!.classList.remove("open"));
  await grouped(page).press("Enter");
  await expect(page.locator("#dossier")).toHaveClass(/open/);
  await expect(linkList(page).getByRole("button").first()).toBeFocused();
});

test("opening_a_story_with_many_links_stays_fast", async ({ page }) => {
  const from = await linkedToMany(page, 300);
  const other = await indexOf(page, "story:focus-target");
  const times = await page.evaluate(async ({ from, other }) => {
    const taken: number[] = [];
    for (let turn = 0; turn < 7; turn++) {
      window.VizzerTestDriver.open(other);
      await new Promise((done) => setTimeout(done, 120));
      const start = performance.now();
      window.VizzerTestDriver.open(from);
      await new Promise((done) => requestAnimationFrame(() => done(null)));
      taken.push(performance.now() - start);
    }
    return taken.sort((a, b) => a - b);
  }, { from, other });
  test.info().annotations.push({ type: "ms", description: times.map((ms) => ms.toFixed(0)).join(" ") });
  console.log("open ms", times.map((ms) => ms.toFixed(0)).join(" "));
  expect(times[3]).toBeLessThan(60);
});

test("another_story_ends_the_list_behind_another_view_too", async ({ page }) => {
  const from = await linkedToMany(page, 300);
  for (const leave of [() => openStory(page, from ? 0 : 1), () => page.keyboard.press("Escape")]) {
    await openStory(page, from);
    await grouped(page).press("Enter");
    await expect(linkList(page)).toHaveCount(1);
    await page.evaluate(() => { location.hash = "#dashboard"; });
    await expect(page.locator("#cv")).toBeHidden();
    await leave();
    await page.waitForTimeout(100);
    await openStory(page, from);
    await expect(page.locator("#dossier")).toHaveClass(/open/);
    await expect(linkList(page)).toHaveCount(0);
    await page.evaluate(() => { location.hash = "#constellation"; });
    await expect(page.locator("#cv")).toBeVisible();
  }
});
