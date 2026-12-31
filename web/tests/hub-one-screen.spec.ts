import { expect, test, type Page } from "@playwright/test";

// The hub on one screen: cards, the sidebar, and the owner's own order.
const LONG = "Published artwork keeps its identity and coordinate frame across every source edit and every later export";
const step = (n: number) => ({ id: `story:${n}`, title: n % 4 ? `Story ${n}` : `Story ${n}: ${LONG}`, reason: `Reason ${n}`, unblocks: n, url: `/opened#${n}`, placed: false });
const steps = Array.from({ length: 12 }, (_, n) => step(n));

function project(n: number) {
  return {
    id: `p${n}`, name: n % 3 ? `Project ${n}` : `Project ${n} with a very long descriptive name`, family: n % 2 ? "Family" : "", hidden: false,
    root: `/project/${n}`, state: n === 7 ? "stopped" : "running", url: "/opened", data: n === 5 ? "old" : "fresh", ageDays: n === 5 ? 49 : 0, lastRefreshed: null, watch: true,
    engineVersion: "1", release: { label: "R1", shipped: 3, total: 12 }, shipped: 1004, total: 1319,
    inProgress: 8, bugs: 3, blocked: 7, shippedRecently: 289, openQuestions: n % 2, questions: [], todos: [], moreQuestions: 0,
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
      const clip = part.closest<HTMLElement>(".card-head, .card-progress, .figures")?.getBoundingClientRect() ?? edge, box = part.getBoundingClientRect();
      if (box.top >= clip.bottom - 1) continue; // wrapped out of sight, on purpose
      const whole = box.left >= edge.left && box.right <= edge.right + 1 && box.top >= edge.top - 1 && box.bottom <= edge.bottom + 1;
      if (!whole || (part.scrollWidth > part.clientWidth + 1 && !part.closest("h2") && getComputedStyle(part).display !== "inline")) cut.push(`${(card as HTMLElement).dataset.id}: ${part.textContent}`);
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
    await page.setViewportSize({ width, height });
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
    await page.setViewportSize({ width, height });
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
  await page.setViewportSize({ width: 390, height: 844 });
  await name.press("Enter");
  expect(await side.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  expect(await side.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(side.getByRole("button", { name: "Close details" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(side).toBeHidden();
  await expect(name).toBeFocused();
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
  const box = async (id: string) => (await page.locator(`.side-steps li[data-id="${id}"]`).boundingBox())!;
  const from = await box("story:1"), to = await box("story:2");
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
  await page.setViewportSize({ width: 390, height: 844 });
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
