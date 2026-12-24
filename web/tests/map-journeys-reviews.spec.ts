import { expect, test, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";
import { outline } from "./map-outline";

// Story: product-spec/stories/react-migration-constellation.md
// Every behaviour runs on the page before the migration and on today's page.
test.use({ actionTimeout: 4_000 });
const PAGES = { before: "/legacy/map-full.html", now: "/map-full.html" } as const;

declare const RENDER_ID: string;
declare function switchView(view: string): void;
declare function renderCurrentView(): void;

const panel = (page: Page) => page.locator("#viewpanel");

const agentRun = {
  eventId: "agent-1", revision: 3, verdict: "pass", actor: { kind: "agent", id: "lane" },
  recordedAt: "2026-12-20T10:00:00Z", note: "Ran <twice> & agreed",
  stepResults: [{ stepId: "open", outcome: "pass", observation: "Opened" }, { stepId: "draw", outcome: "pass" }],
  evidence: [
    { kind: "screenshot", available: true, url: "/evidence/a.png", caption: "Done <state>", width: 640, height: 480, capture: { adapter: "browser", redaction: "none" }, requirementId: "dod-1" },
    { kind: "screenshot", available: null, url: "/evidence/b.png", requirementId: "dod-2" },
    { kind: "log", available: true, url: "/evidence/run.log", caption: "Run log", requirementId: "dod-1" },
    { kind: "log", available: false, error: "The log was removed." },
  ],
};
const ownerRun = { ...agentRun, eventId: "owner-1", revision: 2, verdict: "fail", actor: { kind: "owner", id: "project-owner" }, evidence: [], note: "" };
const row = (id: string, latest: object, extra = {}) => ({
  id, title: `Row ${id} <b>`, source: { itemId: "story:full-02" }, runCount: Object.keys(latest).length,
  description: "What it is & why", setup: "Open a drawing", definitionOfDone: ["It draws", "It saves & closes"],
  steps: [{ id: "open", instruction: "Open the app", expected: "A window", mode: "manual" },
    { id: "draw", instruction: "Draw <a line>", expected: "A line", mode: "manual" }],
  launchSteps: ["open"], latest, ...extra,
});
const context = (renderId: string) => ({
  renderId, csrfToken: "token-1", warnings: [{ file: "broken.json", error: "not <valid>" }],
  plans: [{ id: "ink", title: "Ink & line", description: "How ink is checked", revision: 7, fingerprint: "print-7",
    rows: [row("fresh", {}), row("agent", { agent: agentRun }), row("both", { agent: agentRun, owner: ownerRun }),
      row("ruled", { agent: agentRun, owner: { ...ownerRun, revision: 9, verdict: "pass" } }, { description: "", setup: "", launchSteps: [] })] },
  { id: "empty", title: "Nothing yet", description: "", revision: 1, fingerprint: "print-1", rows: [] }],
});

/** Opens the page with a working review service, then the Reviews view. */
async function openReviews(page: Page, path: string, hash = "", reply?: (id: string) => { status?: number; json: unknown }) {
  await openDeterministicConstellation(page, path, "light");
  const id = await page.evaluate(() => RENDER_ID);
  await page.route("**/api/reviews", (route) => route.fulfill(reply?.(id) ?? { json: context(id) }));
  await page.evaluate((next) => { location.hash = `#reviews${next}`; }, hash);
  await page.evaluate(() => (globalThis as unknown as { eval(code: string): unknown }).eval("loadReviewContext()"));
}

test("journeys_and_reviews_keep_their_content", async ({ context: browser }) => {
  const [before, now] = [await browser.newPage(), await browser.newPage()];
  await openDeterministicConstellation(before, PAGES.before, "light");
  await openDeterministicConstellation(now, PAGES.now, "light");
  const compare = async (name: string, least = 5) => {
    // The engine's own id differs between the two pages, and should.
    const read = async (page: Page) => (await outline(page)).replaceAll(await page.evaluate(() => RENDER_ID), "RENDER_ID");
    const expected = await read(before);
    expect(expected.split("\n").length, `${name} has something to compare`).toBeGreaterThan(least);
    expect.soft(await read(now), name).toBe(expected);
  };
  for (const hash of ["", "?plan=route-two", "?plan=route-one&step=step-2&mode=task", "?plan=route-two&step=step-3&mode=gaps",
    "?plan=<b>&step=nowhere&mode=else"]) {
    for (const page of [before, now]) {
      await page.evaluate((next) => { location.hash = `#journeys${next}`; }, hash);
      await expect(page.locator(".jm")).toBeVisible();
    }
    await compare(`journeys ${hash}`, 40);
  }
  for (const page of [before, now]) await page.locator("#searchinput").fill("story:full-03");
  await compare("journeys while searching", 40);
  for (const page of [before, now]) await page.locator("#searchinput").fill("");

  const replies: Record<string, (id: string) => { status?: number; json: unknown }> = {
    "working service": (id) => ({ json: context(id) }),
    "no plans": (id) => ({ json: { ...context(id), plans: [], warnings: [] } }),
    "reviews off": () => ({ status: 404, json: {} }),
    "service error": () => ({ status: 500, json: { error: "disk <full>" } }),
    "old server": () => ({ json: { ...context("another"), renderId: "" } }),
  };
  for (const [name, reply] of Object.entries(replies)) {
    for (const [page, path] of [[before, PAGES.before], [now, PAGES.now]] as const) await openReviews(page, path, "", reply);
    await compare(`reviews, ${name}`, 2);
  }
});

test("journeys_and_reviews_are_drawn_by_react", async ({ page }) => {
  await openReviews(page, PAGES.now);
  for (const view of ["journeys", "reviews"]) {
    await page.evaluate((next) => switchView(next), view);
    expect.soft(await panel(page).evaluate((root) =>
      root.firstElementChild !== null && Object.keys(root.firstElementChild).some((key) => key.startsWith("__reactFiber$"))), view).toBe(true);
  }
  const source = await page.content();
  for (const name of ["renderJourneys", "renderReviews", "bindReviewView"]) {
    expect.soft(source.includes(`function ${name}(`), `${name} is gone`).toBe(false);
  }
});

for (const [name, path] of Object.entries(PAGES)) {
  test.describe(name, () => {
    test("a_journey_is_walked_by_its_links", async ({ page }) => {
      await openDeterministicConstellation(page, path, "light");
      await page.evaluate(() => { location.hash = "#journeys"; });
      const go = async (label: RegExp) => panel(page).getByRole("link", { name: label }).first().evaluate((link) => (link as HTMLElement).click());
      await go(/Technical tasks/);
      await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 1");
      await go(/Build step 3/);
      await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 3");
      await go(/^Gaps/);
      await expect(panel(page).locator(".jm-detail")).toHaveCount(3);
      await go(/Route two/);
      expect(await page.evaluate(() => location.hash)).toBe("#journeys?plan=route-two&step=step-1&mode=gaps");
      await panel(page).locator(".jm-story").first().evaluate((button) => (button as HTMLElement).click());
      await expect(page.locator("html")).toHaveClass(/dossier-open/);
    });

    test("a_story_lists_the_journeys_that_use_it", async ({ page }) => {
      await openDeterministicConstellation(page, path, "light");
      await page.evaluate(() => { location.hash = "#journeys?story=story%3Afull-03"; });
      await expect(page.locator(".jm-uses a")).toHaveCount(6);
    });

    test("an_address_opens_one_review_row", async ({ page }) => {
      await openReviews(page, path, "?plan=ink&row=ruled");
      await expect(panel(page).locator('details[data-review-row="ruled"]')).toBeInViewport();
    });

    test("a_draft_review_survives_leaving_and_redrawing", async ({ page }) => {
      await openReviews(page, path);
      const form = panel(page).locator('form[data-review-row="agent"]');
      await form.locator('[data-review-step="draw"]').selectOption("fail");
      await form.locator("textarea").fill("The line <broke> & stopped");
      await page.evaluate(() => { switchView("dashboard"); switchView("reviews"); renderCurrentView(); });
      await expect(form.locator('[data-review-step="draw"]')).toHaveValue("fail");
      await expect(form.locator("textarea")).toHaveValue("The line <broke> & stopped");
      await expect(panel(page).locator('form[data-review-row="both"] textarea')).toHaveValue("");
    });

    test("an_owner_review_is_checked_sent_and_confirmed", async ({ page }) => {
      await openReviews(page, path);
      const sent: { headers: Record<string, string>; body: Record<string, any> }[] = [];
      let status = 409;
      await page.route("**/api/reviews/runs", (route) => {
        sent.push({ headers: route.request().headers(), body: route.request().postDataJSON() });
        return route.fulfill({ status, json: status === 200 ? { revision: 8 } : { error: "someone else saved first" } });
      });
      const form = panel(page).locator('form[data-review-row="agent"]');
      const send = () => form.getByRole("button", { name: "Record owner validation" }).evaluate((button) => (button as HTMLElement).click());
      await form.locator('[data-review-step="open"]').selectOption("pass");
      await send();
      await expect(form.locator("output")).toHaveText("Choose an outcome for every step.");
      expect(sent).toHaveLength(0);
      await form.locator('[data-review-step="draw"]').selectOption("skipped");
      await form.locator("textarea").fill("  Skipped the line  ");
      await send();
      await expect(form.locator("output")).toHaveText("Not saved: someone else saved first");
      await expect(form.locator('[data-review-step="draw"]')).toHaveValue("skipped");
      status = 200;
      await send();
      await expect(form.locator("output")).toHaveText("Recorded as revision 8");
      await expect(form.locator("output")).toHaveClass("saved");
      await expect(form.locator("textarea")).toHaveValue("");
      expect(sent[1].headers["x-vizzer-csrf"]).toBe("token-1");
      expect(sent[1].body).toMatchObject({ expectedRevision: 7, event: {
        actor: { kind: "owner", id: "project-owner" }, planId: "ink", rowId: "agent", planFingerprint: "print-7",
        basedOnAgentEventId: "agent-1", evidence: [], verdict: "skipped", note: "Skipped the line",
        stepResults: [{ stepId: "open", outcome: "pass" }, { stepId: "draw", outcome: "skipped" }] } });
    });

    test("open_for_review_says_what_was_opened", async ({ page }) => {
      await openReviews(page, path);
      const replies = [{ status: 500, json: { error: "the app is missing" } },
        { status: 200, json: { state: "open", copy: "copy-1", build: { id: "42", branch: "main", reason: "newest" }, stagedRecord: "read only" } }];
      const asked: unknown[] = [];
      await page.route("**/api/reviews/launch", (route) => { asked.push(route.request().postDataJSON()); return route.fulfill(replies[asked.length - 1]); });
      const launch = panel(page).locator('[data-launch-row="fresh"]');
      const said = panel(page).locator('.reviewlaunch:has([data-launch-row="fresh"]) output');
      await launch.evaluate((button) => (button as HTMLElement).click());
      await expect(said).toHaveText("Not opened: the app is missing");
      await expect(launch).toBeEnabled();
      await launch.evaluate((button) => (button as HTMLElement).click());
      await expect(said).toHaveText("Opened a copy: copy-1 · build 42 from main (newest) · the release guide was not updated (read only)");
      expect(asked[1]).toEqual({ planId: "ink", rowId: "fresh", stepId: "open", planFingerprint: "print-7" });
    });
  });
}
