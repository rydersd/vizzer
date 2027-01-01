import { expect, test, type Page } from "@playwright/test";

// Story: product-spec/stories/header-counters-and-folded-filters.md
declare const DATA: { nodes: { id: string; st?: string; role?: string; foundation?: boolean; tr?: number[]; oq?: number[] }[]; testReviews: { state: string }[] };

const names = ["Questions", "Tests", "In review"];
const counter = (page: Page, name: string) => page.locator("#counters").getByRole("button", { name: new RegExp(`^${name}`) });
const open = async (page: Page, width = 1440, height = 900) => {
  await page.setViewportSize({ width, height });
  await page.goto("/map-top.html");
  await expect(page.locator("#counters")).toBeVisible();
};

for (const width of [761, 800, 841, 1000, 1280, 1440, 1920]) {
  test(`the header is one row at ${width} px`, async ({ page }) => {
    await open(page, width);
    const header = await page.locator("#top").evaluate((top) => {
      const shown = [...top.children].filter((part) => (part as HTMLElement).offsetParent !== null || part.getClientRects().length)
        .map((part) => ({ id: part.id, ...part.getBoundingClientRect().toJSON() })).filter((part) => part.width > 0);
      return { height: top.getBoundingClientRect().height, scrolls: top.scrollWidth > top.clientWidth, right: innerWidth, shown };
    });
    expect(header.height).toBeLessThanOrEqual(56);
    expect(header.scrolls).toBe(false);
    for (const [at, part] of header.shown.entries()) {
      expect(part.right, part.id).toBeLessThanOrEqual(header.right);
      if (at) expect(part.left, `${part.id} after ${header.shown[at - 1].id}`).toBeGreaterThanOrEqual(header.shown[at - 1].right);
    }
    expect(header.shown.map((part) => part.id)).toEqual(["title", ...(width > 840 ? ["meter"] : []), "counters", "filtermenu", "schemechoice", "lookmenu", "viewmenu", "exportmenu"]);
  });
}

test("each counter counts its waiting work and lists exactly those stories", async ({ page }) => {
  await open(page);
  const waiting = await page.evaluate(() => {
    const stories = DATA.nodes.filter((node) => !node.foundation && (node.role || "delivery") === "delivery"), ids = (list: typeof stories) => list.map((node) => node.id).sort();
    return {
      questions: stories.reduce((sum, node) => sum + (node.oq || []).length, 0),
      Questions: ids(stories.filter((node) => (node.oq || []).length)),
      Tests: ids(stories.filter((node) => node.tr?.length && !["finished", "invalidated", "cancelled"].includes(DATA.testReviews[node.tr.at(-1)!].state))),
      "In review": ids(stories.filter((node) => node.st === "in-review" || node.st === "in review" || node.st === "review")),
    };
  });
  const listed = () => page.locator("#rail .railstory").evaluateAll((rows) => rows.filter((row) => (row as HTMLElement).offsetParent).map((row) => (row as HTMLElement).dataset.storyId!).sort());
  const before = await listed();
  const lists: Record<string, string[]> = {};
  for (const name of names) {
    const number = Number((await counter(page, name).textContent())!.match(/\d+/)![0]);
    await expect(counter(page, name)).toHaveAttribute("aria-pressed", "false");
    await counter(page, name).click();
    await expect(counter(page, name)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("html")).toHaveClass(/question-focus/);
    lists[name] = await listed();
    expect(lists[name].length, name).toBeGreaterThan(0);
    if (name === "Questions") expect(number).toBe(waiting.questions); else expect(number, name).toBe(lists[name].length);
    await counter(page, name).click();
    await expect(page.locator("html")).not.toHaveClass(/question-focus/);
    expect(await listed(), `the list after ${name}`).toEqual(before);
  }
  expect(lists.Questions).toEqual(waiting.Questions);
  expect(lists.Tests).toEqual(waiting.Tests);
  for (const id of waiting["In review"]) expect(lists["In review"]).toContain(id);
  await counter(page, "Tests").click();
  await counter(page, "Questions").click();
  expect(await listed()).toEqual([...new Set([...lists.Tests, ...lists.Questions])].sort());
  await expect(counter(page, "Questions")).toHaveAccessibleName(/Stop bringing owner questions forward/);
  await counter(page, "Questions").click();
  expect(await listed()).toEqual(lists.Tests);
});

test("a group folded in a counter's list does not fold the usual list", async ({ page }) => {
  await open(page);
  const states = () => page.locator("#rail details[data-rail-id]").evaluateAll((all) => all.map((one) => `${(one as HTMLElement).dataset.railId} ${(one as HTMLDetailsElement).open}`));
  const before = await states();
  await counter(page, "Questions").click();
  await expect(page.locator("#rail details[data-rail-id]:not([open])")).toHaveCount(0);
  await page.locator("#rail details[data-rail-id] > summary").first().click({ position: { x: 14, y: 14 } });
  const fold = page.locator("#rail details[data-rail-id]").first();
  await expect(fold).not.toHaveAttribute("open");
  // Drawn again with the counter still on, it stays folded.
  await page.locator("#searchinput").fill("full");
  await page.locator("#searchinput").fill("");
  await expect(fold).not.toHaveAttribute("open");
  await counter(page, "Questions").click();
  await expect.poll(states).toEqual(before);
});

test("a counter that goes quiet hands the focus to Filters", async ({ page }) => {
  await open(page);
  await counter(page, "Tests").click();
  await page.locator("#filtermenu > summary").click();
  for (const chip of await page.locator("#chips [data-group]").all()) await chip.click();
  await expect(counter(page, "Tests")).toBeEnabled();
  await counter(page, "Tests").focus();
  await page.keyboard.press("Enter");
  await expect(counter(page, "Tests")).toBeDisabled();
  await expect(page.locator("#filtermenu > summary")).toBeFocused();
});

test("progress keeps its spoken name and figures", async ({ page }) => {
  await open(page, 1000);
  const bar = page.locator("#meterbar");
  await expect(bar).toBeVisible();
  await expect(bar).toHaveRole("progressbar");
  await expect(bar).toHaveAccessibleName(/^Delivery progress: \d+%$/);
  await expect(bar).toHaveAttribute("aria-valuenow", /^\d+$/);
  await expect(bar).toHaveAttribute("title", /\d+% complete · \d+\/\d+ delivery shipped/);
});

test("the filters are folded, work as before and can all be put back", async ({ page }) => {
  await open(page);
  const filters = page.locator("#filtermenu > summary"), panel = page.locator("#chips");
  await expect(panel).toBeHidden();
  const map = await page.locator("#cv").boundingBox();
  await filters.click();
  await expect(panel).toBeVisible();
  expect(await page.locator("#cv").boundingBox()).toEqual(map);
  await panel.locator('[data-group="shipped"]').click();
  await expect(panel).toBeVisible();
  await expect(filters).toContainText("1");
  await panel.getByRole("button", { name: "Put all filters back" }).click();
  await expect(panel.locator('[data-group="shipped"]')).toHaveAttribute("aria-pressed", "true");
  await expect(filters).not.toContainText("1");
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(filters).toBeFocused();
});

test("theme, text size and background are in one menu", async ({ page }) => {
  await open(page);
  await expect(page.locator("#sidebartype")).toBeHidden();
  await page.locator("#lookmenu > summary").click();
  await expect(page.locator("#filtermenu")).not.toHaveAttribute("open");
  for (const part of ["#themepick", "#sidebartype", "#background-open"]) await expect(page.locator(part)).toBeVisible();
  await page.locator("#filtermenu > summary").click();
  await expect(page.locator("#lookmenu")).not.toHaveAttribute("open");
  await page.mouse.click(720, 700);
  await expect(page.locator("#filtermenu")).not.toHaveAttribute("open");
  // Background is a panel of its own; opening a menu puts it away.
  await page.locator("#lookmenu > summary").click();
  await page.locator("#background-open").click();
  await expect(page.locator("#background-panel")).toBeVisible();
  await expect(page.locator("#lookmenu")).not.toHaveAttribute("open");
  await page.locator("#filtermenu > summary").click();
  await expect(page.locator("#background-panel")).toBeHidden();
});

for (const width of [761, 1000, 1280]) {
  test(`every menu opens inside the window at ${width} px`, async ({ page }) => {
    await open(page, width);
    for (const menu of ["#filtermenu", "#lookmenu", "#viewmenu", "#exportmenu"]) {
      await page.locator(`${menu} > summary`).click();
      const panel = (await page.locator(`${menu} > div`).boundingBox())!;
      expect(panel.x, menu).toBeGreaterThanOrEqual(0);
      expect(panel.x + panel.width, menu).toBeLessThanOrEqual(width);
      expect(panel.y, menu).toBeGreaterThanOrEqual((await page.locator(menu).boundingBox())!.y);
    }
  });
}

test("a phone-sized header has two rows that can be reached", async ({ page }) => {
  await open(page, 390, 844);
  const rows = await page.locator("#top").evaluate((top) => ({ height: top.getBoundingClientRect().height, page: document.documentElement.scrollWidth,
    small: [...top.querySelectorAll("button, summary")].filter((part) => part.getClientRects().length && part.getBoundingClientRect().height < 32).map((part) => part.textContent) }));
  expect(rows.height).toBeLessThanOrEqual(96);
  expect(rows.page).toBeLessThanOrEqual(390);
  expect(rows.small).toEqual([]);
  await page.locator("#filtermenu > summary").click();
  const panel = (await page.locator("#chips").boundingBox())!;
  expect(panel.x).toBeGreaterThanOrEqual(0);
  expect(panel.x + panel.width).toBeLessThanOrEqual(390);
});

test("the_look_button_names_the_theme", async ({ page }) => {
  await open(page);
  const button = page.locator("#lookbutton");
  await expect(button.locator(".lookname")).toHaveText("Standard");
  await button.click();
  await page.locator("#themechoice").selectOption("rez");
  await expect(button.locator(".lookname")).toHaveText("Rez");
  await expect(button).toContainText("Look: Rez"); // what is read aloud
  // A long name ends in dots and pushes nothing out of the bar.
  await button.locator(".lookname").evaluate((name) => { name.textContent = "A theme with a remarkably long name"; });
  expect(await button.locator(".lookname").evaluate((name) => name.scrollWidth > name.clientWidth)).toBe(true);
  expect(await page.locator("#top").evaluate((top) => top.scrollWidth <= top.clientWidth)).toBe(true);
  expect(await page.locator("#title small").evaluate((version) => getComputedStyle(version).fontSize)).toBe("9px");
});

test("light_dark_and_system_are_a_control_of_their_own", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await open(page);
  const scheme = page.getByRole("group", { name: "Light or dark" });
  const ground = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  await expect(scheme.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "true");
  const light = await ground();
  await scheme.getByRole("button", { name: "Dark" }).click(); // no menu to open first
  const dark = await ground();
  expect(dark).not.toBe(light);
  await page.reload();
  expect(await ground()).toBe(dark);
  await scheme.getByRole("button", { name: "System" }).click();
  expect(await ground()).toBe(light);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await ground()).toBe(dark);
  // No menu mixes it with the themes or the views, and a theme with one version says so.
  await page.locator("#lookbutton").click();
  expect(await page.locator("#themechoice option").allTextContents()).not.toEqual(expect.arrayContaining(["Light"]));
  await expect(page.locator("#lookmenu #schemechoice, #viewmenu #schemechoice")).toHaveCount(0);
  await page.locator("#themechoice").selectOption("rez");
  await expect(scheme.getByRole("button", { name: "Light" })).toBeDisabled();
  await expect(scheme.getByRole("button", { name: "Light" })).toHaveAccessibleDescription("Rez has one version only");
  await scheme.getByRole("button", { name: "Light" }).focus();
  await expect(scheme.getByRole("button", { name: "Light" })).toBeFocused();
});
