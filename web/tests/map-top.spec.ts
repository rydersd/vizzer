import { expect, test, type Browser, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";
import { sameAtEveryStep, seen, type Step } from "./map-steps";

// Story: product-spec/stories/react-migration-constellation.md
// The top bar and the boxes around the map. Each test does the same things on the page before the
// migration and on today's, and compares everything shown in these areas after every step.
test.use({ actionTimeout: 4_000 });
const PAGES = { before: "/legacy/map-top.html", now: "/map-top.html" } as const;
const BAR = ["#top", "#search", "#viewempty"];
const HISTORY = ["#historydock", "#historyisolation", "#dossier.open #dossieridentity", "#dossier.open #dbody", "#dossier.open #dossierfooter"];

declare const DATA: { nodes: { id: string }[]; work: unknown[] };
declare const P: { x: number; y: number }[];
declare const RENDER_ID: string;
declare function openNode(index: number): void;
declare function renderWorkQueue(): void;

const noon = Date.parse("2026-12-23T12:00:00Z") / 1000;
const session = (id: string, provider: string, title: string, model: string | null, extra = {}) => ({
  id, provider, title, model, cwd: "/work/<ink>", branch: "main", updates: 4, actions: 9,
  observedSpanSeconds: 5400, last: noon - 600, sourceName: "log <a>", ...extra });
const HISTORY_NOW = {
  sessions: [
    session("codex:aaaaaaaa-1111", "Codex", "Ink & <wash>", "gpt-5.6-sol"),
    session("claude:bbbbbbbb-2222", "Claude", "Paper", "claude-opus-5", { observedSpanSeconds: 900 }),
    session("codex:x:agent:cccccccccccc3333", "Codex", "No model", null, { cwd: "", branch: "" }),
  ],
  references: [
    { session: "codex:aaaaaaaa-1111", storyId: "story:full-03", timestamp: noon - 7200, event: "e1", eventStoryCount: 1 },
    { session: "codex:aaaaaaaa-1111", storyId: "story:full-04", timestamp: noon - 3600, event: "e2", eventStoryCount: 1 },
    { session: "claude:bbbbbbbb-2222", storyId: "story:full-05", timestamp: noon - 80 * 3600, event: "e3", eventStoryCount: 1 },
  ],
  refreshing: false, lastScan: "2026-12-23T11:59:00Z", error: null,
};
const runner = (name: string, state: string, extra = {}) => ({
  name, state, lane: "mac", labels: ["mac", "a <label>"], online: state !== "offline", inPool: state !== "out-of-pool", ...extra });
const FLEET = { available: true, ageSeconds: 5, runners: [
  runner("mini", "busy", { job: { workflow: "checks", name: "unit <a>", pr: 17, startedAt: "2026-12-23T11:58:00Z" } }),
  runner("studio", "idle"),
  runner("old", "offline", { lane: "", labels: [], lastSeenOnline: "2026-12-23T11:00:00Z" }),
  runner("spare", "out-of-pool"),
] };
const machine = (name: string, extra = {}) => ({ name, cpuPercent: 41.6, online: true,
  memory: { usedBytes: 12 * 1073741824, totalBytes: 64 * 1073741824 }, gpus: [{ utilizationPercent: 7 }], ...extra });

/** A stand-in for `vizzer serve` that can answer differently later, refuse, or be away. */
class Service {
  replies: Record<string, unknown> = {
    "/api/cluster-load": { source: "off" }, "/api/runners": FLEET, "/api/work-history": HISTORY_NOW };
  sent: string[] = [];
  asked: string[] = [];
  work: unknown[] | null = null;
  hold: Promise<void> | null = null;

  constructor(private page: Page) {}

  async start(): Promise<void> {
    const renderId = await this.page.evaluate(() => RENDER_ID);
    const common = { renderId, csrfToken: "token-1" };
    this.replies = { ...this.replies,
      "/api/questions": { ...common, revision: 7, questions: [], decisions: [] },
      "/api/plan": { ...common, overlay: { revision: 2, state: { promote: [], defer: [], order: [] } } },
      "/api/discussions": { ...common, queue: { revision: 3, queues: { codex: [], claude: [] }, requests: [] } } };
    await this.page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url()), path = decodeURIComponent(url.pathname);
      if (route.request().method() !== "GET") {
        this.sent.push(`${route.request().method()} ${path} ${route.request().headers()["x-vizzer-csrf"]}`);
        await this.hold;
      } else this.asked.push(path + url.search);
      const reply = this.replies[url.searchParams.has("session") && path === "/api/work-history" ? "session" : path];
      if (reply === undefined) return route.fulfill({ status: 404, json: { error: "off" } });
      if (reply instanceof Error) return route.fulfill({ status: 503, json: { error: reply.message } });
      return route.fulfill({ json: typeof reply === "function" ? reply(url.searchParams) : reply });
    });
    // The page asks for itself once a minute to see whether its live work changed.
    await this.page.route("**/map-top.html", async (route) => {
      if (route.request().resourceType() !== "fetch" || !this.work) return route.continue();
      const data = await this.page.evaluate(() => DATA);
      return route.fulfill({ contentType: "text/html", body: `const DATA=${JSON.stringify({ ...data, work: this.work })};\nconst esc =` });
    });
  }
}

async function openTop(page: Page, path: string, served = true, change?: (service: Service) => void): Promise<[Page, Service]> {
  const service = new Service(page);
  await openDeterministicConstellation(page, path, "light");
  if (served) {
    await service.start();
    change?.(service);
    await page.reload();
    await page.clock.runFor(50);
    await page.waitForLoadState("networkidle");
  }
  return [page, service];
}

async function same(browser: Browser, areas: string[], steps: Step<Service>[], options: { served?: boolean; change?: (service: Service) => void } = {}) {
  // Pages of one context share one stopped clock, so each page gets a context of its own.
  const contexts = [await browser.newContext(), await browser.newContext()];
  const [before, now] = await Promise.all(contexts.map(async (context, at) => {
    const page = await context.newPage();
    page.setDefaultTimeout(4_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    return openTop(page, at ? PAGES.now : PAGES.before, options.served, options.change);
  }));
  await sameAtEveryStep(before, now, areas, steps);
  await Promise.all(contexts.map((context) => context.close()));
}

const reveal = async (page: Page, selector: string) => {
  const menu = selector.startsWith("#chips") ? "#filtermenu" : /#themechoice|#sidebartype|#background-open/.test(selector) ? "#lookmenu" : "";
  if (menu && await page.locator(menu).count() && !await page.locator(menu).evaluate((node: HTMLDetailsElement) => node.open)) {
    await page.locator(`${menu} > summary`).click();
    // The old page had no menu to open, so opening one here must not leave the focus behind.
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  }
};
const click = (selector: string, nth = 0) => async (page: Page) => { await reveal(page, selector); await page.locator(selector).nth(nth).click(); };
// For what the live-work box may cover.
const push = (selector: string) => (page: Page) => page.locator(selector).first().evaluate((node) => (node as HTMLElement).click());
const later = (ms: number) => (page: Page) => page.clock.runFor(ms);
const key = (name: string) => (page: Page) => page.keyboard.press(name);
const story = (id: string) => (page: Page) => page.evaluate((name) => openNode(DATA.nodes.findIndex((node) => node.id === name)), id);
const hover = (selector: string, nth = 0) => async (page: Page) => {
  await reveal(page, selector);
  const box = (await page.locator(selector).nth(nth).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
};
const press = (selector: string, nth = 0) => async (page: Page) => { await hover(selector, nth)(page); await page.mouse.down(); };
const release = async (page: Page) => page.mouse.up();
const pick = (selector: string, value: string) => async (page: Page) => { await reveal(page, selector); await page.locator(selector).selectOption(value); };
const answer = (path: string, reply: unknown) => async (_: Page, service: Service) => { service.replies[path] = reply; };
const all = (...acts: ((page: Page, service: Service) => Promise<unknown>)[]) => async (page: Page, service: Service) => {
  for (const act of acts) await act(page, service);
};

test("counts_states_and_releases_follow_every_click", async ({ browser }) => {
  await same(browser, [...BAR, "#viewpanel"], [
    ["one state off", click("#chips [data-group]", 0)],
    ["another state off", click("#chips [data-group]", 1)],
    ["and on again", click("#chips [data-group]", 1)],
    ["a release off", click("#chips .seg:not([role]) button", 1)],
    ["owner questions only", click("#questionfilter")],
    ["all stories again", click("#questionfilter")],
    ["releases reset", click("#chips .clearx")],
    ["one role", click('#chips [aria-label="Item role"] button', 1)],
    ["another role", click('#chips [aria-label="Item role"] button', 2)],
    ["all roles", click('#chips [aria-label="Item role"] button', 0)],
    ["size by delivery", click("#chips > .chip:not([data-group])", 1)],
    ["the same size", click("#chips > .chip:not([data-group])", 1), "nothing changes"],
    ["size by time", click("#chips > .chip:not([data-group])", 0)],
    ["a lens off", click('#chips [aria-label="Graph lenses"] button', 1)],
    ["the lens on", click('#chips [aria-label="Graph lenses"] button', 1)],
    ["the completion view", (page) => page.evaluate(() => { location.hash = "#completion"; })],
    ["only one state, from the view", all(push("#viewpanel [data-view-group]"), (page) => page.evaluate(() => {
      // Here the old page left every state announced the wrong way round.
      if (location.pathname.startsWith("/legacy/")) document.querySelectorAll("#chips [data-group]").forEach((chip) => chip.setAttribute("aria-pressed", String(chip.classList.contains("on"))));
      else if ([...document.querySelectorAll("#chips [data-group]")].some((chip) => chip.getAttribute("aria-pressed") !== String(chip.classList.contains("on")))) throw new Error("A state is announced the wrong way round.");
    }))],
    ["only owner questions, from the view", push("#viewpanel button:not([data-view-group])")],
  ]);
});

test("holding_a_state_or_release_shows_only_that_one", async ({ browser }) => {
  await same(browser, BAR, [
    ["press a state", press("#chips [data-group]", 2)],
    ["not long enough", later(650), "nothing changes"],
    ["held", later(100)],
    ["the click after a hold is not a click", release, "nothing changes"],
    ["a normal click counts again", click("#chips [data-group]", 2)],
    ["press and slide off", all(press("#chips [data-group]", 1), hover("#searchinput"), later(900), release)],
    ["hold a release", all(press("#chips .seg:not([role]) button", 2), later(750), release)],
    ["reset", click("#chips .clearx")],
  ]);
});

test("search_counts_clears_and_says_when_nothing_is_left", async ({ browser }) => {
  await same(browser, BAR, [
    ["words", (page) => page.locator("#searchinput").fill("full story 0")],
    ["no match", (page) => page.locator("#searchinput").fill("nothing like this")],
    ["cleared", click("#searchclear")],
    ["words again", (page) => page.locator("#searchinput").pressSequentially("ink")],
    ["Escape", key("Escape")],
    ["Enter sends nothing", key("Enter"), "nothing changes"],
    ["every state off", async (page) => { await reveal(page, "#chips"); for (const chip of await page.locator("#chips [data-group]").all()) await chip.click(); }],
  ]);
});

test("themes_text_size_and_the_folded_list_are_remembered", async ({ browser }) => {
  const reload = async (page: Page) => { await page.reload(); await page.clock.runFor(50); await page.waitForLoadState("networkidle"); };
  await same(browser, ["#top", "#rail", "#railcollapsed", "#railresize"], [
    ["another theme", pick("#themechoice", "cyber")],
    // Today's page has a control of its own for light, dark and the computer's setting.
    ["the computer's theme", all(pick("#themechoice", "system"), async (page) => { const own = page.locator('#schemechoice [data-scheme="auto"]'); if (await own.count()) { await own.click(); await page.evaluate(() => (document.activeElement as HTMLElement).blur()); } })],
    // Bigger text now changes this bar as well; text-size.spec.ts covers what it does.
    ["bigger text and back", all(click("#sidebartype button", 2), click("#sidebartype button", 0))],
    ["wider list", all((page) => page.locator("#railresize").focus(), key("Shift+ArrowRight"))],
    ["list folded", (page) => page.locator("#railresize").dblclick()],
    ["kept over a reload, with the theme set at the start", reload],
    ["list shown", click("#showrail")],
  ]);
});

const IMAGE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9JQf8AAAAASUVORK5CYII=", "base64");

test("the_background_panel_takes_an_image_and_gives_it_back", async ({ browser }) => {
  const choose = (name: string, mimeType: string, buffer: Buffer) => (page: Page) => page.locator("#background-file").setInputFiles({ name, mimeType, buffer });
  const slide = (value: string) => (page: Page) => page.locator("#background-opacity").fill(value);
  await same(browser, ["#background-open", "#background-panel"], [
    ["opened", click("#background-open")],
    ["not an image", choose("notes.txt", "text/plain", Buffer.from("no"))],
    ["too large", choose("large.png", "image/png", Buffer.alloc(5 * 1024 * 1024 + 1))],
    ["broken", choose("broken.png", "image/png", Buffer.from("no"))],
    ["an image", choose("dot.png", "image/png", IMAGE)],
    ["stronger", slide("40")],
    ["Escape", key("Escape")],
    ["opened again", click("#background-open")],
    ["removed", click("#background-remove")],
    ["closed", click("#background-close")],
  ]);
});

test("a_slider_is_saved_once_when_it_is_let_go", async ({ context }) => {
  for (const path of Object.values(PAGES)) {
    const [page] = await openTop(await context.newPage(), path);
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      (window as any).saves = 0;
      IDBObjectStore.prototype.put = function (...value) { (window as any).saves += 1; return put.apply(this, value); };
    });
    const saves = () => page.evaluate(() => (window as any).saves);
    await reveal(page, "#background-open");
    await page.locator("#background-open").click();
    await page.locator("#background-file").setInputFiles({ name: "dot.png", mimeType: "image/png", buffer: IMAGE });
    await expect(page.locator("#background-remove")).toBeEnabled();
    expect(await saves()).toBe(1);
    const slider = page.locator("#background-opacity");
    for (const value of ["30", "35", "40"]) await slider.evaluate((node: HTMLInputElement, to) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(node, to);
      node.dispatchEvent(new Event("input", { bubbles: true }));
    }, value);
    await expect(page.locator("#background-value")).toHaveText("40%");
    expect(await saves()).toBe(1);
    await slider.dispatchEvent("change");
    await expect.poll(saves).toBe(2);
  }
});

test("machine_load_shows_what_fits_and_folds_the_rest", async ({ browser }) => {
  const machines = [machine("Alpha <one>"), machine("Beta", { online: false, memory: null, gpus: [] }), machine("Gamma", { stale: true, cpuPercent: null }),
    machine("Delta", { gpus: [{ utilizationPercent: null }, { utilizationPercent: 80 }] })];
  await same(browser, ["#clusterload"], [
    ["four machines", all(answer("/api/cluster-load", { source: "ok", machines }), later(5000))],
    ["a narrow window", (page) => page.setViewportSize({ width: 700, height: 900 })],
    ["the folded ones", click("#clusterload summary")],
    ["a wide window", (page) => page.setViewportSize({ width: 1900, height: 900 })],
    ["two machines", all(answer("/api/cluster-load", { source: "ok", machines: machines.slice(0, 2) }), later(5000))],
    ["no answer", all(answer("/api/cluster-load", undefined), later(5000))],
  ]);
});

test("runners_say_how_they_are_and_open_a_card", async ({ browser }) => {
  await same(browser, ["#runners", "#runnercard"], [
    ["pointer on one", hover("#runners .runner", 0)],
    ["the card names the next one", hover("#runners .runner", 2)],
    ["the pointer may enter the card", all(hover("#runnercard"), later(400)), "nothing changes"],
    ["it closes a moment after leaving", all(hover("#searchinput"), later(400))],
    ["keyboard focus opens it", (page) => page.locator("#runners .runner").nth(1).focus()],
    ["new data keeps the focus and the card", all(answer("/api/runners", { ...FLEET, ageSeconds: 200, stale: true, runners: [
      FLEET.runners[1], { ...FLEET.runners[0], state: "idle", job: null }, runner("late", "busy", { jobError: "no <access>" })] }), later(90_000))],
    ["Escape closes the card", key("Escape")],
    ["its runner is gone", all((page) => page.locator("#runners .runner").nth(2).focus(), answer("/api/runners", { ...FLEET, runners: [FLEET.runners[1]] }), later(90_000))],
    ["not available", all(answer("/api/runners", { available: false, error: "GitHub <off>" }), later(90_000))],
    ["starting", all(answer("/api/runners", { loading: true }), later(90_000))],
    ["asked again soon", all(answer("/api/runners", FLEET), later(3000))],
    ["switched off", all(answer("/api/runners", undefined), later(90_000))],
  ]);
});

test("live_work_opens_stories_and_follows_new_records", async ({ browser }) => {
  const at = { startedAt: "2026-12-23T11:59:00Z", updatedAt: "2026-12-23T11:59:30Z", done: 0, total: 1 };
  await same(browser, ["#workqueue", "#dossier.open #dossieridentity"], [
    ["the team", click("#workqueue details summary")],
    // Left open, the old page closed it and dropped the focus every minute: live_work_keeps_an_open_team_over_its_minute.
    ["the team folded", async (page) => { await click("#workqueue details summary")(page); await page.evaluate(() => (document.activeElement as HTMLElement).blur()); }],
    ["a minute later", later(60_000)],
    ["its story", click("#workqueue [data-workqueue-story]", 1)],
    ["the next active story", key("ArrowRight")],
    ["the one before", key("ArrowLeft")],
    ["the latest work", key("ArrowDown")],
    ["other work", all(async (_, service) => { service.work = [{ ...at, n: 2, agent: "New <one>", task: "Draw", state: "active" }]; }, later(60_000))],
    ["no work", all(async (_, service) => { service.work = []; }, later(60_000))],
  ]);
});

test("trails_are_chosen_and_their_records_read", async ({ browser }) => {
  const event = (id: string, kind: string, text: string) => ({ id, kind, text, timestamp: noon - 600, line: 12 });
  const log = (query: URLSearchParams) => ({ markdown: `## Log\n\nAsked: **${query.get("kind")}** ${query.get("tool")} ${query.get("q")}`, matchingEvents: 320, totalEvents: 400,
    eventCount: Number(query.get("offset")) ? 20 : 300, tools: ["Read", "Write <a>"], path: "logs/<a>.md", nextOffset: Number(query.get("offset")) ? null : 300 });
  const change = (service: Service) => Object.assign(service.replies, {
    session: (query: URLSearchParams) => ({ total: 2, nextOffset: Number(query.get("offset")) ? null : 1,
      events: [Number(query.get("offset")) ? event("e2", "action", "Second") : event("e1", query.get("kind") || "any", "First <record>")] }),
    "/api/work-history/event": event("e1", "progress", "Risk: it may blur. The run failed because the disk was full. Next step: retry."),
    "/api/work-history/log": log });
  await same(browser, HISTORY, [
    ["all the logs", push("#historydetails")],
    ["one session", click("#dbody [data-hsession]")],
    ["what was asked of it", pick("#historykind", "guidance")],
    ["more of it", click("#historyolder")],
    ["one record", click("#dbody [data-hevent]")],
    ["back to its session", click("#dbody [data-hsession]")],
    ["its log", click("#dbody [data-hlog]")],
    ["only one tool", pick("#historylogtool", "Read")],
    // The old page dropped the focus when the results came.
    ["with words", all((page) => page.locator("#historylogsearch").fill("a <b>"), key("Enter"), later(10),
      (page) => page.evaluate(() => (document.activeElement as HTMLElement).blur()))],
    ["filters cleared", click("#historylogclear")],
    ["older records", click("#historylogolder")],
    ["newer records", click("#historylognewer")],
    ["back to the session", click("#dbody [data-hsession]")],
    ["a story takes the panel", story("story:full-03")],
    ["every trail again", click("#historyall")],
    ["one provider", pick("#historyprovider", "Claude")],
    ["one session of it", pick("#historysession", "claude:bbbbbbbb-2222")],
    ["a shorter trail", (page) => page.locator("#historylength").fill("5")],
    ["both providers", pick("#historyprovider", "")],
    ["new records by themselves", all(answer("/api/work-history", { ...HISTORY_NOW, sessions: HISTORY_NOW.sessions.slice(1), refreshing: true }), later(30_000))],
    ["not available", all(answer("/api/work-history", undefined), push("#historyrefresh"))],
  ], { change });
});

test("a_story_on_the_map_has_a_menu", async ({ browser }) => {
  const chosen = async (page: Page) => {
    // The live-work box would cover the story, and the right-click below would miss it.
    await page.evaluate(() => { DATA.work = []; renderWorkQueue(); });
    await page.evaluate((name) => openNode(DATA.nodes.findIndex((node) => node.id === name)), "story:full-03");
    await page.clock.runFor(3000);
    await page.locator("#cv").focus();
  };
  await same(browser, ["#dependencyexit", "#dossier.open #dossieridentity", "body > #nodemenu"], [
    ["a story", chosen],
    ["its menu by keyboard", key("Shift+F10")],
    ["next", key("ArrowDown")],
    ["and round to the last", all(key("ArrowUp"), key("ArrowUp"))],
    ["Escape goes back to the map", key("Escape")],
    ["its menu by mouse", async (page) => {
      const at = await page.evaluate(() => { const p = P[DATA.nodes.findIndex((node) => node.id === "story:full-03")]; return { x: p.x, y: p.y }; });
      await page.mouse.move(at.x, at.y);
      await page.clock.runFor(100);
      await page.mouse.click(at.x, at.y, { button: "right" });
    }],
    ["a click elsewhere", (page) => page.mouse.click(720, 860)],
    ["the menu again", all((page) => page.locator("#cv").focus(), key("Shift+F10"))],
    ["everything it depends on", (page) => page.locator("#nodemenu button", { hasText: "Show all dependencies" }).click()],
    ["every story again", click("#dependencyexit")],
  ]);
});

test("questions_that_need_repair_are_listed_and_open", async ({ browser }) => {
  await same(browser, ["#questionattention", "#dossier.open #dossieridentity"], [
    ["opened", click("#questionattention summary")],
    ["one of them", click("#questionattention [data-attention-open]")],
  ]);
});

test("the_panel_header_folds_to_a_strip_that_still_steps", async ({ browser }) => {
  const scroll = (top: number) => async (page: Page) => { await page.locator("#dbody").evaluate((node, y) => { node.scrollTop = y; }, top); await page.clock.runFor(50); };
  await same(browser, ["#dossierhead"], [
    ["a story with questions", story("story:full-03")],
    ["scrolled down", scroll(600)],
    ["the next question", click("#dossiersliver [data-sliver-step]", 1)],
    ["scrolled again", scroll(600)],
    ["the question before", click("#dossiersliver [data-sliver-step]", 0)],
    ["a story without questions", story("story:full-09")],
  ]);
});

test("a_service_from_another_build_offers_a_restart", async ({ context }) => {
  let go: () => void = () => {};
  const steps: Step<Service>[] = [
    ["refused", all(answer("/api/server/restart", new Error("Busy <now>")), click("#restart-service"))],
    ["on its way", async (page, service) => {
      service.hold = new Promise((resolve) => { go = resolve; });
      service.replies["/api/server/restart"] = { service: "ink <one>" };
      await page.locator("#restart-service").click();
    }],
    ["restarting", async (_, service) => { go(); await service.hold; expect(service.sent).toEqual(Array(2).fill("POST /api/server/restart token-1")); }],
  ];
  // Each page needs its own answer to be on its way, so the two run one after the other.
  const said: Record<string, string> = { refused: "Busy <now>", "on its way": "Checking the project service…", restarting: "Restarting" };
  const looks: string[][] = [];
  for (const path of Object.values(PAGES)) {
    const [page, service] = await openTop(await context.newPage(), path, true, (it) => {
      it.replies["/api/plan"] = { ...(it.replies["/api/plan"] as object), renderId: "another" };
    });
    const look = [await seen(page, ["#top"])];
    for (const [what, act] of steps) {
      await act(page, service);
      // Each step passes through "Checking…", so wait for the words it ends on.
      await expect(page.locator("#restart-service-status"), what).toContainText(said[what]);
      if (what !== "on its way") await page.waitForLoadState("networkidle");
      // The button is disabled while it asks; the browser drops its focus only if it draws in between.
      await page.locator("#restart-service").evaluate((button) => button.blur());
      look.push(await seen(page, ["#top"]));
    }
    looks.push(look);
  }
  expect(looks[1]).toEqual(looks[0]);
});

test("a_page_without_its_service_shows_the_same", async ({ browser }) => {
  await same(browser, [...BAR, "#clusterload", "#runners", "#workqueue", "#questionattention", ...HISTORY], [
    ["no logs to read", push("#historydetails")],
    ["owner questions only", click("#questionfilter")],
  ], { served: false });
});

test("the_top_bar_and_boxes_are_drawn_by_react", async ({ context }) => {
  const [page] = await openTop(await context.newPage(), PAGES.now, true, (service) => {
    service.replies["/api/cluster-load"] = { source: "ok", machines: [machine("Alpha")] };
  });
  await expect(page.locator("#clusterload .cluster-machine")).toBeVisible();
  await expect(page.locator("#runners .runner")).toHaveCount(4);
  await expect(page.locator("#historylegend span").first()).toBeVisible();
  for (const area of ["#meterlab", "#chips", "#clusterload", "#runners", "#workqueue", "#historylegend", "#historysession", "#questionattention"]) {
    const plain = await page.locator(`${area} *`).evaluateAll((nodes) => nodes
      .filter((node) => !node.closest(".attentionmark") && !Object.keys(node).some((name) => name.startsWith("__reactFiber$")))
      .map((node) => node.outerHTML.slice(0, 80)));
    expect.soft(plain, area).toEqual([]);
  }
});

test("a_redraw_keeps_the_same_elements", async ({ context }) => {
  for (const path of Object.values(PAGES)) {
    const [page] = await openTop(await context.newPage(), path);
    const kept = ["#questionfilter", '#chips [data-group="shipped"]', "#searchinput", "#historysession", "#themechoice"];
    await page.evaluate((names) => names.forEach((name) => { (document.querySelector(name) as any).kept = true; }), kept);
    await page.locator("#searchinput").fill("full");
    await reveal(page, "#chips");
    await page.locator("#chips [data-group]").nth(1).click();
    await page.locator("#questionfilter").click();
    await expect(page.locator("#questionfilter")).toBeFocused();
    await page.clock.runFor(60_000);
    expect(await page.evaluate((names) => names.filter((name) => !(document.querySelector(name) as any).kept), kept)).toEqual([]);
  }
});

test("live_work_keeps_an_open_team_over_its_minute", async ({ context }) => {
  // The page before the migration closed it every minute.
  const [page] = await openTop(await context.newPage(), PAGES.now);
  await page.locator("#workqueue details summary").first().click();
  await page.clock.runFor(60_000);
  await expect(page.locator("#workqueue time").first()).toContainText("m");
  await expect(page.locator("#workqueue details").first()).toHaveAttribute("open", "");
});

test("live_work_never_covers_an_open_menu", async ({ context }) => {
  const [page] = await openTop(await context.newPage(), PAGES.now);
  await expect(page.locator("#workqueue")).toBeVisible();
  await page.locator("#viewmenu > summary").click();
  // What a press on the middle of each menu item would reach.
  const covered = await page.locator("#viewmenu a:visible, #viewmenu button:visible").evaluateAll((items) => items.filter((item) => {
    const box = item.getBoundingClientRect();
    return !item.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }).map((item) => item.textContent));
  expect(covered).toEqual([]);
});
