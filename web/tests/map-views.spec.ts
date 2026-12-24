import { expect, test, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";

// Story: product-spec/stories/react-migration-constellation.md
test.use({ actionTimeout: 4_000 });

// Every behaviour runs on the page before the migration and on today's page.
const PAGES = { before: "/legacy/map-full.html", now: "/map-full.html" } as const;
export const REACT_VIEWS = [
  "dashboard", "velocity", "roadmap", "structure", "features", "completion", "workstreams", "ledgers",
] as const;

declare const DATA: { nodes: { t: string; oq?: unknown[] }[]; work: { n: number; agent: string }[]; workstreams: { workstreams: { title: string }[] } };
declare function switchView(view: string): void;
declare function renderCurrentView(): void;

const panel = (page: Page) => page.locator("#viewpanel");
const show = (page: Page, view: string) => page.evaluate((next) => switchView(next), view);

/** The panel as plain text: tags, attributes and words, without how it was made. */
const outline = (page: Page) => panel(page).evaluate((root) => {
  const lines: string[] = [];
  const walk = (node: Element, depth: number) => {
    const attributes = node.getAttributeNames().filter((name) => !["style", "selected"].includes(name)).sort()
      .map((name) => `${name}=${node.getAttribute(name)}`);
    if (node instanceof HTMLElement && node.style.cssText) attributes.push(`style=${node.style.cssText}`);
    if (node instanceof HTMLOptionElement && node.selected) attributes.push("chosen");
    lines.push(`${"  ".repeat(depth)}<${node.tagName.toLowerCase()} ${attributes.join(" ")}>`);
    let words = "";
    const flush = () => { if (words.trim()) lines.push(`${"  ".repeat(depth + 1)}${words.trim()}`); words = ""; };
    for (const child of node.childNodes) {
      if (child instanceof Element) { flush(); walk(child, depth + 1); } else if (child.nodeType === 3) words += child.textContent;
    }
    flush();
  };
  for (const child of root.children) walk(child, 0);
  return lines.join("\n");
});

test("every_migrated_view_keeps_its_content", async ({ context }) => {
  const [before, now] = [await context.newPage(), await context.newPage()];
  await openDeterministicConstellation(before, PAGES.before, "light");
  await openDeterministicConstellation(now, PAGES.now, "light");
  for (const view of REACT_VIEWS) {
    await show(before, view);
    await show(now, view);
    const expected = await outline(before);
    expect(expected.split("\n").length, `${view} has something to compare`).toBeGreaterThan(12);
    expect.soft(await outline(now), view).toBe(expected);
  }
  // One release only, then every release but nothing found.
  for (const page of [before, now]) await page.locator("#chips .seg button").nth(1).evaluate((button) => (button as HTMLElement).click());
  for (const view of REACT_VIEWS) {
    await show(before, view);
    await show(now, view);
    expect.soft(await outline(now), `${view}, one release off`).toBe(await outline(before));
  }
  for (const page of [before, now]) await page.locator("#searchinput").fill("no such words anywhere");
  for (const view of REACT_VIEWS) {
    await show(before, view);
    await show(now, view);
    expect.soft(await outline(now), `${view}, nothing found`).toBe(await outline(before));
  }
});

test("migrated_views_are_drawn_by_react", async ({ page }) => {
  await openDeterministicConstellation(page, PAGES.now, "light");
  for (const view of REACT_VIEWS) {
    await show(page, view);
    expect.soft(await panel(page).evaluate((root) =>
      root.firstElementChild !== null && Object.keys(root.firstElementChild).some((key) => key.startsWith("__reactFiber$"))), view).toBe(true);
  }
  const source = await page.content();
  for (const name of ["renderDashboard", "renderVelocityView", "renderRoadmap", "renderStructure", "renderFeatures",
    "renderCompletion", "renderWorkstreams", "renderLedgers"]) {
    expect.soft(source.includes(`function ${name}(`), `${name} is gone`).toBe(false);
  }
});

for (const [name, path] of Object.entries(PAGES)) {
  test.describe(name, () => {
    test.beforeEach(async ({ page }) => openDeterministicConstellation(page, path, "light"));

    test("a_card_opens_its_story", async ({ page }) => {
      for (const view of ["dashboard", "roadmap", "structure", "features", "workstreams", "ledgers"]) {
        await show(page, view);
        const card = panel(page).locator("[data-view-node]").last();
        const index = Number(await card.getAttribute("data-view-node"));
        await card.evaluate((element) => (element as HTMLElement).click());
        await expect(page.locator("html"), view).toHaveClass(/dossier-open/);
        await expect(page.locator("#dossierhead"), view).toContainText(await page.evaluate((at) => DATA.nodes[at].t, index));
      }
    });

    test("a_card_opens_its_story_at_the_top", async ({ page }) => {
      await page.setViewportSize({ width: 1200, height: 420 });
      await show(page, "roadmap");
      const cards = panel(page).locator("[data-view-node]");
      const open = (at: number) => cards.nth(at).evaluate((element) => (element as HTMLElement).click());
      const body = page.locator("#dbody");
      await open(0);
      await body.evaluate((element) => { element.scrollTop = 60; });
      expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      await open(1);
      expect(await body.evaluate((element) => element.scrollTop)).toBe(0);
    });

    test("roadmap_filters_narrow_and_are_kept_in_the_address", async ({ page }) => {
      await page.evaluate(() => { location.hash = "#roadmap"; });
      const cards = panel(page).locator(".viewcard");
      const all = await cards.count();
      await panel(page).getByLabel("Capability").selectOption("capability:colour");
      const colour = await cards.count();
      expect(colour).toBeGreaterThan(0);
      expect(colour).toBeLessThan(all);
      await panel(page).getByLabel("Column").selectOption("R1");
      await expect(panel(page).locator(".viewcolumn")).toHaveCount(1);
      expect(await cards.count()).toBeLessThan(colour);
      await panel(page).getByLabel("Order").selectOption("modified");
      await expect(cards.first()).toContainText("modified ");
      expect(await page.evaluate(() => location.hash)).toBe("#roadmap?column=R1&capability=capability%3Acolour&order=modified");
      await panel(page).getByRole("button", { name: "Clear" }).click();
      await expect(cards).toHaveCount(all);
      expect(await page.evaluate(() => location.hash)).toBe("#roadmap");
      await expect(panel(page).getByLabel("Capability")).toHaveValue("");
    });

    test("roadmap_reopens_as_the_address_says", async ({ page }) => {
      await page.goto(`${path}#roadmap?column=R2&order=dependency`);
      await page.reload();
      await expect(panel(page).getByLabel("Column")).toHaveValue("R2");
      await expect(panel(page).getByLabel("Order")).toHaveValue("dependency");
      await expect(panel(page).locator(".viewcolumn")).toHaveCount(1);
    });

    test("roadmap_filters_stay_when_you_leave_and_come_back", async ({ page }) => {
      await page.evaluate(() => { location.hash = "#roadmap"; });
      await panel(page).getByLabel("Column").selectOption("R1");
      await page.evaluate(() => { location.hash = "#features"; });
      await expect(panel(page).locator("h1")).toHaveText("Features");
      await page.evaluate(() => { location.hash = "#roadmap"; });
      await expect(panel(page).getByLabel("Column")).toHaveValue("R1");
      await expect(panel(page).locator(".viewcolumn")).toHaveCount(1);
    });

    test("changing_a_filter_keeps_the_view_in_place", async ({ page }) => {
      await page.evaluate(() => { location.hash = "#roadmap"; });
      const column = panel(page).getByLabel("Column");
      await column.focus();
      await column.selectOption("R1");
      if (name === "now") await expect(column).toBeFocused(); // the old page rebuilt itself and lost the focus
      await column.evaluate((select) => { (select as HTMLElement).dataset.same = "yes"; });
      await page.locator("#searchinput").fill("full");
      expect(await column.getAttribute("data-same")).toBe(name === "now" ? "yes" : null);
    });

    test("completion_figures_filter_the_project", async ({ page }) => {
      await show(page, "completion");
      const shipped = panel(page).locator('[data-view-group="shipped"]').first();
      const count = Number(await shipped.locator("strong").innerText());
      await shipped.click();
      await show(page, "features");
      const ids = await panel(page).locator(".viewcard").evaluateAll((cards) => cards.map((card) => (card as HTMLElement).dataset.viewNode));
      expect(new Set(ids).size).toBe(count);
      await expect(panel(page).locator(".viewcard").first()).toContainText("shipped");
    });

    test("answers_required_shows_only_stories_with_questions", async ({ page }) => {
      await show(page, "completion");
      await panel(page).locator("[data-question-metric]").click();
      await show(page, "roadmap");
      await expect(panel(page).locator(".viewcard").first()).toBeVisible();
      expect(await panel(page).locator(".viewcard:not(.blocked)").count()).toBe(0);
    });

    test("search_redraws_the_open_view_and_opens_the_tree", async ({ page }) => {
      await show(page, "structure");
      const cards = panel(page).locator(".viewcard");
      const all = await cards.count();
      await page.locator("#searchinput").fill("story:full-03");
      await expect(cards).toHaveCount(1);
      expect(await panel(page).locator("details.structuregroup:not([open])").count()).toBe(0);
      await page.locator("#searchinput").fill("");
      await expect(cards).toHaveCount(all);
    });

    test("read_contract_asks_the_server_and_says_what_happened", async ({ page }) => {
      const asked: string[] = [];
      let answer = 500;
      await page.route("**/api/open/**", (route) => {
        asked.push(`${route.request().method()} ${decodeURIComponent(new URL(route.request().url()).pathname)}`);
        return route.fulfill({ status: answer, body: "{}" });
      });
      await show(page, "structure");
      const contract = panel(page).locator('[data-open-group="capability:colour"]');
      // The live-work box can float over the button, so press it directly.
      const press = () => contract.evaluate((button) => (button as HTMLElement).click());
      await press();
      await expect(contract).toHaveText("could not open");
      await expect(contract).toBeEnabled();
      answer = 200;
      await press();
      await expect(contract).toHaveText("contract opened");
      await expect(contract).toBeDisabled();
      expect(asked).toEqual(["POST /api/open/capability:colour", "POST /api/open/capability:colour"]);
    });

    test("new_workstream_state_appears_without_leaving_the_view", async ({ page }) => {
      await show(page, "workstreams");
      await expect(panel(page).locator(".workstreamcard h2").first()).toHaveText("Canvas");
      await page.evaluate(() => { DATA.workstreams.workstreams[0].title = "Canvas, renamed"; renderCurrentView(); });
      await expect(panel(page).locator(".workstreamcard h2").first()).toHaveText("Canvas, renamed");
    });

    test("a_card_shows_its_story_as_it_is_now", async ({ page }) => {
      await show(page, "roadmap");
      const card = panel(page).locator(".viewcard.blocked").first();
      const index = Number(await card.getAttribute("data-view-node"));
      // Answers and edits change the story in place and then ask for a redraw.
      await page.evaluate((at) => { DATA.nodes[at].oq = []; DATA.nodes[at].t = "Renamed story"; renderCurrentView(); }, index);
      const same = panel(page).locator(`[data-view-node="${index}"]`);
      await expect(same).toContainText("Renamed story");
      await expect(same).not.toContainText("answer required");
      await expect(same).toHaveClass("viewcard");
    });

    test("each_agent_on_one_story_keeps_its_own_row", async ({ page }) => {
      const problems: string[] = [];
      page.on("console", (message) => { if (message.type() === "error") problems.push(message.text()); });
      await show(page, "ledgers");
      const owners = panel(page).locator("tbody td:nth-child(2)");
      expect((await owners.allInnerTexts()).sort()).toEqual(["Queue lead", "Solo", "Waiting agent"]);
      await page.evaluate(() => {
        DATA.work = DATA.work.filter((work) => work.agent !== "Solo");
        DATA.work.find((work) => work.agent === "Queue lead")!.agent = "New lead";
        renderCurrentView();
      });
      expect((await owners.allInnerTexts()).sort()).toEqual(["New lead", "Waiting agent"]);
      expect(problems.filter((text) => /key/i.test(text))).toEqual([]);
    });

    test("a_search_opens_a_group_that_was_closed", async ({ page }) => {
      await show(page, "structure");
      const group = panel(page).locator("details.depth-0", { hasText: "Colour" }).first();
      await group.locator("> summary").evaluate((summary) => (summary as HTMLElement).click());
      await expect(group).not.toHaveAttribute("open");
      await page.locator("#searchinput").fill("story:full-01");
      await expect(panel(page).locator(".viewcard")).toBeVisible();
    });

    test("views_swap_cleanly_with_the_ones_not_moved_yet", async ({ page }) => {
      for (const [view, heading] of [["dashboard", "Dashboard"], ["journeys", "Journeys"], ["ledgers", "Ledgers"],
        ["reviews", "Reviews"], ["velocity", "Velocity"], ["dashboard", "Dashboard"]]) {
        await show(page, view);
        await expect(panel(page).locator("h1").first(), view).toHaveText(new RegExp(heading, "i"));
        await expect(panel(page).locator("h1"), `${view} replaces the last view`).toHaveCount(1);
      }
      await show(page, "constellation");
      await expect(panel(page)).toBeHidden();
      await expect(page.locator("#cv")).toBeVisible();
    });
  });
}
