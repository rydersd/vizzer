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
  todos: questions.slice(0, 3).map(({ id, prompt, url, reason }) => ({ id, prompt, url, reason, blocking: false })),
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
