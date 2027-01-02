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

  const side = page.locator("#side");
  const show = (name: string) => page.locator("#projects .project").getByRole("button", { name, exact: true }).click();
  await show("Busy");
  await expect(side.locator(".todos a")).toHaveCount(3);
  await expect(side.locator(".todos")).toContainText("and 2 more");
  await show("Own");
  await expect(side.locator(".todos")).toContainText("Nothing waiting for you");
  await show("Lost");
  await expect(side.locator(".todos")).toContainText("unknown story: story:gone");
  await show("Own");
  await expect(side).toContainText("Own copy of the engine, 0.12");
  await show("Busy");
  await expect(side).not.toContainText("Own copy of the engine");
  // An unknown figure is said in words, never as zero.
  await expect(side).toContainText("shipped in 7 days: unknown");

  // The full list is there, folded, below the projects.
  const all = page.locator("details#questions");
  await expect(all.locator("> summary")).toHaveText("All 7 open questions");
  await expect(all.getByRole("heading", { name: /Busy/ })).toBeHidden();
  expect((await all.boundingBox())!.y).toBeLessThan((await page.locator("#projects").boundingBox())!.y);

  // A prompt stays on one line, however long it is.
  const todo = side.locator(".todos a").first();
  expect((await todo.boundingBox())!.height).toBeLessThanOrEqual(48);

  // Every control can be reached by keyboard, is big enough, and says what it is.
  for (const control of await page.locator("#projects a, #projects button").all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(32);
    expect(box.width).toBeGreaterThanOrEqual(32);
  }
  await expect(page.getByRole("navigation", { name: "Views of Busy" }).getByRole("link")).toHaveText(["Map", "Dashboard", "Roadmap"]);

  for (const width of [760, 390]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }

  // A stopped project is started first, then the to-do opens its own story.
  await page.keyboard.press("Escape");
  await show("Asleep");
  const later = side.locator(".todos button");
  await later.focus();
  await page.keyboard.press("Enter");
  await page.waitForURL("**/opened.html#constellation?story=later");

  // The same for one of its views.
  asleep.state = "stopped";
  (asleep as { url: string | null }).url = null;
  asleep.views = views(null, "constellation", "dashboard", "roadmap");
  await page.goto("/hub.html");
  await show("Asleep");
  await side.getByRole("button", { name: "Roadmap", exact: true }).click();
  await page.waitForURL("**/opened.html#roadmap");

  await page.goto("/hub.html");
  await show("Busy");
  await side.locator(".todos a").nth(1).click();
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
  const side = page.locator("#side");
  const show = (name: string) => page.locator("#projects .project").getByRole("button", { name, exact: true }).click();
  const fold = page.locator("details#questions > summary");

  // What could not be read is never a zero.
  await expect(fold).toHaveText("Open questions could not be read");
  await show("Broken");
  await expect(side.locator(".todos")).toContainText("a file could not be read");
  await expect(side.locator(".todos")).not.toContainText("Nothing waiting");
  projects = all;
  await expect(fold).toHaveText("At least 4 open questions", { timeout: 10_000 });

  // The count leads to the first question, every block names its engine, and a to-do that
  // can only open the map says so.
  await show("Listed");
  await expect(page.locator("#projects .project").getByRole("link", { name: "1 open question in Listed" })).toHaveAttribute("href", /story=a$/);
  await expect(side).toContainText("Shared engine 0.8.40");
  await show("Plain");
  await expect(side.locator(".todos")).toContainText("Opens the map");

  // A new question that goes first moves the others down; focus stays on the one it was on.
  await show("Listed");
  const kept = side.locator(".todos a", { hasText: "Which way for a?" });
  await kept.focus();
  const urgent = asked("urgent", `${base}#constellation?story=urgent`);
  listed.questions.unshift(urgent);
  listed.todos.unshift({ id: "urgent", storyId: "story:a", prompt: urgent.prompt, url: urgent.url, reason: "", blocking: true });
  await expect(side.locator(".todos a")).toHaveCount(2, { timeout: 10_000 });
  await expect(kept).toBeFocused();

  // Two questions with one id each open their own story.
  await show("Twins");
  await side.getByRole("button", { name: "About story:second" }).click();
  await page.waitForURL("**/opened.html#constellation?story=story:second");
});

test("a question unfolds in place and stays open while the page updates", async ({ page }) => {
  const base = "/opened.html";
  const first = { ...asked("first", `${base}#constellation?story=first`), default: "Take the small path.",
    options: [{ id: "small", label: "Small", tradeoff: "Less reach." }, { id: "whole", label: "Whole", tradeoff: "More work." }],
    recommendation: { optionId: "small", rationale: "It is reversible." } };
  let projects = [project("Busy", [first], base)];
  await page.route("**/opened.html", (route) => route.fulfill({ contentType: "text/html", body: "<h1>opened</h1>" }));
  await page.route("**/api/projects", (route) => route.fulfill({ json: { projects, addCommand: "", watchCommand: null, summary: null } }));
  await page.goto("/hub.html");
  await page.locator("details#questions > summary").click();
  const question = page.locator("#question-groups details.question", { hasText: "Which way for first?" });
  await expect(question.getByText("Less reach.")).toBeHidden();
  await question.locator("summary").click();

  // A second question arrives; the one being read keeps its details in view.
  projects = [project("Busy", [asked("second", `${base}#constellation?story=second`), first], base)];
  await expect(page.locator("#question-groups details.question")).toHaveCount(2, { timeout: 10_000 });
  await expect(question).toHaveAttribute("open", "");
  for (const text of ["Small: Less reach.", "Whole: More work.", "Small: It is reversible.", "Take the small path."])
    await expect(question.getByText(text)).toBeVisible();
  await expect(page.locator("#question-groups details.question[open]")).toHaveCount(1);
  await question.getByRole("link", { name: "Answer in Busy" }).click();
  await page.waitForURL("**/opened.html#constellation?story=first");
});
