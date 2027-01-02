import { expect, test, type Page } from "@playwright/test";
import { resize } from "./resize";

// The hub on one screen: cards, the sidebar, and the owner's own order.
const LONG = "Published artwork keeps its identity and coordinate frame across every source edit and every later export";
const step = (n: number) => ({ id: `story:${n}`, title: n % 4 ? `Story ${n}` : `Story ${n}: ${LONG}`, reason: `Reason ${n}`, unblocks: n, url: `/opened#${n}`, placed: false });
const steps = Array.from({ length: 12 }, (_, n) => step(n));
type TestingCount = { ready: number; minutes: number | null; held: number; error: string; url: string | null; page?: string | null };

function project(n: number) {
  const testing: TestingCount | null = n === 1 ? { ready: 3, minutes: 12, held: 2, error: "", url: "/testing.html" } : null;
  return {
    id: `p${n}`, name: n % 3 ? `Project ${n}` : `Project ${n} with a very long descriptive name`, family: n % 2 ? "Family" : "", hidden: false,
    root: `/project/${n}`, state: n === 7 ? "stopped" : "running", url: "/opened", data: n === 5 ? "old" : "fresh", ageDays: n === 5 ? 49 : 0, lastRefreshed: null, watch: true,
    engineVersion: "1", release: { label: "R1", shipped: 3, total: 12 }, shipped: 1004, total: 1319,
    inProgress: 8, bugs: 3, blocked: 7, shippedRecently: 289, openQuestions: n % 2, questions: [], todos: [], moreQuestions: 0,
    testing,
    questionError: "", questionUrl: "/opened#question", refreshError: "", detail: "", views: [{ id: "dashboard", label: "Dashboard", url: "/opened#dashboard" }],
    nextSteps: { total: 15, revision: 1, error: "", lists: { suggested: steps, mine: steps, unblocks: [...steps].reverse(), name: steps } },
  };
}
type Move = { project: string; after: string | null };
function move<T extends { id: string }>(items: T[], { project: id, after }: Move) {
  const rest = items.filter(item => item.id !== id);
  rest.splice(after ? rest.findIndex(item => item.id === after) + 1 : 0, 0, items.find(item => item.id === id)!);
  return rest;
}
const first = <T extends { id: string }>(items: T[], ids: string[]) =>
  [...ids.map(id => items.find(item => item.id === id)!), ...items.filter(item => !ids.includes(item.id))];

async function setup(page: Page, count = 14) {
  const hub = { projects: Array.from({ length: count }, (_, n) => project(n)), refuse: "" };
  await page.route("**/api/projects", route => route.fulfill({ json: { projects: hub.projects, summary: null, addCommand: "", watchCommand: "" } }));
  await page.route("**/api/order", route => {
    if (hub.refuse) return route.fulfill({ status: 500, json: { error: hub.refuse } });
    hub.projects = move(hub.projects, route.request().postDataJSON());
    return route.fulfill({ json: { projects: hub.projects.map(item => item.id) } });
  });
  await page.route("**/api/projects/*/next-steps", route => {
    const { order } = route.request().postDataJSON(), id = new URL(route.request().url()).pathname.split("/")[3];
    const next = hub.projects.find(item => item.id === id)!.nextSteps;
    if (hub.refuse) return route.fulfill({ status: 409, json: { error: hub.refuse, nextSteps: { ...next, revision: 7 } } });
    next.lists.mine = first(next.lists.mine, order);
    next.revision += 1;
    return route.fulfill({ json: { nextSteps: next } });
  });
  await page.goto("/hub.html");
  await expect(page.locator("#projects .project")).toHaveCount(count);
  return hub;
}
const card = (page: Page, n: number) => page.locator(`#projects .project[data-id="p${n}"]`);
const openCard = (page: Page, n: number) => card(page, n).locator("h2 button").click();
const cardOrder = (page: Page) => page.locator("#projects .project").evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.id));
const stepOrder = (page: Page) => page.locator(".side-steps li").evaluateAll(nodes => nodes.map(node => (node as HTMLElement).dataset.id));

// Everything a reader can see lies whole inside its card; only a name, or a step longer
// than two lines, may end in dots.
const cutParts = (page: Page) => page.evaluate(() => {
  const cut: string[] = [];
  for (const card of document.querySelectorAll("#projects .project")) {
    const edge = card.getBoundingClientRect();
    for (const part of card.querySelectorAll<HTMLElement>("h2 button, .card-status, .card-family, .card-progress > *, .figures > *, .card-next li")) {
      if (!part.checkVisibility({ visibilityProperty: true })) continue;
      const clip = part.closest<HTMLElement>(".card-head, .card-progress, .figures, .card-next")?.getBoundingClientRect() ?? edge, box = part.getBoundingClientRect();
      if (box.top >= clip.bottom - 1) continue; // wrapped out of sight, on purpose
      const whole = box.left >= clip.left - 1 && box.right <= clip.right + 1 && box.top >= edge.top - 1 && box.bottom <= (part.closest(".card-next") ? clip : edge).bottom + 1;
      if (!whole || (part.scrollWidth > part.clientWidth + 1 && !part.closest("h2") && !(innerWidth <= 700 && part.matches(".card-status")) && getComputedStyle(part).display !== "inline")) cut.push(`${(card as HTMLElement).dataset.id}: ${part.textContent}`);
    }
  }
  return cut;
});

test("every_project_fits_without_scrolling", async ({ page }) => {
  await setup(page);
  const fits = () => page.evaluate(() => {
    const list = document.querySelector("#projects")!, root = document.documentElement;
    return root.scrollHeight <= innerHeight && root.scrollWidth <= innerWidth && list.scrollHeight <= list.clientHeight + 1;
  });
  for (const [width, height] of [[1280, 720], [1440, 900], [1194, 834], [3440, 1300], [390, 844]]) {
    await resize(page, { width, height });
    await expect.poll(fits, `${width}x${height}`).toBe(true);
    await expect.poll(() => cutParts(page), `${width}x${height}`).toEqual([]);
    // A question for the owner is on every card that has one, without opening anything.
    for (const n of [1, 13]) await expect(card(page, n).locator(".you")).toBeVisible();
    if (width === 390) continue;
    await openCard(page, 0);
    await expect.poll(fits, `${width}x${height} with details`).toBe(true);
    await expect.poll(() => cutParts(page), `${width}x${height} with details`).toEqual([]);
    await page.keyboard.press("Escape");
  }
  // The largest text on the smallest screens.
  await page.locator("#typesize button").last().click();
  for (const [width, height] of [[1194, 834], [390, 844]]) {
    await resize(page, { width, height });
    await expect.poll(() => cutParts(page), `large text, ${width}x${height}`).toEqual([]);
    for (const n of [5, 7, 13]) await expect(card(page, n).locator(".you")).toBeVisible();
    if (width === 390) continue;
    await openCard(page, 0);
    await expect.poll(() => cutParts(page), "large text with details").toEqual([]);
    for (const n of [5, 7, 13]) await expect(card(page, n).locator(".you")).toBeVisible();
    await page.keyboard.press("Escape");
  }
});

test("the_sidebar_holds_all_details_and_returns_focus", async ({ page }) => {
  await setup(page, 5);
  const side = page.getByLabel("Project details"), name = card(page, 0).locator("h2 button");
  const before = await cardOrder(page);
  await name.click();
  for (const text of ["Toward R1: 3 of 12", "All items: 1004 of 1319", "Own copy of the engine", "Automatic refresh on", "Your to-dos", "Nothing waiting for you", "Dashboard", "and 3 more", "Reason 0", LONG, "Place 1 of 5"]) {
    await expect(side).toContainText(text);
  }
  await expect(side.locator(".side-steps li")).toHaveCount(12);
  await expect(side.getByRole("button", { name: "Hide Project 0" })).toBeVisible();
  expect(await cardOrder(page)).toEqual(before);
  expect(await side.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(side).toBeHidden();
  await expect(name).toBeFocused();

  // On a phone it covers the page, takes the focus along and brings it back.
  await resize(page, { width: 390, height: 844 });
  await name.press("Enter");
  expect(await side.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  expect(await side.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(side.getByRole("button", { name: "Close details" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(side).toBeHidden();
  await expect(name).toBeFocused();
});

test("a_card_leads_to_the_checks_that_wait", async ({ page }) => {
  const hub = await setup(page, 5), side = page.getByLabel("Project details");
  Object.assign(hub.projects[2], { state: "stopped", testing: { ready: 1, minutes: 1, held: 1, error: "", url: null } });
  hub.projects[3].testing = { ready: 0, minutes: null, held: 0, error: "", url: null };
  hub.projects[4].testing = { ready: 0, minutes: null, held: 0, error: "unreadable", url: null };
  await page.route("**/testing.html", route => route.fulfill({ contentType: "text/html", body: "<h1>Testing</h1>" }));
  await resize(page, { width: 1900, height: 1100 });
  await page.reload();
  const testing = card(page, 1).getByRole("link", { name: "3 to test in Project 1" });
  await expect(testing).toBeVisible();
  await expect(testing).toHaveAttribute("href", "/testing.html");
  await expect(card(page, 1).locator(".figures > :nth-child(2)")).toHaveText("3 to test");
  expect(await testing.evaluate(node => parseFloat(getComputedStyle(node).paddingLeft))).toBeGreaterThanOrEqual(8);
  await openCard(page, 1);
  await expect(side.getByRole("link", { name: "3 checks are ready for you, about 12 minutes." })).toHaveAttribute("href", "/testing.html");
  await expect(side.getByText("2 more wait.", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page, 2).locator(".to-test")).toBeVisible();
  await expect(card(page, 2).locator("a.to-test")).toHaveCount(0);
  await openCard(page, 2);
  await expect(side.getByText("1 check is ready for you, about 1 minute.")).toBeVisible();
  await expect(side.getByText("1 more waits.")).toBeVisible();
  await page.keyboard.press("Escape");
  for (const n of [0, 3, 4]) await expect(card(page, n).locator(".to-test")).toHaveCount(0);
  await openCard(page, 4);
  await expect(side.getByText("The records of your tests cannot be read.")).toBeVisible();
  await page.keyboard.press("Escape");
  hub.projects[2].testing!.minutes = null;
  await page.reload();
  await openCard(page, 2);
  await expect(side.getByText("1 check is ready for you.", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await testing.click();
  await expect(page).toHaveURL(/\/testing\.html$/);
});

test("the_sidebar_leads_to_the_testing_page_of_an_own_copy", async ({ page }) => {
  const hub = await setup(page, 5), side = page.getByLabel("Project details");
  Object.assign(hub.projects[2], { state: "stopped", url: null, testing: { ready: 1, minutes: 2, held: 0, error: "", url: null, page: "/testing/p2" } });
  Object.assign(hub.projects[3], { state: "stopped", url: null, testing: { ready: 0, minutes: null, held: 0, error: "", url: null, page: "/testing/p3" } });
  await page.route("**/testing/p3", route => route.fulfill({ contentType: "text/html", body: "<h1>Testing</h1>" }));
  await resize(page, { width: 1900, height: 1100 });
  await page.reload();
  const count = card(page, 2).getByRole("link", { name: "1 to test in Project 2" });
  await expect(count).toHaveAttribute("href", "/testing/p2");
  expect(await count.evaluate(node => parseFloat(getComputedStyle(node).paddingLeft))).toBeGreaterThanOrEqual(8);
  await openCard(page, 2);
  await expect(side.getByRole("link", { name: "Testing page" })).toHaveAttribute("href", "/testing/p2");
  await page.keyboard.press("Escape");
  await openCard(page, 3);
  const link = side.getByRole("link", { name: "Testing page" });
  await expect(link).toHaveAttribute("href", "/testing/p3");
  expect(await link.evaluate(node => parseFloat(getComputedStyle(node).paddingLeft))).toBeGreaterThanOrEqual(8);
  await link.click();
  await expect(page).toHaveURL(/\/testing\/p3$/);
});

test("a_refresh_keeps_the_sidebar_and_a_drag", async ({ page }) => {
  const hub = await setup(page, 5), side = page.getByLabel("Project details");
  await openCard(page, 0);
  await side.evaluate(node => { node.scrollTop = 100; });
  hub.projects[0].bugs = 9;
  await expect(card(page, 0)).toContainText("9 bugs", { timeout: 6000 });
  await expect(side).toContainText("9 bugs");
  expect(await side.evaluate(node => node.scrollTop)).toBe(100);

  // Two refreshes pass while a card is dragged: it stays the same element, then lands.
  const from = (await card(page, 0).boundingBox())!, to = (await card(page, 2).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height - 12);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
  await expect(card(page, 0)).toHaveClass(/moving/);
  hub.projects[1].bugs = 11;
  for (let n = 0; n < 2; n += 1) await page.waitForResponse("**/api/projects");
  await expect(card(page, 0)).toHaveClass(/moving/);
  await expect(card(page, 1)).not.toContainText("11 bugs");
  const saved = page.waitForRequest("**/api/order");
  await page.mouse.up();
  expect((await saved).postDataJSON()).toEqual({ project: "p0", after: "p2" });
  await expect.poll(() => cardOrder(page)).toEqual(["p1", "p2", "p0", "p3", "p4"]);
  await expect(card(page, 1)).toContainText("11 bugs");
  await expect(side).toBeVisible(); // letting go is not a click
});

test("cards_can_be_ordered_without_dragging", async ({ page }) => {
  const hub = await setup(page, 5), move = (name: string) => page.getByRole("button", { name: `${name}: Project 2` });
  await openCard(page, 2);
  const saved = page.waitForRequest("**/api/order");
  await move("First").focus();
  await page.keyboard.press("Enter");
  expect((await saved).postDataJSON()).toEqual({ project: "p2", after: null });
  await expect.poll(() => cardOrder(page)).toEqual(["p2", "p0", "p1", "p3", "p4"]);
  await expect(move("First")).toBeFocused();
  await move("Later").click();
  await expect.poll(() => cardOrder(page)).toEqual(["p0", "p2", "p1", "p3", "p4"]);
  await move("Earlier").click();
  await expect.poll(() => cardOrder(page)).toEqual(["p2", "p0", "p1", "p3", "p4"]);
  await expect.poll(() => hub.projects.map(item => item.id)).toEqual(["p2", "p0", "p1", "p3", "p4"]);

  // What cannot be saved is said, and the page goes back to what the hub has.
  hub.refuse = "The disk is full.";
  await move("Later").click();
  await expect(page.locator("#notice")).toHaveText("The disk is full.");
  await expect.poll(() => cardOrder(page)).toEqual(["p2", "p0", "p1", "p3", "p4"]);
});

test("moving_a_step_switches_to_my_order", async ({ page }) => {
  // A browser that refuses storage still sorts and moves.
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error("refused"); }; });
  const hub = await setup(page, 2), sort = page.getByLabel("Sort next steps"), post = () => page.waitForRequest("**/api/projects/p0/next-steps");
  await openCard(page, 0);
  await sort.selectOption("unblocks");
  await expect.poll(async () => (await stepOrder(page))[0]).toBe("story:11");
  await sort.selectOption("suggested");
  let saved = post();
  await page.getByRole("button", { name: "Move to top: Story 2" }).click();
  expect((await saved).postDataJSON()).toEqual({ revision: 1, order: ["story:2"] });
  await expect(sort).toHaveValue("mine");
  await expect.poll(async () => (await stepOrder(page)).slice(0, 3)).toEqual(["story:2", "story:0", "story:1"]);
  await expect(card(page, 0).locator(".card-next li").first()).toHaveText("Story 2");

  // By dragging, and with the revision the last save returned.
  // Both in one go: the page may draw the list again in between.
  const [from, to] = await page.locator(".side-steps").evaluate(list => ["story:1", "story:2"].map(id => {
    const { x, y } = list.querySelector(`li[data-id="${id}"]`)!.getBoundingClientRect();
    return { x, y };
  }));
  saved = post();
  await page.mouse.move(from.x + 60, from.y + 14);
  await page.mouse.down();
  await page.mouse.move(to.x + 60, to.y + 14, { steps: 5 });
  await page.mouse.up();
  expect((await saved).postDataJSON()).toEqual({ revision: 2, order: ["story:1"] });
  await expect.poll(async () => (await stepOrder(page)).slice(0, 3)).toEqual(["story:1", "story:2", "story:0"]);
  expect(page.url()).toContain("/hub.html"); // letting go does not follow the link

  await page.waitForTimeout(100); // the click a drag ends with is ignored for a moment

  // Two quick moves are saved one after the other, each with its own revision.
  const bodies: { revision: number }[] = [];
  page.on("request", request => { if (request.url().endsWith("/next-steps")) bodies.push(request.postDataJSON()); });
  await page.evaluate(() => {
    for (const title of ["Story 5", "Story 6"]) document.querySelector<HTMLElement>(`[aria-label="Move to top: ${title}"]`)!.click();
  });
  await expect.poll(() => bodies.map(body => body.revision)).toEqual([3, 4]);
  await expect.poll(async () => (await stepOrder(page)).slice(0, 3)).toEqual(["story:6", "story:5", "story:1"]);

  // Changed elsewhere meanwhile: say so and show what is saved.
  hub.refuse = "The order changed elsewhere.";
  await page.getByRole("button", { name: "Move to top: Story 7" }).click();
  await expect(page.locator("#notice")).toHaveText("The order changed elsewhere.");
  await expect.poll(async () => (await stepOrder(page))[0]).toBe("story:6");
});

test("a_press_answers_at_once", async ({ page }) => {
  await setup(page);
  const worst = await page.evaluate(() => {
    const measure = (selector: string) => {
      const start = performance.now();
      document.querySelector<HTMLElement>(selector)!.click();
      document.body.getBoundingClientRect(); // with the layout it causes
      return performance.now() - start;
    };
    const times = [];
    for (let n = 0; n < 5; n += 1) {
      times.push(measure('[data-id="p1"] h2 button'), measure('[aria-label="Move to top: Story 2"]'), measure('[aria-label="Later: Project 1"]'), measure('[aria-label="Close details"]'));
    }
    return Math.max(...times);
  });
  expect(worst).toBeLessThan(60);
});

test("a_failed_move_never_stays_on_the_page", async ({ page }) => {
  const hub = await setup(page, 3), notice = page.locator("#notice");
  await openCard(page, 0);
  const press = (...titles: string[]) => page.evaluate(names => {
    for (const name of names) document.querySelector<HTMLElement>(`[aria-label="Move to top: ${name}"]`)!.click();
  }, titles);

  // Someone else changed the order: the second move was made on an order that never existed.
  const bodies: unknown[] = [];
  page.on("request", request => { if (request.method() === "POST") bodies.push(request.postDataJSON()); });
  hub.refuse = "The order changed elsewhere.";
  await press("Story 5", "Story 6");
  await expect(notice).toHaveText("The order changed elsewhere.");
  await expect.poll(async () => (await stepOrder(page))[0]).toBe("story:0");
  expect(bodies).toEqual([{ revision: 1, order: ["story:5"] }]);

  // The hub is gone, so nothing can be asked again either.
  await page.route("**/api/**", route => route.abort());
  await press("Story 7");
  await expect(notice).toContainText("the hub does not answer");
  expect((await stepOrder(page))[0]).toBe("story:0");
  await page.getByRole("button", { name: "Later: Project 0" }).click();
  await expect(notice).toContainText("the hub does not answer");
  expect(await cardOrder(page)).toEqual(["p0", "p1", "p2"]);
});

test("new_data_waits_for_a_press_and_one_save_holds_up_nothing_else", async ({ page }) => {
  const hub = await setup(page, 4);
  await openCard(page, 1);
  // The order changes while Later is held down: the move is the one the owner saw.
  const later = page.getByRole("button", { name: "Later: Project 1" });
  await later.scrollIntoViewIfNeeded();
  const box = (await later.boundingBox())!;
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  hub.projects = [hub.projects[3], ...hub.projects.slice(0, 3)];
  for (let n = 0; n < 2; n += 1) await page.waitForResponse("**/api/projects");
  expect(await cardOrder(page)).toEqual(["p0", "p1", "p2", "p3"]);
  const saved = page.waitForRequest("**/api/order");
  await page.mouse.up();
  expect((await saved).postDataJSON()).toEqual({ project: "p1", after: "p2" });
  await expect.poll(() => cardOrder(page)).toEqual(["p3", "p0", "p2", "p1"]);

  // The same when it is the answer to an earlier move that arrives during the press.
  let answer = () => {};
  await page.route("**/api/order", async route => { await new Promise<void>(done => { answer = done; }); await route.fallback(); }, { times: 1 });
  await page.getByRole("button", { name: "First: Project 1" }).click(); // p1 p3 p0 p2
  hub.projects = [hub.projects[2], hub.projects[0], hub.projects[1], hub.projects[3]]; // p2 went first elsewhere
  await later.scrollIntoViewIfNeeded();
  const at = (await later.boundingBox())!;
  await page.mouse.move(at.x + 5, at.y + 5);
  await page.mouse.down();
  const answeredFirst = page.waitForResponse("**/api/order");
  answer();
  await answeredFirst;
  expect(await cardOrder(page)).toEqual(["p1", "p3", "p0", "p2"]);
  const next = page.waitForRequest("**/api/order");
  await page.mouse.up();
  expect((await next).postDataJSON()).toEqual({ project: "p1", after: "p3" });
  await expect.poll(() => cardOrder(page)).toEqual(["p2", "p3", "p1", "p0"]);

  // An open menu is not replaced, and closing it without a choice lets the page go on.
  const sort = page.getByLabel("Sort next steps");
  await sort.dispatchEvent("pointerdown");
  await sort.dispatchEvent("pointerup");
  hub.projects.find(item => item.id === "p1")!.bugs = 12;
  await page.waitForResponse("**/api/projects");
  await expect(card(page, 1)).not.toContainText("12 bugs");
  await sort.dispatchEvent("keydown", { key: "Escape", bubbles: true });
  await expect(card(page, 1)).toContainText("12 bugs");

  // One project takes long to save; the others keep up to date meanwhile.
  let finish = () => {};
  await page.route("**/api/projects/p1/next-steps", async route => { await new Promise<void>(done => { finish = done; }); await route.fallback(); });
  await openCard(page, 1);
  if (!(await page.locator("#side").isVisible())) await openCard(page, 1);
  await page.getByRole("button", { name: "Move to top: Story 3" }).click();
  hub.projects.find(item => item.id === "p2")!.bugs = 13;
  await expect(card(page, 2)).toContainText("13 bugs", { timeout: 6000 });
  expect((await stepOrder(page))[0]).toBe("story:3");
  finish();
  await expect.poll(() => hub.projects.find(item => item.id === "p1")!.nextSteps.lists.mine[0].id).toBe("story:3");
  expect((await stepOrder(page))[0]).toBe("story:3");
});

test("the_saved_order_shows_in_a_new_browser", async ({ page }) => {
  const hub = await setup(page, 1);
  hub.projects[0].nextSteps.lists.mine = [{ ...step(9), placed: true }, ...steps.filter(item => item.id !== "story:9")];
  await page.reload();
  await expect(card(page, 0).locator(".card-next li").first()).toHaveText("Story 9");
  await openCard(page, 0);
  await expect(page.getByLabel("Sort next steps")).toHaveValue("mine");
  await page.getByLabel("Sort next steps").selectOption("suggested");
  await expect(card(page, 0).locator(".card-next li").first()).toContainText("Story 0");
});

test("on_a_phone_everything_is_in_reach_over_the_details", async ({ page }) => {
  const hub = await setup(page, 2);
  const asked = [1, 2, 3, 4, 5].map(n => ({ id: `question:${n}`, storyId: "story:1", prompt: `Question ${n}?`, reason: "", options: [], url: "/opened#question" }));
  Object.assign(hub.projects[1], { openQuestions: 5, questions: asked, todos: asked.slice(0, 3), moreQuestions: 2 });
  await resize(page, { width: 390, height: 844 });
  await page.reload();
  await card(page, 1).locator("h2 button").click();
  // Tab stays in the details: nothing under them can be focused.
  expect(await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#projects button, #projects a, #themechoice")].filter(node => { node.focus(); return document.activeElement === node; }).length)).toBe(0);
  await page.getByRole("button", { name: "2 more questions in Project 1" }).click();
  const last = page.locator("#question-groups summary").last();
  await expect(last).toBeVisible();
  await last.click(); // refused if anything covers it
  await expect(page.locator("#question-groups details").last()).toHaveAttribute("open");
  expect(await page.evaluate(() => { const menu = document.querySelector<HTMLElement>("#themechoice")!; menu.focus(); return document.activeElement === menu; })).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "2 more questions in Project 1" })).toBeFocused();
  hub.refuse = "The disk is full.";
  await page.getByRole("button", { name: "Move to top: Story 2" }).click();
  const notice = page.locator("#notice");
  await expect(notice).toHaveText("The disk is full.");
  expect(await notice.evaluate(node => { const box = node.getBoundingClientRect(); return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === node; })).toBe(true);
});

test("cards_show_less_as_they_get_smaller", async ({ page }) => {
  await setup(page);
  const levels = ["all", "some", "few", "least"];
  const look = () => page.evaluate(() => {
    const list = document.querySelector<HTMLElement>("#projects")!, first = list.querySelector<HTMLElement>('[data-id="p1"]')!;
    const shown = (selector: string) => [...first.querySelectorAll(selector)].filter(part => part.checkVisibility({ visibilityProperty: true })).length;
    return {
      level: list.dataset.detail, scrolls: list.scrollHeight > list.clientHeight + 1, name: shown("h2 button"), you: shown(".you"), bar: shown("progress"),
      words: shown(".card-progress .meta"), figures: shown(".figures > *"), testing: shown(".to-test"), family: shown(".card-family"), steps: shown(".card-next li"),
    };
  });
  const seen: string[] = [];
  for (const [width, height] of [[1900, 1100], [1500, 900], [1280, 720], [1000, 700], [820, 700], [720, 560]]) {
    for (const details of [false, true]) {
      await resize(page, { width, height });
      if (details) await openCard(page, 0);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))); // the new size is laid out
      const at = `${width}x${height}${details ? " with details" : ""}`;
      // Every project stays in view, whole, with its name, its bar and the question for the owner.
      await expect.poll(async () => { const { scrolls, name, you, bar } = await look(); return { scrolls, name, you, bar }; }, at).toEqual({ scrolls: false, name: 1, you: 1, bar: 1 });
      await expect.poll(() => cutParts(page), at).toEqual([]);
      const now = await look();
      if (now.level === "some") expect(now.steps, at).toBeLessThanOrEqual(3);
      if (now.level === "few" || now.level === "least") expect([now.steps, now.family], at).toEqual([0, 0]);
      if (now.level === "least") expect([now.figures, now.words, now.testing], at).toEqual([1, 0, 0]);
      seen.push(now.level!);
      if (details) await page.keyboard.press("Escape");
    }
  }
  const order = (from: number) => seen.filter((_, n) => n % 2 === from).map(level => levels.indexOf(level));
  for (const list of [order(0), order(1)]) expect(list).toEqual([...list].sort());
  expect(new Set(seen)).toEqual(new Set(levels));
});

test("the_narrowest_cards_keep_a_readable_name_beside_a_large_count", async ({ page }) => {
  const hub = await setup(page, 40);
  for (const item of hub.projects) item.openQuestions = 128;
  await page.reload();
  const narrowest: number[] = [];
  for (const [width, height] of [[1000, 420], [1280, 420], [900, 360], [720, 420]]) {
    await resize(page, { width, height });
    const at = `${width}x${height}`;
    await expect(page.locator("#projects"), at).toHaveAttribute("data-detail", "least");
    const cards = await page.locator("#projects .project").evaluateAll(nodes => nodes.map(node => {
      const edge = node.getBoundingClientRect(), box = (part: string) => node.querySelector(part)!.getBoundingClientRect();
      return { name: box("h2 button").width, over: Math.max(box(".you").right, box(".card-more").right) - edge.right, covers: box("h2 button").right - box(".you").left, width: edge.width };
    }));
    for (const { name, over, covers } of cards) {
      expect(name, at).toBeGreaterThanOrEqual(36);
      expect(over, at).toBeLessThanOrEqual(0);
      expect(covers, at).toBeLessThanOrEqual(0);
    }
    narrowest.push(Math.min(...cards.map(item => item.width)));
  }
  expect(Math.min(...narrowest)).toBeLessThan(170); // it did try narrow cards
});

test("a_font_that_arrives_late_cuts_nothing", async ({ page }) => {
  await setup(page);
  await resize(page, { width: 1500, height: 900 });
  await expect.poll(() => cutParts(page)).toEqual([]);
  // What a wider, taller font does once it is there.
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.textContent = "#projects .project{line-height:1.7;letter-spacing:.04em}";
    document.head.append(style);
    document.fonts.dispatchEvent(new Event("loadingdone"));
  });
  await expect.poll(() => cutParts(page), { timeout: 1500 }).toEqual([]);
});

test("a_failed_project_with_a_question_and_a_card_without_steps_look_whole", async ({ page }) => {
  const hub = await setup(page);
  Object.assign(hub.projects[1], { name: "Spurious Interrupt", state: "failed", refreshError: "no", shipped: null, total: null });
  await page.reload();
  for (const [width, height] of [[390, 844], [1000, 640], [1440, 900]]) {
    await resize(page, { width, height });
    await expect.poll(() => cutParts(page), `${width}x${height}`).toEqual([]);
    await expect(card(page, 1).locator(".you")).toBeVisible();
    // No line above nothing.
    expect(await page.locator("#projects .card-next").evaluateAll(lists => lists.filter(list => list.checkVisibility()
      && ![...list.children].some(step => step.checkVisibility({ visibilityProperty: true })) && getComputedStyle(list).borderTopColor !== "rgba(0, 0, 0, 0)").length)).toBe(0);
  }
});

test("light_dark_and_system_on_the_hub", async ({ page }) => {
  await setup(page);
  const scheme = page.getByRole("group", { name: "Light or dark" }), dark = scheme.getByRole("button", { name: "Dark" });
  await dark.click();
  await expect(dark).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByLabel("Theme", { exact: true }).selectOption("rez");
  await expect(dark).toBeDisabled();
  await dark.focus(); // in reach of the keyboard, with the reason
  await expect(dark).toBeFocused();
  await expect(dark).toHaveAccessibleDescription("Rez has one version only");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "rez");
  await resize(page, { width: 390, height: 844 });
  expect((await page.locator("#top").boundingBox())!.height).toBeLessThanOrEqual(92); // two rows
});

test("the_ring_around_a_name_is_whole", async ({ page }) => {
  await setup(page, 5);
  const cut = await card(page, 1).locator("h2 button").evaluate(node => {
    const box = node.getBoundingClientRect(), head = node.closest(".card-head")!.getBoundingClientRect();
    return [box.left - head.left, box.top - head.top, head.bottom - box.bottom].filter(room => room < 0);
  });
  expect(cut).toEqual([]);
});

test("a_menu_closes_when_its_project_is_hidden_somewhere_else", async ({ page }) => {
  const hub = await setup(page, 5), menu = page.getByRole("menu", { name: "Actions for Project 1" });
  await card(page, 1).getByRole("button", { name: "Actions for Project 1" }).click();
  await expect(menu).toBeVisible();
  hub.projects[1].hidden = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // the page asks again
  await expect(card(page, 1)).toHaveCount(0, { timeout: 15_000 });
  await expect(menu).toBeHidden();
});

test("each_card_has_a_menu_that_hides_it", async ({ page }) => {
  const hub = await setup(page, 5);
  await page.route("**/api/projects/p1/hide", route => { hub.projects[1].hidden = true; return route.fulfill({ json: { hidden: true } }); });
  const more = card(page, 1).getByRole("button", { name: "Actions for Project 1" }), menu = page.getByRole("menu", { name: "Actions for Project 1" });
  // At the upper right, at every size, on a card that is not cut by it.
  for (const [width, height] of [[1900, 1100], [1000, 700], [390, 844]]) {
    await resize(page, { width, height });
    await expect.poll(() => cutParts(page)).toEqual([]);
    const [at, box] = [(await more.boundingBox())!, (await card(page, 1).boundingBox())!];
    expect(box.x + box.width - at.x - at.width).toBeLessThanOrEqual(8);
    expect(at.y - box.y).toBeLessThanOrEqual(Math.max(9, (box.height - at.height) / 2 + 1));
  }
  await resize(page, { width: 1280, height: 720 });
  await more.click();
  await expect(menu.getByRole("menuitem", { name: "Hide" })).toBeFocused();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  const [button, opened] = [(await more.boundingBox())!, (await menu.boundingBox())!];
  expect(Math.abs(opened.x + opened.width - button.x - button.width)).toBeLessThanOrEqual(1);
  expect(opened.y - button.y - button.height).toBeCloseTo(4, 0);
  await expect(page.locator("#side")).toBeHidden(); // the menu is not a press on the card
  // Its own button, Escape and a press elsewhere close it.
  await more.click();
  await expect(menu).toBeHidden();
  await more.press("Enter");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();
  await more.click();
  await page.locator("h1").click();
  await expect(menu).toBeHidden();
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  await menu.getByRole("menuitem", { name: "Hide" }).click();
  await expect(card(page, 1)).toHaveCount(0);
  await expect(page.locator("#hidden summary")).toContainText("1 hidden project");
});
