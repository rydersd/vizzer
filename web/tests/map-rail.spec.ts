import { expect, test, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";
import { outline } from "./map-outline";

// Story: product-spec/stories/react-migration-constellation.md
// The left story list is still imperative today.  Every behaviour below is
// therefore exercised on the frozen pre-migration page and on today's page.
test.use({ actionTimeout: 4_000 });

const PAGES = { before: "/legacy/map-rail.html", now: "/map-rail.html" } as const;

declare const DATA: { nodes: { id: string; t: string }[] };
declare const RENDER_ID: string;
declare function openNode(index: number): void;

type Sent = { path: string; method: string; token: string; body: any };
type Deferred = { promise: Promise<void>; release: () => void };

const later = (): Deferred => {
  let release!: () => void;
  return { promise: new Promise<void>((resolve) => { release = resolve; }), release };
};
const click = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => (node as HTMLElement).click());
const row = (page: Page, id: string) => page.locator(`.railrow[data-story-id="${id}"]`);
const story = (page: Page, id: string) => row(page, id).locator(".railstory");

/** A small served-plan authority.  It records requests and can delay or refuse one. */
class RailService {
  sent: Sent[] = [];
  revision = 7;
  refuseAnalyze = "";
  refuseApply = "";
  analyzeHolds: Deferred[] = [];

  constructor(private readonly page: Page) {}

  async start(): Promise<void> {
    const initial = await this.page.evaluate(() => ({
      renderId: RENDER_ID,
      ranks: Object.fromEntries(DATA.nodes.map((node: any) => [node.id, node.pr == null ? null : {
        rank: node.pr, score: node.ps, why: node.pw, targetDependents: node.pu,
      }])),
    }));
    await this.page.route("**/api/**", async (route) => {
      const request = route.request();
      const path = decodeURIComponent(new URL(request.url()).pathname);
      if (request.method() !== "GET") {
        const body = request.postDataJSON();
        this.sent.push({ path, method: request.method(), token: request.headers()["x-vizzer-csrf"], body });
        if (path === "/api/plan/bulk-analyze") {
          const hold = this.analyzeHolds.shift();
          if (hold) await hold.promise;
          if (this.refuseAnalyze) return route.fulfill({ status: 409, json: { error: this.refuseAnalyze } });
          return route.fulfill({ json: { analysis: { bulk: { counts: { eligible: body.itemIds.length, unchanged: 0, rejected: 0 }, rejected: [] } } } });
        }
        if (path === "/api/plan/bulk-apply") {
          if (this.refuseApply) return route.fulfill({ status: 409, json: { error: this.refuseApply } });
          this.revision += 1;
          return route.fulfill({ json: { overlay: { revision: this.revision, state: { promote: body.action === "promote" ? body.itemIds : [], defer: body.action === "defer" ? body.itemIds : [], order: body.itemIds } } } });
        }
        return route.fulfill({ status: 404, json: { error: "off" } });
      }
      if (path === "/api/plan") return route.fulfill({ json: {
        renderId: initial.renderId, csrfToken: "rail-token", overlay: { revision: this.revision, state: { promote: [], defer: [], order: [] } }, ranks: initial.ranks,
      } });
      if (path === "/api/area-chat") return route.fulfill({ json: { areas: [{ id: "notes-room", title: "Notes room", capability: "notes", groupId: "" }] } });
      if (path === "/api/area-chat/notes-room") return route.fulfill({ json: { title: "Notes room", project: "Fixture", purpose: "A neutral planning area.", plans: "", messages: [], pending: 0, csrfToken: "rail-token" } });
      if (path.startsWith("/api/story-edits/")) return route.fulfill({ json: { source: "# Field note one\n", sourceHash: "rail-source", revision: 1, latest: null, csrfToken: "rail-token" } });
      return route.fulfill({ status: 404, json: { error: "off" } });
    });
  }
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await page.clock.runFor(20);
  await page.waitForLoadState("networkidle");
}

async function openRail(page: Page, path: string, served = true): Promise<RailService | null> {
  await openDeterministicConstellation(page, path, "light");
  if (!served) {
    await expect(page.locator("#rail")).toBeVisible();
    return null;
  }
  const service = new RailService(page);
  await service.start();
  await reload(page);
  await page.clock.runFor(20);
  await expect(page.locator("#planningareas")).toBeVisible();
  await expect(page.locator("#rail")).toBeVisible();
  return service;
}

async function choose(page: Page, id: string): Promise<void> {
  await page.evaluate((storyId) => openNode(DATA.nodes.findIndex((node) => node.id === storyId)), id);
}

/** Open only the nesting needed to operate a row; the tested action follows. */
async function exposeStory(page: Page, id: string): Promise<void> {
  await page.locator(`.railstory[data-story-id="${id}"]`).evaluate((button) => {
    for (let parent = button.parentElement; parent; parent = parent.parentElement) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
  });
  await expect(story(page, id)).toBeVisible();
}

async function analyzed(page: Page): Promise<void> {
  await page.clock.runFor(300);
  await expect(page.locator("#bulkplan .planresult")).toContainText("eligible");
}

test("the_story_list_keeps_its_drawn_content", async ({ context }) => {
  const [before, now] = [await context.newPage(), await context.newPage()];
  await openRail(before, PAGES.before);
  await openRail(now, PAGES.now);
  expect(await outline(now, "#rail")).toBe(await outline(before, "#rail"));
});

test("the_story_list_is_drawn_by_react", async ({ page }) => {
  await openRail(page, PAGES.now);
  await expect(page.locator("#rail .railcapability summary").first()).toBeVisible();
  const imperative = await page.locator("#rail .railcapability summary").first().evaluate((node) =>
    Object.keys(node).some((key) => key.startsWith("__reactFiber$")));
  expect(imperative).toBe(true);
});

for (const [name, path] of Object.entries(PAGES)) {
  test.describe(name, () => {
    test("rail headings, rows, meters, foundation and feedback are visible", async ({ page }) => {
      await openRail(page, path);
      expect(await page.locator("#rail .railhead").allTextContents()).toEqual(expect.arrayContaining(["Areas", "Capabilities"]));
      await expect(page.getByRole("group", { name: "Area type" })).toContainText("Platform");
      await expect(page.getByRole("group", { name: "Area type" })).toContainText("Audience");
      expect(await page.locator("#rail .railstory").allTextContents()).toContain("Field note one");
      await expect(page.locator("#rail .capcount").first()).toContainText("delivery shipped");
      await expect(page.locator("#rail .capbar i").first()).toHaveAttribute("style", /width:/);
      await expect(page.locator("#rail .foundationchip")).toHaveCount(1);
      await expect(page.locator("#rail .railfeedback")).toHaveText("Feedback: 1 fits");
    });

    test("area and search filters update rail counts and bars", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      const count = page.locator("details.railcapability").first().locator("summary .capcount");
      const bar = page.locator("details.railcapability").first().locator("summary .capbar i");
      const before = { count: await count.innerText(), bar: await bar.getAttribute("style") };
      await click(page, '#rail [role="group"] button:text-is("Field")');
      await expect(page.locator('#rail [role="group"] button:text-is("Field")')).toHaveAttribute("aria-pressed", "true");
      await expect(count).not.toHaveText(before.count);
      await expect(bar).not.toHaveAttribute("style", before.bar!);
      await page.locator("#searchinput").fill("field note");
      await expect(page.locator("#searchcount")).toContainText("4");
      await expect(row(page, "story:desk-01").locator(".railcheck")).toBeDisabled();
      await page.locator("#searchinput").fill("");
      await expect(row(page, "story:desk-01").locator(".railcheck")).toBeEnabled();
    });

    test("the resize control hides and shows the left rail", async ({ page }) => {
      await openRail(page, path);
      await page.locator("#railresize").dblclick();
      await expect(page.locator("#rail")).toBeHidden();
      await expect(page.locator("#railcollapsed")).toBeVisible();
      await page.locator("#showrail").click();
      await expect(page.locator("#rail")).toBeVisible();
      await expect(page.locator("#railresize")).toHaveAttribute("aria-expanded", "true");
    });

    test("open disclosures persist over redraw and reload", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      const group = page.locator("details.railgroup").filter({ has: page.locator('[data-story-id="story:field-01"]') }).last();
      await group.locator("> summary").click();
      await group.locator("> summary").click();
      await expect(group).toHaveAttribute("open", "");
      await page.locator(".railsort").selectOption("default");
      await expect(page.locator("details.railgroup").filter({ has: page.locator('[data-story-id="story:field-01"]') }).last()).toHaveAttribute("open", "");
      await reload(page);
      await expect(page.locator("details.railgroup").filter({ has: page.locator('[data-story-id="story:field-01"]') }).last()).toHaveAttribute("open", "");
    });

    test("an ordinary redraw keeps the rail user's place and draft", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      const group = page.locator("details.railgroup").filter({ has: page.locator('[data-story-id="story:field-01"]') }).last();
      await group.locator("> summary").click();
      await group.locator("> summary").click();
      const box = row(page, "story:field-01").locator(".railcheck");
      await box.check();
      await analyzed(page);
      const reason = page.locator("#bulkreason");
      await reason.fill("Half a rail thought");
      await reason.evaluate((node) => { (window as any).railDraft = node; });
      await page.locator("#rail").evaluate((node) => { node.scrollTop = 37; });
      await box.focus();
      await page.locator(".railsort").evaluate((node) => {
        (node as HTMLSelectElement).value = "default";
        node.dispatchEvent(new Event("change", { bubbles: true }));
      });
      await expect(row(page, "story:field-01").locator(".railcheck")).toBeFocused();
      await expect(page.locator("#bulkreason")).toHaveValue("Half a rail thought");
      expect(await reason.evaluate((node) => (window as any).railDraft === node)).toBe(true);
      await expect(page.locator("details.railgroup").filter({ has: page.locator('[data-story-id="story:field-01"]') }).last()).toHaveAttribute("open", "");
      expect(await page.locator("#rail").evaluate((node) => node.scrollTop)).toBe(37);
    });

    test("choosing all work focuses it and choosing it again clears it", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      const all = page.getByRole("button", { name: /^All / }).first();
      await all.click();
      await expect(all).toHaveAttribute("aria-pressed", "true");
      await all.click();
      await expect(all).toHaveAttribute("aria-pressed", "false");
    });

    test("a group heading opens its detail drawer", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      const heading = page.locator("details.railgroup > summary").first();
      const title = await heading.locator(".caplabel span").last().innerText();
      await heading.click();
      await expect(page.locator("#dossier")).toHaveClass(/open/);
      await expect(page.locator("#dossieridentity h2")).toContainText(title);
    });

    test("a story row opens its story and outside selection marks its rail location", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      await story(page, "story:field-01").click();
      await expect(page.locator("#dossieridentity h2")).toContainText("Field note one");
      await choose(page, "story:field-03");
      await expect(story(page, "story:field-03")).toHaveAttribute("aria-current", "true");
      await expect(row(page, "story:field-03")).toHaveClass(/context/);
      await expect(page.locator("details.railcapability.context")).toHaveCount(1);
    });

    test("rank badges and priority sorting put ranked work first", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      await expect(row(page, "story:field-01").locator(".railrank")).toHaveText("#1");
      await page.locator(".railsort").selectOption("default");
      const defaultRows = await page.locator(".railrow").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-story-id")));
      await page.locator(".railsort").selectOption("priority");
      const priorityRows = await page.locator(".railrow").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-story-id")));
      expect(priorityRows).not.toEqual(defaultRows);
      expect(priorityRows.indexOf("story:field-01")).toBeLessThan(priorityRows.indexOf("story:field-02"));
    });

    test("checkboxes support shift ranges, select all, and clear", async ({ page }) => {
      await openRail(page, path);
      await exposeStory(page, "story:field-01");
      const first = row(page, "story:field-01").locator(".railcheck");
      const third = row(page, "story:field-03").locator(".railcheck");
      await first.check();
      await third.check({ modifiers: ["Shift"] });
      await expect(page.locator("#bulkplan")).toHaveAttribute("aria-label", "3 selected Stories planning actions");
      await page.locator("[data-bulk-close]").click();
      await expect(page.locator("#bulkplan")).toHaveCount(0);
      await page.locator(".railselectall").click();
      await expect(page.locator("#bulkplan")).toContainText("selected Stories");
      await page.locator("[data-bulk-close]").click();
      await expect(page.locator(".railcheck:checked")).toHaveCount(0);
    });

    test("bulk actions analyze, apply, and send the expected request", async ({ page }) => {
      const service = await openRail(page, path) as RailService;
      await exposeStory(page, "story:field-01");
      await row(page, "story:field-01").locator(".railcheck").check();
      await analyzed(page);
      await page.locator('[data-bulk-action="defer"]').click();
      await analyzed(page);
      await page.locator("#bulkreason").fill("Keep room for neutral review.");
      await page.locator("[data-bulk-apply]").click();
      await expect(page.locator("#bulkplan")).toHaveCount(0);
      expect(service.sent).toEqual(expect.arrayContaining([
        expect.objectContaining({ path: "/api/plan/bulk-analyze", method: "POST", token: "rail-token", body: { action: "defer", itemIds: ["story:field-01"] } }),
        expect.objectContaining({ path: "/api/plan/bulk-apply", method: "POST", token: "rail-token", body: { action: "defer", itemIds: ["story:field-01"], expectedRevision: 7, rationale: "Keep room for neutral review." } }),
      ]));
    });

    test("the right-click and keyboard menus push story-list work", async ({ page }) => {
      const service = await openRail(page, path) as RailService;
      await exposeStory(page, "story:field-01");
      const first = story(page, "story:field-01");
      await first.click({ button: "right" });
      await expect(page.locator("#railmenu")).toContainText("Push to top");
      await page.locator("#railmenu button").click();
      await expect(page.locator("#bulkplan")).toContainText("from the menu");
      expect(service.sent.at(-1)).toMatchObject({ path: "/api/plan/bulk-analyze", body: { action: "promote", itemIds: ["story:field-01"] } });
      await page.keyboard.press("Escape");
      await first.focus();
      await page.keyboard.press("Shift+F10");
      await expect(page.locator("#railmenu")).toContainText("Push to top");
      await page.keyboard.press("Enter");
      await expect(page.locator("#railmenu")).toHaveCount(0);
      await expect(page.locator("#bulkplan")).toContainText("from the menu");
    });

    test("refused plans retain the selection and ask for a fresh analysis", async ({ page }) => {
      const service = await openRail(page, path) as RailService;
      await exposeStory(page, "story:field-01");
      await row(page, "story:field-01").locator(".railcheck").check();
      await analyzed(page);
      service.refuseApply = "Someone else changed it";
      await page.locator("[data-bulk-apply]").click();
      await expect(page.locator("#bulkplan [role=alert]")).toHaveText("The plan changed elsewhere; re-analyze.");
      await expect(row(page, "story:field-01").locator(".railcheck")).toBeChecked();
      expect(service.sent.at(-1)).toMatchObject({ path: "/api/plan/bulk-apply", body: { expectedRevision: 7 } });
    });

    test("late analyses cannot replace a newer selection and filters drop hidden work", async ({ page }) => {
      const service = await openRail(page, path) as RailService;
      await exposeStory(page, "story:field-01");
      const late = later();
      service.analyzeHolds.push(late);
      await row(page, "story:field-01").locator(".railcheck").check();
      await page.clock.runFor(300);
      await expect(page.locator("#bulkplan")).toHaveAttribute("aria-busy", "true");
      await row(page, "story:field-02").locator(".railcheck").check();
      await analyzed(page);
      await expect(page.locator("#bulkplan .planresult")).toContainText("eligible 2");
      late.release();
      await expect(page.locator("#bulkplan .planresult")).toContainText("eligible 2");
      await page.locator("#searchinput").fill("archive index");
      await expect(page.locator("#bulkplan")).toHaveCount(0);
    });

    test("planning-area links open the served discussion", async ({ page }) => {
      await openRail(page, path);
      await page.getByRole("button", { name: "Notes room" }).click();
      await expect(page.locator("#dossieridentity h2")).toHaveText("Notes room");
      await expect(page.locator("#dossier")).toHaveClass(/open/);
    });

    test("a full-screen editor leaves rail selection unchanged", async ({ page }) => {
      await openRail(page, path);
      await choose(page, "story:field-01");
      await page.locator("[data-edit-story]").click();
      await expect(page.locator(".questioneditor")).toBeVisible();
      const all = page.getByRole("button", { name: /^All / }).first();
      const before = await all.getAttribute("aria-pressed");
      await all.click({ force: true });
      await expect(all).toHaveAttribute("aria-pressed", before!);
      await expect(page.locator("#dossieridentity h2")).toContainText("Field note one");
    });
  });
}

test("served story-list controls are absent from the file-only page", async ({ context }) => {
  for (const path of Object.values(PAGES)) {
    const page = await context.newPage();
    await openRail(page, path);
    const servedUrl = page.url();
    const markup = await (await page.request.get(servedUrl)).text();
    await page.goto("about:blank");
    await page.setContent(markup.replace("<head>", `<head><base href="${new URL(servedUrl).origin}/">`));
    await page.clock.runFor(20);
    await expect(page.locator("#rail")).toBeVisible();
    await expect(page.locator(".railcheck")).toHaveCount(0);
    await expect(page.locator("#planningareas")).toHaveCount(0);
  }
});
