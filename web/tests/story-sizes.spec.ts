import { expect, test, type Page } from "@playwright/test";

// Story: product-spec/stories/story-sizes.md
const weights = [0.7, 1, 1.4, 2, 2.8];
type Entry = { state: string; size: number | null; source: string; effort: number | null; complexity: number | null; risk: number | null; reason: string; open: string[]; stale: boolean };
const known = (size: number, source = "written"): Entry => ({ state: "known", size, source, effort: source === "written" ? null : 3, complexity: source === "written" ? null : 4, risk: source === "written" ? null : 5, reason: source === "written" ? "" : "Several pieces fit together.", open: [], stale: false });
const cannotTell: Entry = { state: "cannot-tell", size: null, source: "estimated", effort: null, complexity: null, risk: null, reason: "The scope is unclear.", open: ["Which people?", "What output?"], stale: false };

declare const VizzerTestDriver: { open(index: number): void; scope: { P: { x: number; y: number; s: number; on: boolean }[] } };
declare global { interface Window { sizeArcs: { index: number; radius: number; scale: number; start: number; end: number; dash: number[] }[] } }

async function fixture(page: Page, hasSizes: boolean) {
  await page.addInitScript(() => {
    window.sizeArcs = [];
    const original = CanvasRenderingContext2D.prototype.arc;
    CanvasRenderingContext2D.prototype.arc = function (x, y, radius, start, end, counterclockwise) {
      if (this.canvas.id === "cv" && typeof VizzerTestDriver !== "undefined") {
        const points = VizzerTestDriver.scope.P;
        const index = points.findIndex(point => Math.abs(point.x - x) < 0.001 && Math.abs(point.y - y) < 0.001 && point.on);
        if (index >= 0) {
          window.sizeArcs.push({ index, radius, scale: points[index]!.s, start, end, dash: this.getLineDash() });
          if (window.sizeArcs.length > 15000) window.sizeArcs.splice(0, 5000);
        }
      }
      return original.call(this, x, y, radius, start, end, counterclockwise);
    };
  });
  await page.route("**/constellation.html", async route => {
    const response = await route.fetch();
    let replaced = false;
    const body = (await response.text()).replace(/^const DATA=(\{.*\});$/m, (_line, json) => {
      replaced = true;
      const data = JSON.parse(json);
      const original = data.nodes.find((node: { foundation?: boolean }) => !node.foundation);
      const caps = Object.keys(data.caps);
      if (caps.length < 2) throw new Error("fixture needs two clusters");
      const entries = [known(1), known(2), known(3), known(4), known(5), null,
        known(1), known(2), known(3, "estimated"), { ...known(4, "estimated"), stale: true }, known(5), cannotTell, null];
      data.nodes = entries.map((size, index) => ({ ...original, id: `story:size-${index}`, t: `Story ${index}`, q: `story ${index}`, c: caps[index < 6 ? 0 : 1], e: "", ek: "", group: "", facets: {}, g: index === 12 ? "shipped" : "active", st: index === 12 ? "shipped" : "active", role: "delivery", foundation: false, oq: [], aw: [], size: hasSizes ? size : null, w: hasSizes ? weights[(size?.size || 3) - 1] : 1 }));
      data.hasSizes = hasSizes;
      data.edges = []; data.work = []; data.groups = []; data.areas = [];
      return `const DATA=${JSON.stringify(data).replaceAll("</", "<\\/")};`;
    });
    if (!replaced) throw new Error("page data was not found");
    await route.fulfill({ response, body });
  });
  await page.goto("/constellation.html");
  await expect(page.locator("#boot")).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.sizeArcs.length)).toBeGreaterThan(0);
}

test("bigger_stories_are_drawn_bigger_in_every_cluster", async ({ page }) => {
  await fixture(page, true);
  await page.locator("#filtermenu summary").click();
  await expect(page.getByRole("button", { name: "size: story size" })).toHaveAttribute("aria-pressed", "true");
  const arcs = await page.evaluate(() => window.sizeArcs);
  for (const first of [0, 6]) {
    for (let step = 0; step < 5; step++) {
      // Active stories draw their circle at the projected scale times the supplied weight.
      expect(arcs.some(arc => arc.index === first + step && arc.start === 0 && arc.end === 7 && Math.abs(arc.radius / arc.scale - weights[step]!) < 0.01), `cluster ${first}, size ${step + 1}`).toBe(true);
    }
  }
  await page.getByRole("button", { name: "may need splitting (2)" }).click();
  await expect(page.getByRole("button", { name: "may need splitting (2)" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#searchcount")).toContainText("2 items");
  await page.getByRole("button", { name: "Put all filters back" }).click();
  await expect(page.getByRole("button", { name: "may need splitting (2)" })).toHaveAttribute("aria-pressed", "false");
});

test("a_missing_size_is_marked_only_once_a_project_has_sizes", async ({ page }) => {
  await fixture(page, true);
  const marked = await page.evaluate(() => window.sizeArcs.filter(arc => Math.abs(arc.start - Math.PI * .15) < 0.001 && Math.abs(arc.end - Math.PI * .85) < 0.001 && arc.dash.join() === "2,2").map(arc => arc.index));
  // The finished story, number 12, has no size either, but nothing is missing there.
  expect(new Set(marked)).toEqual(new Set([5, 11]));
  await page.locator("#filtermenu summary").click();
  await expect(page.getByText("Short dashed arc: size not recorded")).toBeVisible();
  await page.unrouteAll({ behavior: "wait" });
  await fixture(page, false);
  const absent = await page.evaluate(() => window.sizeArcs.filter(arc => Math.abs(arc.start - Math.PI * .15) < 0.001 && Math.abs(arc.end - Math.PI * .85) < 0.001));
  expect(absent).toHaveLength(0);
  await page.locator("#filtermenu summary").click();
  await expect(page.getByText("sizes not recorded", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "size: recent activity" })).toHaveAttribute("aria-pressed", "true");
});

test("the_details_say_where_a_size_comes_from", async ({ page }) => {
  await fixture(page, true);
  const panel = page.locator("#dossier");
  await page.evaluate(() => VizzerTestDriver.open(0));
  await expect(panel).toContainText("1 tiny");
  await expect(panel).toContainText("written in the story");
  await page.evaluate(() => VizzerTestDriver.open(8));
  await expect(panel).toContainText("3 medium");
  await expect(panel).toContainText("estimated by a model");
  await expect(panel).toContainText("effort");
  await expect(panel).toContainText("complexity");
  await expect(panel).toContainText("risk");
  await expect(panel).toContainText("Several pieces fit together.");
  await page.evaluate(() => VizzerTestDriver.open(9));
  await expect(panel).toContainText("out of date: the story changed since");
  await page.evaluate(() => VizzerTestDriver.open(11));
  await expect(panel).toContainText("Size can't be estimated yet. Still open:");
  await expect(panel).toContainText("Which people?");
  await expect(panel).toContainText("What output?");
  await page.evaluate(() => VizzerTestDriver.open(5));
  await expect(panel).toContainText("Size not estimated yet");
  await page.evaluate(() => VizzerTestDriver.open(4));
  await expect(panel).toContainText("5 very large");
  await expect(panel).toContainText("May need splitting");
});
