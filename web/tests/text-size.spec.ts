import { expect, test, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";

// Story: product-spec/stories/text-size-everywhere.md
declare const DATA: { nodes: { id: string }[] };
declare const C: { type: number };
declare function openNode(index: number): void;
declare function hullLabelFont(): string;
declare function openStoryReader(id: string, opener: HTMLElement): void;

/** Every size of text on show, by where it is. Marks scaled by hand (icons in em) come along. */
const sizes = (page: Page, area: string) => page.locator(area).evaluate((root) => {
  const found: Record<string, number> = {};
  for (const node of root.querySelectorAll<HTMLElement>("*")) {
    const own = [...node.childNodes].some((child) => child.nodeType === 3 && child.textContent!.trim());
    if (!own || !node.getClientRects().length || node.closest("#sidebartype")) continue;
    const name = `${node.tagName.toLowerCase()}#${node.id}.${node.className}`;
    found[name] = parseFloat(getComputedStyle(node).fontSize);
  }
  return found;
});

async function grown(page: Page, area: string) {
  const size = (index: number) => page.locator("#sidebartype button").nth(index).evaluate((button) => (button as HTMLElement).click());
  await size(0);
  const small = await sizes(page, area);
  await size(2);
  const large = await sizes(page, area);
  expect(Object.keys(small).length, area).toBeGreaterThan(0);
  const stuck = Object.keys(small).filter((name) => name in large && Math.abs(large[name] / small[name] - 16 / 12) > 0.02);
  expect(stuck, `${area}: text that ignores the size`).toEqual([]);
}

test("every_area_of_the_map_page_follows_the_size", async ({ page }) => {
  await openDeterministicConstellation(page, "/map-panel.html", "light");
  await page.evaluate(() => openNode(DATA.nodes.findIndex((node) => node.id === "story:full-03")));
  for (const area of ["#dossier", "#rail", "#top"]) await grown(page, area);
  for (const view of ["dashboard", "velocity", "journeys", "roadmap", "structure", "features", "completion", "workstreams", "reviews", "ledgers"]) {
    await page.locator(`#viewmenu a[data-view="${view}"]`).evaluate((link) => (link as HTMLElement).click());
    await grown(page, "#viewpanel");
  }
  expect(await page.evaluate(() => [C.type, hullLabelFont().match(/[\d.]+px/)![0]])).toEqual([16 / 12, "14.67px"]);
});

test("the_story_reader_follows_the_size", async ({ page }) => {
  await openDeterministicConstellation(page, "/map-panel.html", "light");
  await page.route("**/api/question-story/**", (route) => route.fulfill({ json: { path: "docs/a.md", markdown: "---\nstatus: ready\n---\n# Title\n\nWords and `code`.\n\n- one\n" } }));
  await page.evaluate(() => openStoryReader("story:full-03", document.body));
  await expect(page.locator(".storyreadertitle")).toHaveText("Title");
  await grown(page, ".storyreader");
});

test("the_size_is_kept_and_other_pages_follow_it", async ({ context }) => {
  const page = await context.newPage(), other = await context.newPage();
  await openDeterministicConstellation(page, "/map-panel.html", "light");
  await other.goto("/release-guide.html");
  const body = () => other.locator("body").evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  const before = await body();
  await page.locator("#lookmenu > summary").click();
  await page.locator("#sidebartype button").nth(2).click();
  await expect.poll(body).toBeCloseTo(before * 16 / 12, 1);
  await page.reload();
  await expect(page.locator("#sidebartype button").nth(2)).toHaveAttribute("aria-pressed", "true");
  await other.reload();
  expect(await body()).toBeCloseTo(before * 16 / 12, 1);
});
