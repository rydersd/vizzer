import { expect, test, type Page } from "@playwright/test";

// Story: product-spec/stories/header-counters-and-folded-filters.md
declare const DATA: { nodes: { id: string; tr?: number[]; oq?: number[] }[]; testReviews: { state: string }[] };

const names = ["Questions", "Tests", "In review"];
const counter = (page: Page, name: string) => page.locator("#counters").getByRole("button", { name: new RegExp(`^${name}`) });
const open = async (page: Page, width = 1440, height = 900) => {
  await page.setViewportSize({ width, height });
  await page.goto("/map-top.html");
  await expect(page.locator("#counters")).toBeVisible();
};

for (const width of [800, 1000, 1280, 1440, 1920]) {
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
    expect(header.shown.map((part) => part.id)).toEqual(["title", "meter", "counters", "filtermenu", "lookmenu", "viewmenu", "exportmenu"]);
  });
}

test("each counter counts its waiting work and lists it", async ({ page }) => {
  await open(page);
  const expected = await page.evaluate(() => ({
    questions: DATA.nodes.reduce((sum, node) => sum + (node.oq || []).length, 0),
    tests: DATA.nodes.filter((node) => node.tr?.length && !["finished", "invalidated", "cancelled"].includes(DATA.testReviews[node.tr.at(-1)!].state)).length,
  }));
  expect(expected.tests).toBeGreaterThan(0);
  await expect(counter(page, "Questions")).toContainText(String(expected.questions));
  await expect(counter(page, "Tests")).toContainText(String(expected.tests));
  for (const name of names) await expect(counter(page, name)).toHaveAttribute("aria-pressed", "false");
  await counter(page, "Tests").click();
  await expect(counter(page, "Tests")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#searchcount")).toContainText(String(expected.tests));
  await expect(page.locator("html")).toHaveClass(/question-focus/);
  await counter(page, "Tests").click();
  await expect(page.locator("html")).not.toHaveClass(/question-focus/);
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
});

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
