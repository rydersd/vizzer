import { expect, test } from "@playwright/test";

// Story: product-spec/stories/hub-project-dashboard.md
const views = (url: string | null, ...ids: string[]) =>
  ids.map((id) => ({ id, label: id === "constellation" ? "Map" : id[0].toUpperCase() + id.slice(1), url: url && `${url}#${id}` }));
const asked = (id: string, url: string | null, reason = "") => ({
  id, storyId: "story:a", storyStatus: "known", prompt: `Which way for ${id}? `.repeat(12).trim(), options: [],
  recommendation: {}, default: "", folder: "", reason, url, openedAt: null,
});
const project = (name: string, questions: ReturnType<typeof asked>[], url: string | null) => ({
  id: name.toLowerCase(), name, family: "", hidden: false, root: `/code/${name}`,
  engineVersion: name === "Own" ? "0.12" : "shared 0.8.40", state: url ? "running" : "stopped", url, detail: "",
  data: "fresh", ageDays: 0, lastRefreshed: null, watch: true, release: null, shipped: 1, total: 4, inProgress: 2,
  blocked: 0, bugs: 1, shippedRecently: null, openQuestions: questions.length, questions, questionError: "",
  questionUrl: null, refreshError: "", moreQuestions: Math.max(0, questions.length - 3),
  todos: questions.slice(0, 3).map(({ id, storyId, prompt, url, reason }) => ({ id, storyId, prompt, url, reason, blocking: false })),
  views: views(url, "constellation", "dashboard", "roadmap"),
});

test("the first screen is projects with to-dos, and a to-do opens its story", async ({ page }) => {
  const base = "/opened.html";
  const ids = ["one", "two", "three", "four", "five"];
  const busy = project("Busy", ids.map((id) => asked(id, `${base}#constellation?story=${id}`)), base);
  const lost = project("Lost", [asked("lost", null, "unknown story: story:gone")], base);
  const asleep = project("Asleep", [asked("later", null)], null);
  const own = project("Own", [], base);
  const projects = [busy, lost, asleep, own];
  await page.route("**/opened.html", (route) => route.fulfill({ contentType: "text/html", body: "<h1>opened</h1>" }));
  await page.route("**/api/projects", (route) => route.fulfill({ json: {
    projects, addCommand: "", watchCommand: null, summary: {
      projects: 4, oldOrNoData: 0, openQuestions: { value: 7, projects: 4 },
      inProgress: { value: 8, projects: 4 }, shippedRecently: { value: null, projects: 0 } } } }));
  await page.route("**/api/projects/asleep/open", (route) => {
    asleep.state = "running";
    (asleep as { url: string | null }).url = base;
    asleep.views = views(base, "constellation", "dashboard", "roadmap");
    asleep.questions[0].url = asleep.todos[0].url = `${base}#constellation?story=later`;
    return route.fulfill({ status: 202, json: {} });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/hub.html");

  const block = (name: string) => page.locator("#projects .project", { has: page.getByRole("heading", { name, exact: true }) });
  await expect(block("Busy").locator(".todos a")).toHaveCount(3);
  await expect(block("Busy").locator(".todos")).toContainText("and 2 more");
  await expect(block("Own").locator(".todos")).toContainText("Nothing waiting for you");
  await expect(block("Lost").locator(".todos")).toContainText("unknown story: story:gone");
  await expect(block("Own")).toContainText("Own copy of the engine, 0.12");
  await expect(block("Busy")).not.toContainText("Own copy of the engine");
  // An unknown figure is said in words, never as zero.
  await expect(block("Busy")).toContainText("shipped in 7 days: unknown");

  // The full list is there, folded, below the projects.
  const all = page.locator("details#questions");
  await expect(all.locator("> summary")).toHaveText("All 7 open questions");
  await expect(all.getByRole("heading", { name: /Busy/ })).toBeHidden();
  expect((await all.boundingBox())!.y).toBeGreaterThan((await block("Own").boundingBox())!.y);

  // A prompt stays on one line, however long it is.
  const todo = block("Busy").locator(".todos a").first();
  expect((await todo.boundingBox())!.height).toBeLessThanOrEqual(48);

  // Every control can be reached by keyboard, is big enough, and says what it is.
  for (const control of await page.locator("#projects a, #projects button").all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
  }
  await expect(page.getByRole("navigation", { name: "Views of Busy" }).getByRole("link")).toHaveText(["Map", "Dashboard", "Roadmap"]);

  for (const width of [760, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }

  // A stopped project is started first, then the to-do opens its own story.
  const later = block("Asleep").locator(".todos button");
  await later.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL("**/opened.html#constellation?story=later");

  // The same for one of its views.
  asleep.state = "stopped";
  (asleep as { url: string | null }).url = null;
  asleep.views = views(null, "constellation", "dashboard", "roadmap");
  await page.goto("/hub.html");
  await block("Asleep").getByRole("button", { name: "Roadmap", exact: true }).click();
  await page.waitForURL("**/opened.html#roadmap");

  await page.goto("/hub.html");
  await block("Busy").locator(".todos a").nth(1).click();
  await page.waitForURL("**/opened.html#constellation?story=two");
});

test("a to-do keeps its place and its story while the list changes", async ({ page }) => {
  const base = "/opened.html";
  const same = (story: string, url: string | null) => ({ ...asked("same", url), storyId: story, prompt: `About ${story}` });
  const twins = project("Twins", [same("story:first", null), same("story:second", null)], null);
  const plain = project("Plain", [{ ...asked("mapped", null) }], base);
  const broken = { ...project("Broken", [], base), openQuestions: null, moreQuestions: null, questionError: "a file could not be read" };
  const listed = { ...project("Listed", [asked("a", `${base}#constellation?story=a`)], base), questionUrl: `${base}#constellation?story=a` };
  const all = [twins, plain, broken, listed];
  let projects: unknown[] = [broken];
  await page.route("**/opened.html", (route) => route.fulfill({ contentType: "text/html", body: "<h1>opened</h1>" }));
  await page.route("**/api/projects", (route) => route.fulfill({ json: { projects, addCommand: "", watchCommand: null, summary: null } }));
  await page.route("**/api/projects/twins/open", (route) => {
    twins.state = "running";
    (twins as { url: string | null }).url = base;
    twins.questions.forEach((question, nth) => {
      question.url = twins.todos[nth].url = `${base}#constellation?story=${question.storyId}`;
    });
    return route.fulfill({ status: 202, json: {} });
  });
  await page.goto("/hub.html");
  const block = (name: string) => page.locator("#projects .project", { has: page.getByRole("heading", { name, exact: true }) });
  const fold = page.locator("details#questions > summary");

  // What could not be read is never a zero.
  await expect(fold).toHaveText("Open questions could not be read");
  await expect(block("Broken").locator(".todos")).toContainText("a file could not be read");
  await expect(block("Broken").locator(".todos")).not.toContainText("Nothing waiting");
  projects = all;
  await expect(fold).toHaveText("At least 4 open questions", { timeout: 10_000 });

  // The count leads to the first question, every block names its engine, and a to-do that
  // can only open the map says so.
  await expect(block("Listed").getByRole("link", { name: "1 open question in Listed" })).toHaveAttribute("href", /story=a$/);
  await expect(block("Listed")).toContainText("Shared engine 0.8.40");
  await expect(block("Plain").locator(".todos")).toContainText("Opens the map");

  // A new question that goes first moves the others down; focus stays on the one it was on.
  const kept = block("Listed").locator(".todos a", { hasText: "Which way for a?" });
  await kept.focus();
  const urgent = asked("urgent", `${base}#constellation?story=urgent`);
  listed.questions.unshift(urgent);
  listed.todos.unshift({ id: "urgent", storyId: "story:a", prompt: urgent.prompt, url: urgent.url, reason: "", blocking: true });
  await expect(block("Listed").locator(".todos a")).toHaveCount(2, { timeout: 10_000 });
  await expect(kept).toBeFocused();

  // Two questions with one id each open their own story.
  await block("Twins").getByRole("button", { name: "About story:second" }).click();
  await page.waitForURL("**/opened.html#constellation?story=story:second");
});
