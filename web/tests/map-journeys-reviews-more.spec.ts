import { expect, test } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";

declare const RENDER_ID: string;

const panel = (page: Parameters<typeof openDeterministicConstellation>[0]) => page.locator("#viewpanel");

test("test_journey_route_and_task_switch", async ({ page }) => {
  await openDeterministicConstellation(page, "/map-full.html", "light");
  await page.evaluate(() => { location.hash = "#journeys?plan=route-one&step=step-2&mode=user"; });

  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Do step 2");
  await panel(page).getByRole("link", { name: "Technical tasks" }).evaluate((link) => (link as HTMLElement).click());
  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 2");
  expect(await page.evaluate(() => location.hash)).toBe("#journeys?plan=route-one&step=step-2&mode=task");

  await panel(page).getByRole("link", { name: "Route two" }).first().evaluate((link) => (link as HTMLElement).click());
  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 1");
  expect(await page.evaluate(() => location.hash)).toBe("#journeys?plan=route-two&step=step-1&mode=task");
});

test("test_journey_deep_link_keeps_step_story_and_open_checks", async ({ page }) => {
  await openDeterministicConstellation(page, "/map-full.html#journeys?plan=route-one&step=step-2&mode=task", "light");
  await expect(panel(page).locator(".jm-outcome h2")).toHaveText("Build step 2");
  await panel(page).locator(".jm-story").first().evaluate((button) => (button as HTMLElement).click());
  await expect(page.locator("html")).toHaveClass(/dossier-open/);
  await expect(page.locator(".jm-uses a").first()).toHaveAttribute("href", /plan=route-one/);
  await expect(page.locator(".deeplink input")).toHaveValue(/#journeys\?plan=route-one&step=step-2&mode=task&story=story%3Afull-03$/);

  await page.evaluate(() => { location.hash = "#journeys?plan=route-one&step=step-2&mode=gaps"; });
  await expect(panel(page).locator('.jm-check[data-state="pending"]')).toHaveCount(3);
  await expect(panel(page).locator('.jm-check[data-state="covered"]')).toHaveCount(0);
  await expect(panel(page).locator(".jm-test").first()).toContainText("Look closely");
});

test("returning_to_a_review_address_shows_its_row_again", async ({ page }) => {
  const steps = Array.from({ length: 30 }, (_, at) => ({ id: `s${at}`, instruction: `Step ${at}`, expected: "Done", mode: "manual" }));
  const row = (id: string) => ({ id, title: id, source: { itemId: "story:full-02" }, runCount: 0, definitionOfDone: ["Done"], steps, latest: {} });
  await openDeterministicConstellation(page, "/map-full.html", "light");
  const renderId = await page.evaluate(() => RENDER_ID);
  await page.route("**/api/reviews", (route) => route.fulfill({ json: { renderId, csrfToken: "t",
    plans: [{ id: "ink", title: "Ink", revision: 1, fingerprint: "f", rows: ["one", "two", "three"].map(row) }] } }));
  const go = (hash: string) => page.evaluate((next) => { location.hash = next; }, hash);
  await go("#reviews?plan=ink&row=three");
  await page.evaluate(() => (window as unknown as { loadReviewContext(): Promise<void> }).loadReviewContext());
  const wanted = panel(page).locator('details[data-review-row="three"] summary');
  const place = () => panel(page).evaluate((node) => node.scrollTop);
  await expect(wanted).toBeAttached();
  await expect.poll(place).toBeGreaterThan(0);
  const shown = await place();
  // A refresh of the service must not pull the reader back.
  await panel(page).evaluate((node) => { node.scrollTop = 0; });
  await page.evaluate(() => (window as unknown as { loadReviewContext(): Promise<void> }).loadReviewContext());
  expect(await place()).toBe(0);
  await go("#dashboard");
  await go("#reviews?plan=ink&row=three");
  await expect.poll(place).toBe(shown);
});

/** One reviewable row whose agent run, plan and reply speed the test controls. */
async function openReviewRow(page: Parameters<typeof openDeterministicConstellation>[0]) {
  const service = { run: "agent-1", fingerprint: "f1", token: "t1", sent: [] as { token: string; body: any }[], hold: null as Promise<void> | null, saving: null as Promise<void> | null };
  await openDeterministicConstellation(page, "/map-full.html#reviews", "light");
  const renderId = await page.evaluate(() => RENDER_ID);
  await page.route("**/api/reviews", async (route) => {
    const { run, fingerprint, token, hold } = service;
    service.hold = null;
    if (hold) await hold;
    await route.fulfill({ json: { renderId, csrfToken: token, plans: [{ id: "ink", title: "Ink", revision: 1, fingerprint, rows: [{
      id: "one", title: "One", source: { itemId: "story:full-02" }, runCount: 1, definitionOfDone: ["Done"],
      steps: [{ id: "s", instruction: "Look", expected: "Seen", mode: "manual" }],
      latest: { agent: { eventId: run, revision: 1, verdict: "pass", actor: { kind: "agent", id: "a" }, recordedAt: "now", stepResults: [], evidence: [] } },
    }] }] } });
  });
  await page.route("**/api/reviews/runs", async (route) => {
    service.sent.push({ token: route.request().headers()["x-vizzer-csrf"], body: route.request().postDataJSON() });
    if (service.saving) await service.saving;
    await route.fulfill({ json: { revision: 2 } });
  });
  const load = () => page.evaluate(() => (window as unknown as { loadReviewContext(): Promise<void> }).loadReviewContext());
  await load();
  return { service, load, form: panel(page).locator("form.reviewowner") };
}

for (const [what, change] of [["agent run", { run: "agent-2" }], ["plan", { fingerprint: "f2" }]] as const) {
  test(`a_new_${what.replace(" ", "_")}_withdraws_the_outcomes_and_keeps_the_note`, async ({ page }) => {
    const { service, load, form } = await openReviewRow(page);
    await form.locator("select").selectOption("pass");
    await form.locator("textarea").fill("Seen on the old run");
    await load();
    await expect(form.locator("select")).toHaveValue("pass");
    Object.assign(service, change);
    await load();
    await expect(form.locator("select")).toHaveValue("");
    await expect(form.locator("textarea")).toHaveValue("Seen on the old run");
    await expect(form.locator("output")).toHaveText("The plan or the agent run changed. Check the steps and choose the outcomes again.");
    await form.locator("textarea").fill("Seen on the new run");
    await expect(form.locator("select")).toHaveValue("");
    await form.locator("button").evaluate((button) => (button as HTMLElement).click());
    await expect(form.locator("output")).toHaveText("Choose an outcome for every step.");
    expect(service.sent).toHaveLength(0);
    await form.locator("select").selectOption("fail");
    await form.locator("button").evaluate((button) => (button as HTMLElement).click());
    await expect(form.locator("output")).toHaveText("Recorded as revision 2");
    expect(service.sent[0].body.event).toMatchObject({ basedOnAgentEventId: service.run, planFingerprint: service.fingerprint, verdict: "fail", note: "Seen on the new run" });
  });
}

test("a_slow_old_reply_never_replaces_a_newer_one", async ({ page }) => {
  const { service, load, form } = await openReviewRow(page);
  let release = () => {};
  service.hold = new Promise((done) => { release = done; });
  service.token = "old";
  const slow = load();
  await expect.poll(() => service.hold === null).toBe(true);
  service.token = "new";
  await load();
  release();
  await slow;
  await form.locator("select").selectOption("pass");
  await form.locator("button").evaluate((button) => (button as HTMLElement).click());
  await expect(form.locator("output")).toHaveText("Recorded as revision 2");
  expect(service.sent[0].token).toBe("new");
});

test("words_cannot_be_typed_into_a_review_that_is_being_sent", async ({ page }) => {
  const { service, form } = await openReviewRow(page);
  let release = () => {};
  service.saving = new Promise((done) => { release = done; });
  await form.locator("select").selectOption("pass");
  await form.locator("button").evaluate((button) => (button as HTMLElement).click());
  await expect(form.locator("output")).toHaveText("Recording…");
  await expect(form.locator("textarea")).toBeDisabled();
  await expect(form.locator("select")).toBeDisabled();
  release();
  await expect(form.locator("output")).toHaveText("Recorded as revision 2");
  await expect(form.locator("textarea")).toBeEnabled();
});

test("a_recorded_message_belongs_to_the_run_it_was_about", async ({ page }) => {
  const { service, load, form } = await openReviewRow(page);
  await form.locator("select").selectOption("pass");
  await form.locator("button").evaluate((button) => (button as HTMLElement).click());
  await expect(form.locator("output")).toHaveText("Recorded as revision 2");
  service.run = "agent-2";
  await load();
  await expect(form.locator("output")).toHaveText("");
});
