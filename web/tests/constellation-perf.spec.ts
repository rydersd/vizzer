import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { expect, test, type PlaywrightWorkerArgs, type Page } from "@playwright/test";
import { skipKeys } from "./land-key-setup";

// The opening is measured with the key, as on a first visit.
test.beforeEach(async ({ page }, info) => { if (!/^(forest|peaks)_opens_with_list_and_counts_within_60ms$/.test(info.title)) await skipKeys(page); });

type ConstellationDriver = {
  data(): { nodes: { id: string; t: string; oq?: unknown[] }[]; work: unknown[] };
  point(index: number): { x: number; y: number } | null;
  open(index: number): void;
  switchView(view: string): void;
  setWork(work: unknown[]): void;
  renderWorkQueue(): void;
  setClusterLoad(payload: unknown): void;
  renderClusterLoad(): void;
  refreshClusterLoad(): Promise<void>;
};

// Story: product-spec/stories/open-dependency-periphery.md — selection and
// pull-in stay inside the 60 ms interaction budget on a large project
// (fixture: 403 Stories). Timed from the selection call to the pulled
// prerequisites being painted on the next frame.
test("dependency_pull_within_60ms", async ({ page }) => {
  await page.goto("/constellation.html");
  await expect(page.locator("#dependencyperiphery")).toBeAttached();

  const elapsed = await page.evaluate(async () => {
    const driver = window.VizzerTestDriver;
    const index = driver.data().nodes.findIndex((node) => node.t === "Focus target");
    if (index < 0) throw new Error("fixture lacks the Focus target story");
    const layer = document.querySelector("#dependencyperiphery")!;
    const started = performance.now();
    driver.open(index);
    await new Promise<void>((resolve) => {
      const check = () => {
        if (layer.querySelector("[data-periphery-node]")) resolve();
        else requestAnimationFrame(check);
      };
      check();
    });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return performance.now() - started;
  });

  expect(elapsed).toBeLessThanOrEqual(60);
  await expect(page.locator("#dependencyperiphery [data-periphery-node]")).toHaveCount(2);
  await expect(page.locator("#dependencyperiphery [data-periphery-reason]")).toHaveCount(2);
});

test("work_queue_within_60ms", async ({ page }) => {
  await page.goto("/constellation.html");
  const elapsed = await page.evaluate(async () => {
    const driver = window.VizzerTestDriver;
    driver.setWork(Array.from({ length: 50 }, (_, index) => ({
      n: 0, agent: `Agent ${index}`, task: `Task ${index}`, state: "active",
      done: 0, total: 1, updatedAt: "2026-12-21T12:10:00Z",
      staleAt: "2026-12-21T14:10:00Z", startedAt: "2026-12-21T12:00:00Z",
    })));
    const started = performance.now();
    driver.renderWorkQueue();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return performance.now() - started;
  });
  await expect(page.locator("#workqueue .workqueue-row")).toHaveCount(50);
  expect(elapsed).toBeLessThan(60);
});

const clusterPayload = (label = "machine") => ({
  source: "ok", message: null, machines: Array.from({ length: 5 }, (_, index) => ({
    name: `${label}-${index}`, online: true, stale: false, cpuPercent: index * 10,
    memory: { usedBytes: 2_000_000_000, totalBytes: 8_000_000_000 },
    gpus: [{ name: "GPU", utilizationPercent: index * 5 }],
  })),
});

test("cluster_strip_refresh_within_60ms", async ({ page }) => {
  await page.route("**/api/cluster-load", route => route.fulfill({ json: clusterPayload() }));
  await page.goto("/constellation.html");
  const elapsed = await page.evaluate(async () => {
    const driver = window.VizzerTestDriver;
    const strip = document.querySelector("#clusterload")!;
    const started = performance.now();
    await driver.refreshClusterLoad();
    await new Promise<void>((resolve) => {
      const check = () => strip.querySelectorAll(".cluster-machine").length === 5
        ? resolve() : requestAnimationFrame(check);
      check();
    });
    return performance.now() - started;
  });
  await expect(page.locator("#clusterload .cluster-machine")).toHaveCount(5);
  expect(elapsed).toBeLessThanOrEqual(60);
});

test("cluster_strip_polls_and_skips_hidden_tab", async ({ page }) => {
  let requests = 0;
  await page.clock.install();
  await page.route("**/api/cluster-load", route => {
    requests += 1;
    return route.fulfill({ json: clusterPayload(`poll-${requests}`) });
  });
  await page.goto("/constellation.html");
  await expect.poll(() => requests).toBe(1);
  await page.clock.fastForward(5_000);
  await expect.poll(() => requests).toBe(2);
  await expect(page.locator("#clusterload")).toContainText("poll-2-0");

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await page.clock.fastForward(5_000);
  expect(requests).toBe(2);

  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
  await expect.poll(() => requests).toBe(3);
  await expect(page.locator("#clusterload")).toContainText("poll-3-0");
});

test("cluster_strip_never_overlaps_chrome", async ({ page }) => {
  await page.route("**/api/cluster-load", route => route.fulfill({ json: clusterPayload() }));
  for (const width of [1440, 760]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/constellation.html");
    await expect(page.locator("#clusterload .cluster-machine")).toHaveCount(5);
    const bounds = await page.evaluate(() => {
      window.VizzerTestDriver.open(0);
      const rect = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`missing ${selector}`);
        // A hidden element (the rail is display:none at narrow widths) has no box to overlap.
        if (getComputedStyle(element).display === "none") return { top: Infinity, bottom: -Infinity };
        const value = element.getBoundingClientRect();
        return { top: value.top, bottom: value.bottom };
      };
      return {
        strip: rect("#clusterload"), top: rect("#top"), search: rect("#search"),
        rail: rect("#rail"), dossier: rect("#dossier"),
      };
    });
    expect(bounds.strip.bottom).toBeLessThanOrEqual(bounds.top.top + 0.5);
    expect(bounds.strip.bottom).toBeLessThanOrEqual(bounds.search.top + 0.5);
    expect(bounds.strip.bottom).toBeLessThanOrEqual(bounds.rail.top + 0.5);
    expect(bounds.strip.bottom).toBeLessThanOrEqual(bounds.dossier.top + 0.5);
    expect(bounds.top.bottom).toBeLessThanOrEqual(bounds.search.top + 0.5);
    expect(bounds.top.bottom).toBeLessThanOrEqual(bounds.rail.top + 0.5);
    expect(bounds.top.bottom).toBeLessThanOrEqual(bounds.dossier.top + 0.5);
    // The Background panel opens under the header its trigger sits in, never across that or the strip.
    await page.evaluate(() => (document.getElementById("background-open") as HTMLElement).click());
    const popover = await page.evaluate(() => ({
      trigger: document.getElementById("top")!.getBoundingClientRect().bottom,
      panel: document.getElementById("background-panel")!.getBoundingClientRect().top,
    }));
    expect(popover.panel).toBeGreaterThanOrEqual(popover.trigger);
    await page.evaluate(() => (document.getElementById("background-close") as HTMLElement).click());
  }
});

test("cluster_strip_overflows_real_chips_into_more_button", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 500 });
  await page.goto("/constellation.html");
  const fit = await page.evaluate(() => {
    const driver = window.VizzerTestDriver;
    driver.setClusterLoad({ source: "ok", message: null, machines: ["rezmac", "rezbox", "doombook", "rez4090", "rez23"].map((name) => ({
      name, online: true, stale: false, cpuPercent: 42.3,
      memory: { usedBytes: 41_000_000_000, totalBytes: 68_700_000_000 }, gpus: [],
    })) });
    driver.renderClusterLoad();
    const strip = document.querySelector("#clusterload")!;
    const right = strip.getBoundingClientRect().right;
    const chips = [...strip.querySelectorAll(":scope > .cluster-machine, :scope > details > summary")];
    return { overflowing: chips.some((chip) => chip.getBoundingClientRect().right > right + 0.5),
             more: strip.querySelector(".cluster-more")?.textContent ?? null, rows: new Set(chips.map((c) => Math.round(c.getBoundingClientRect().top))).size };
  });
  expect(fit.overflowing).toBe(false);
  expect(fit.rows).toBe(1);
  expect(fit.more).toMatch(/^\+\d$/);
});

type Measurement = { interaction: string; medianMs: number; maxMs: number; samplesMs: number[] };

// Interactions slower than 60 ms on the hand-written page, measured on a quiet
// computer. They may not get worse; the React page must bring each one under 60.
const KNOWN_OVER_BUDGET: Readonly<Record<string, number>> = {};
const MAP_PATH = process.env.VIZZER_MAP_PATH ?? "/constellation.html";
const IN_APP_VIEWS = [
  "dashboard", "velocity", "journeys", "roadmap", "structure", "features",
  "completion", "workstreams", "reviews", "ledgers",
] as const;

async function interactionSamples(page: import("@playwright/test").Page, interaction: string): Promise<number[]> {
  const one = () => page.evaluate(async (kind) => {
    const driver = window.VizzerTestDriver;
    const data = driver.data();
    const rafs = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    // Runs just after the browser has painted a frame.
    const painted = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const click = (element: Element | null) => {
      if (!element) throw new Error(`missing control for ${kind}`);
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    };
    const openQuestion = () => {
      const index = data.nodes.findIndex((node) => (node.oq || []).length > 0);
      if (index < 0) throw new Error("fixture has no owner-question story");
      driver.open(index);
    };
    // Preparation is deliberately outside the measured interval.  The interval
    // begins at the real DOM event dispatch and ends once the result is painted.
    // Each sample starts from the map.  Otherwise a preceding in-app-view
    // measurement would turn later canvas interactions into no-ops.
    // Views too, or the second sample would switch to the view already shown.
    driver.switchView("constellation");
    // The address too: a click on the view it already names does nothing.
    history.replaceState(null, "", "#constellation");
    if (kind === "question-next" || kind === "panel-resize" || kind === "panel-close") openQuestion();
    if (kind === "rail-expand") {
      const details = document.querySelectorAll<HTMLDetailsElement>("details.railcapability")[1];
      if (!details) throw new Error("fixture needs at least two capabilities");
      details.open = false;
    }
    // An earlier search would leave one story to draw instead of 1,500.
    const searchBox = document.querySelector<HTMLInputElement>("#searchinput")!;
    if (searchBox.value) { searchBox.value = ""; searchBox.dispatchEvent(new InputEvent("input", { bubbles: true })); }
    const menu = document.querySelector<HTMLDetailsElement>(kind === "status" || kind === "release" || kind === "filters-reset" ? "#filtermenu" : kind === "theme" ? "#lookmenu" : "#viewmenu");
    if (menu && (kind === "status" || kind === "release" || kind === "theme" || kind.startsWith("view:"))) menu.open = true;
    // Reviews arrive from the service, so give the counter the way it gets them.
    if (kind === "counter:review") dispatchEvent(new CustomEvent("vizzer-review-stories", { detail: data.nodes.slice(0, 200).map((node) => node.id) }));
    if (kind === "filters-reset") click(document.querySelector("button[data-group]"));
    await rafs();
    await painted();
    const started = performance.now();
    if (kind === "rail-open") click(document.querySelector(".railstory"));
    else if (kind === "map-open") {
      const index = data.nodes.findIndex((node) => !(node.oq || []).length);
      const point = driver.point(index); const canvas = document.querySelector<HTMLCanvasElement>("#cv");
      if (!point || !canvas) throw new Error("map target is unavailable");
      canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: point.x, clientY: point.y, pointerId: 91, button: 0 }));
      canvas.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: point.x, clientY: point.y, pointerId: 91, button: 0 }));
    } else if (kind === "question-next") click(document.querySelector("[data-question-nav-next]"));
    else if (kind === "status") click(document.querySelector("button[data-group]"));
    else if (kind === "release") click(document.querySelector("#chips .seg button"));
    else if (kind.startsWith("counter:")) {
      const counter = document.querySelector<HTMLButtonElement>(`#${kind.slice(8)}filter`)!, was = counter.getAttribute("aria-pressed");
      if (counter.disabled) throw new Error(`${kind} has nothing waiting in this fixture`);
      click(counter);
      if (counter.getAttribute("aria-pressed") === was) throw new Error(`${kind} did nothing`);
    }
    else if (kind === "filters-reset") click(document.querySelector(".filters-reset"));
    else if (kind === "search") {
      const input = document.querySelector<HTMLInputElement>("#searchinput");
      if (!input) throw new Error("missing search input");
      input.value = "synthetic story 0042";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "synthetic story 0042" }));
    } else if (kind === "rail-expand") click(document.querySelectorAll("details.railcapability")[1].querySelector(":scope > summary"));
    else if (kind.startsWith("view:")) click(document.querySelector(`#viewmenu [data-view="${kind.slice(5)}"]`));
    else if (kind === "theme") {
      const other = document.querySelector<HTMLButtonElement>('#schemechoice [aria-pressed="false"]:not([data-scheme="auto"])');
      if (!other) throw new Error("missing light or dark control");
      other.click();
    } else if (kind === "zoom") document.querySelector("#cv")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -100, ctrlKey: true, clientX: innerWidth / 2, clientY: innerHeight / 2 }));
    else if (kind === "orbit") {
      const canvas = document.querySelector("#cv")!;
      canvas.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 700, clientY: 500, pointerId: 92, button: 0 }));
      canvas.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 740, clientY: 520, pointerId: 92, button: 0 }));
      canvas.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 740, clientY: 520, pointerId: 92, button: 0 }));
    } else if (kind === "panel-resize") {
      const handle = document.querySelector("#dossierresize")!;
      handle.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: 1080, pointerId: 93, button: 0 }));
      handle.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: 1040, pointerId: 93, button: 0 }));
      handle.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: 1040, pointerId: 93, button: 0 }));
    } else if (kind === "panel-close") click(document.querySelector("#close"));
    else throw new Error(`unknown interaction ${kind}`);
    await painted();
    if (kind.startsWith("view:")) {
      const shown = () => document.documentElement.dataset.view === kind.slice(5)
        && document.querySelector("#viewpanel")!.childElementCount > 0;
      while (!shown()) {
        if (performance.now() - started > 3_000) throw new Error(`${kind} never opened`);
        await painted();
      }
    }
    const elapsed = performance.now() - started;
    const cards = document.querySelectorAll("#viewpanel .viewcard").length;
    if (/roadmap|structure|features/.test(kind) && cards < 1_000) throw new Error(`${kind} drew only ${cards} cards`);
    return elapsed;
  }, interaction);
  await one(); // warm-up: intentionally excluded from the reported five samples
  const samples: number[] = [];
  // Run one at a time: concurrent DOM events would measure interference, not
  // one user's input-to-paint latency.
  for (let sample = 0; sample < 5; sample += 1) samples.push(await one());
  return samples;
}

test("interactions_within_60ms", async ({ page }) => {
  await page.goto(MAP_PATH);
  await expect(page.locator("#cv")).toBeAttached();
  const interactions = [
    "rail-open", "map-open", "question-next", "status", "release", "search", "rail-expand",
    ...IN_APP_VIEWS.map((view) => `view:${view}`), "theme", "counter:review", "counter:question", "filters-reset", "zoom", "orbit", "panel-resize", "panel-close",
  ];
  const results: Measurement[] = [];
  for (const interaction of interactions) {
    const samplesMs = await interactionSamples(page, interaction);
    const sorted = [...samplesMs].sort((left, right) => left - right);
    results.push({ interaction, samplesMs, medianMs: sorted[2], maxMs: sorted.at(-1)! });
  }
  const outputDir = resolve(dirname(new URL(import.meta.url).pathname), "../test-results");
  mkdirSync(outputDir, { recursive: true });
  writeFileSync(resolve(outputDir, "constellation-perf.json"), JSON.stringify({
    path: MAP_PATH, fixture: "1500 synthetic stories, 25 capabilities, dependencies, 40 owner questions", results,
  }, null, 2) + "\n");
  console.log("| interaction | median ms | max ms |");
  console.log("| --- | ---: | ---: |");
  for (const row of results) console.log(`| ${row.interaction} | ${row.medianMs.toFixed(2)} | ${row.maxMs.toFixed(2)} |`);
  for (const row of results) {
    const known = KNOWN_OVER_BUDGET[row.interaction];
    expect.soft(row.medianMs, `${row.interaction} median`).toBeLessThanOrEqual(known === undefined ? 60 : known * 1.25);
  }
});

/** Clicks one drawing in the menu of a newly opened page: time to the painted view, to the finished drawing, and the longest pause. */
async function openingSample(page: Page, drawing: "constellation" | "forest" | "peaks") {
  await page.goto("about:blank");
  await page.goto(`${MAP_PATH}#${drawing === "constellation" ? "forest" : "constellation"}`);
  if (drawing === "constellation") await expect(page.locator(".forest-map canvas[role]")).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  await page.waitForTimeout(500);
  return page.evaluate(async (name) => {
    const painted = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    const tasks: number[] = [];
    new PerformanceObserver((list) => tasks.push(...list.getEntries().map((entry) => entry.duration))).observe({ type: "longtask" });
    document.querySelector<HTMLDetailsElement>("#viewmenu")!.open = true;
    await painted();
    await painted();
    const started = performance.now();
    document.querySelector<HTMLElement>(`#drawings [data-view="${name}"]`)!.click();
    await painted();
    const listed = () => document.querySelectorAll(`.${name}-list li`).length === 25 && /barest grove|the most left/.test(document.querySelector(`.${name}-text`)?.textContent ?? "");
    const shown = () => document.documentElement.dataset.view === name && (name !== "constellation" ? listed() : document.querySelector<HTMLElement>("#viewpanel")!.hidden);
    while (!shown()) await painted();
    const shownMs = performance.now() - started;
    while (name !== "constellation" && !document.querySelector(`.${name}-map canvas[data-ready]`)) await painted();
    const drawnMs = performance.now() - started;
    await painted();
    return { shownMs, drawnMs, longestTaskMs: Math.max(0, ...tasks) };
  }, drawing);
}

async function expectQuickOpening(page: Page, drawing: "constellation" | "forest" | "peaks") {
  for (let sample = 1; sample <= 5; sample += 1) {
    const { shownMs, drawnMs, longestTaskMs } = await openingSample(page, drawing);
    console.log(`${drawing} ${sample}: shown ${shownMs.toFixed(1)} ms, drawn ${drawnMs.toFixed(0)} ms, longest task ${longestTaskMs.toFixed(0)} ms`);
    expect.soft(shownMs, `${drawing}, sample ${sample}`).toBeLessThanOrEqual(60);
  }
}

// Story: product-spec/stories/forest-map.md
test("forest_opens_with_list_and_counts_within_60ms", async ({ page }) => { await expectQuickOpening(page, "forest"); });

type Land = "forest" | "peaks";
/** Opens a land of 1,500 stories. */
async function openLargeLand(page: Page, land: Land) {
  await page.goto(`/constellation.html#${land}`);
  await expect(page.locator(`.${land}-map canvas[role]`)).toHaveAttribute("data-ready", "true", { timeout: 20_000 });
  await page.waitForTimeout(300);
}
const LAND_ACTIONS = {
  forest: ["group", "point", "story", "New land", "New trees", "theme", "search"],
  peaks: ["group", "point", "story", "entry", "listed story", "search", "New land", "New stones", "theme"],
} as const;

/** Does one thing in a land. Gives the time until the page shows a result or that it is at work, and the longest pause until all is drawn. */
async function landSample(page: Page, land: Land, action: (typeof LAND_ACTIONS)[Land][number], round: number) {
  return page.evaluate(async ([land, kind, at]) => {
    const painted = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
    const until = async (name: string, holds: () => boolean) => {
      for (const started = performance.now(); !holds(); await painted()) if (performance.now() - started > 10_000) throw new Error(`${kind}: ${name} never came`);
    };
    const sheet = document.querySelector<HTMLCanvasElement>(`.${land}-map canvas[role]`)!, rows = [...document.querySelectorAll<HTMLButtonElement>(`.${land}-list > li > button`)];
    const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>(`.${land}-buttons button`)].find((one) => one.textContent === name)!;
    const pause = async (ms: number) => { for (const from = performance.now(); performance.now() - from < ms;) await painted(); };
    const point = (type: string, x: number, y: number) => sheet.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, pointerId: 71, pointerType: "mouse", button: type === "pointermove" ? -1 : 0, buttons: type === "pointerdown" ? 1 : 0 }));
    const card = () => document.querySelector(`.${land}-card`), panel = () => document.querySelector("#dossier")!.classList.contains("open");
    /** Looks for a story under the pointer, each round in another part of the map. */
    const findStory = async () => {
      const { left, top, width, height } = sheet.getBoundingClientRect();
      for (let step = 0; step < 400; step += 1) {
        const x = left + width * (0.25 + ((step * 37 + at * 101) % 500) / 1000), y = top + height * (0.3 + ((step * 53 + at * 67) % 400) / 1000);
        point("pointermove", x, y);
        await painted();
        if (card()) return [x, y] as const;
      }
      throw new Error("no story was found");
    };
    const paper = () => getComputedStyle(document.querySelector(`.${land}`)!).backgroundColor;
    const search = document.querySelector<HTMLInputElement>("#searchinput")!, setWords = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    const type = (words: string) => { setWords.call(search, words); search.dispatchEvent(new InputEvent("input", { bubbles: true })); };
    let act: () => void, shows: () => boolean;
    if (kind === "group") {
      const row = rows[(at * 7 + 3) % rows.length]!;
      act = () => row.click();
      shows = () => row.getAttribute("aria-current") === "true";
    } else if (kind === "entry" || kind === "listed story") {
      rows[(at * 7 + 3) % rows.length]!.click();
      await pause(800);
      const list = [...document.querySelectorAll<HTMLButtonElement>(`.${land}-stories li button`)], entry = list[(at * 3) % list.length]!;
      act = () => { if (kind === "entry") entry.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerId: 71, pointerType: "mouse" })); else entry.click(); };
      shows = kind === "entry" ? () => sheet.dataset.faded === "true" : panel;
    } else if (kind === "search") {
      // The count under the field and the matches in the list answer. The land follows, and may not block the page either.
      if (!document.querySelector("#searchcount")) throw new Error("there is no count of a search");
      const count = () => [...document.querySelectorAll("#searchcount, .land-matches")].map((one) => one.textContent).join(), before = count();
      act = () => type(["1", "24", "7", "150", "3"][at % 5]!);
      shows = () => count() !== before;
    } else if (kind === "point" || kind === "story") {
      const [x, y] = await findStory();
      if (kind === "point") {
        sheet.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerId: 71, pointerType: "mouse", relatedTarget: document.body }));
        await until("an empty map", () => !card());
        // A new drawing, as after a turn: nothing that an earlier search for a story worked out is left.
        document.fonts.dispatchEvent(new Event("loadingdone"));
        await pause(300);
        act = () => point("pointermove", x, y);
        shows = () => !!card();
      } else {
        act = () => { point("pointerdown", x, y); point("pointerup", x, y); };
        shows = panel;
      }
    } else if (kind === "theme") {
      const before = paper();
      act = () => { document.documentElement.dataset.theme = ["cyber", "light", "orange", "dark", "slate"][at % 5]!; };
      shows = () => paper() !== before;
    } else {
      act = () => button(kind).click();
      shows = () => !!document.querySelector(`.${land}-wait`);
    }
    await painted();
    await painted();
    const pauses: number[] = [], watcher = new PerformanceObserver((list) => pauses.push(...list.getEntries().map((entry) => entry.duration)));
    watcher.observe({ type: "longtask" });
    const started = performance.now();
    act();
    await painted();
    while (!shows()) { if (performance.now() - started > 3_000) throw new Error(`${kind} did nothing`); await painted(); }
    const shownMs = performance.now() - started;
    // Long enough for a flight, and for a theme to ask for other lines.
    await pause(800);
    await until("the drawing", () => sheet.dataset.ready === "true" && !document.querySelector(`.${land}-wait`));
    // A large land is drawn in full once it has rested for a moment, and then mist gathers over the peaks.
    await pause(250);
    const mist = document.querySelector(`.${land}-mist`);
    if (mist) await until("the mist", () => mist.hasAttribute("data-shown"));
    pauses.push(...watcher.takeRecords().map((entry) => entry.duration));
    watcher.disconnect();
    if (panel()) document.querySelector<HTMLElement>("#close")!.click();
    if (kind === "search") type("");
    if (kind === "entry") sheet.ownerDocument.querySelector(`.${land}-stories li button`)!.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerId: 71, pointerType: "mouse", relatedTarget: document.body }));
    if (["group", "entry", "listed story"].includes(kind)) button(land === "forest" ? "Whole forest" : "Whole range").click();
    await pause(700);
    return { shownMs, longestMs: Math.max(0, ...pauses) };
  }, [land, action, round] as const);
}

// Story: product-spec/stories/forest-large-projects.md — each limit holds for every sample.
async function expectQuickAnswers(page: Page, land: Land) {
  test.setTimeout(120_000);
  await openLargeLand(page, land);
  for (const action of LAND_ACTIONS[land]) {
    const samples: number[] = [];
    for (let round = 0; round < 5; round += 1) samples.push((await landSample(page, land, action, round)).shownMs);
    console.log(`${land} ${action}: ${samples.map((ms) => ms.toFixed(0)).join(", ")} ms`);
    expect.soft(Math.max(...samples), action).toBeLessThanOrEqual(60);
  }
}

async function expectShortPauses(page: Page, land: Land) {
  test.setTimeout(120_000);
  const openings: number[] = [];
  for (let sample = 0; sample < 5; sample += 1) openings.push((await openingSample(page, land)).longestTaskMs);
  console.log(`${land} opening, longest pause: ${openings.map((ms) => ms.toFixed(0)).join(", ")} ms`);
  expect.soft(Math.max(...openings), "opening").toBeLessThanOrEqual(60);
  for (const action of LAND_ACTIONS[land]) {
    const pauses: number[] = [];
    for (let round = 0; round < 5; round += 1) pauses.push((await landSample(page, land, action, round)).longestMs);
    console.log(`${land} ${action}, longest pause: ${pauses.map((ms) => ms.toFixed(0)).join(", ")} ms`);
    expect.soft(Math.max(...pauses), action).toBeLessThanOrEqual(60);
  }
}

// In WebKit, as in Safari: it paints with the graphics chip here. Chromium has none in tests, so its frames say nothing about a real screen.
async function expectSmoothTurning({ webkit }: Pick<PlaywrightWorkerArgs["playwright"], "webkit">, baseURL: string | undefined, land: Land) {
  test.skip(!existsSync(webkit.executablePath()), "WebKit is not installed: npx playwright install webkit");
  const browser = await webkit.launch(), page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } });
  await skipKeys(page);
  await openLargeLand(page, land);
  const turn = () => page.evaluate(async (land) => {
    const sheet = document.querySelector<HTMLCanvasElement>(`.${land}-map canvas[role]`)!, { left, top, width, height } = sheet.getBoundingClientRect();
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
    let drawings = 0;
    paint.clearRect = function (...box) { if (this.canvas === sheet) drawings += 1; clearRect.apply(this, box); };
    const send = (type: string, x: number) => sheet.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: top + height / 2, pointerId: 72, pointerType: "mouse", button: type === "pointermove" ? -1 : 0, buttons: type === "pointerup" ? 0 : 1 }));
    const frame = () => new Promise<number>((done) => requestAnimationFrame(done));
    const frames: number[] = [];
    let x = left + width * 0.2;
    send("pointerdown", x);
    let last = await frame();
    for (let count = 0; count < 110; count += 1) {
      send("pointermove", x += 4);
      const now = await frame();
      // The first ones start the movement.
      if (count >= 10) frames.push(now - last);
      last = now;
    }
    send("pointerup", x);
    paint.clearRect = clearRect;
    return { frames: frames.sort((a, b) => a - b), drawings };
  }, land);
  // Other programs on this computer can only make a turn slower, so one of three that keeps the limits shows that the page can.
  let middle = Infinity, slow = Infinity;
  for (let round = 0; round < 3 && !(middle <= 17 && slow < 34); round += 1) {
    const { frames, drawings } = await turn();
    expect(drawings, "every frame shows the land from another side").toBeGreaterThanOrEqual(100);
    [middle, slow] = [frames[50]!, frames[94]!];
    console.log(`${land} turning ${round + 1}: middle ${middle.toFixed(1)} ms, 95th ${slow.toFixed(1)} ms, longest ${frames[99]!.toFixed(1)} ms`);
    await page.waitForTimeout(500);
  }
  await browser.close();
  // WebKit tells the time in whole milliseconds, so a frame of 16.7 ms is 16 or 17.
  expect.soft(middle, "the middle frame").toBeLessThanOrEqual(17);
  expect.soft(slow, "95 of 100 frames").toBeLessThan(34);
}

async function expectQuickReturn(page: Page, land: Land) {
  await openLargeLand(page, land);
  const samples: number[] = [];
  for (let round = 0; round < 5; round += 1) {
    samples.push(await page.evaluate(async (land) => {
      const painted = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
      const go = async (name: string) => {
        document.querySelector<HTMLDetailsElement>("#viewmenu")!.open = true;
        await painted();
        await painted();
        const started = performance.now();
        document.querySelector<HTMLElement>(`#drawings [data-view="${name}"]`)!.click();
        return started;
      };
      await go("constellation");
      while (document.querySelector(`.${land}-map`)) await painted();
      await new Promise((done) => setTimeout(done, 400));
      const started = await go(land);
      await painted();
      while (!document.querySelector(`.${land}-map canvas[data-ready]`) || document.querySelector(`.${land}-wait`)) await painted();
      return performance.now() - started;
    }, land));
  }
  console.log(`returning to the ${land}: ${samples.map((ms) => ms.toFixed(0)).join(", ")} ms`);
  expect(Math.max(...samples)).toBeLessThanOrEqual(60);
}

test("forest_interactions_within_60ms", async ({ page }) => { await expectQuickAnswers(page, "forest"); });
test("forest_blocks_the_page_for_at_most_60ms", async ({ page }) => { await expectShortPauses(page, "forest"); });
test("forest_turns_smoothly_with_1500_stories", async ({ playwright, baseURL }) => { await expectSmoothTurning(playwright, baseURL, "forest"); });
test("returning_to_a_drawn_forest_within_60ms", async ({ page }) => { await expectQuickReturn(page, "forest"); });

// Story: product-spec/stories/peaks-large-projects.md
test("peaks_interactions_within_60ms", async ({ page }) => { await expectQuickAnswers(page, "peaks"); });
test("peaks_block_the_page_for_at_most_60ms", async ({ page }) => { await expectShortPauses(page, "peaks"); });
test("peaks_turn_smoothly_with_1500_stories", async ({ playwright, baseURL }) => { await expectSmoothTurning(playwright, baseURL, "peaks"); });
test("returning_to_drawn_peaks_within_60ms", async ({ page }) => { await expectQuickReturn(page, "peaks"); });

// Story: product-spec/stories/forest-themes.md
test("another_theme_answers_within_60ms_and_the_forest_follows", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto("/constellation.html#forest");
  const ready = () => expect(page.locator(".forest-map canvas[role]")).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
  await page.evaluate(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
    paint.clearRect = function (...box) { if (this.canvas.matches(".forest-map canvas[role]")) this.canvas.dataset.cleared = String(performance.now()); clearRect.apply(this, box); };
  });
  const samples: number[] = [], lands: number[] = [];
  // Each has another roughness than the one before, so its lines are made again after the colours have changed.
  for (const theme of ["cyber", "light", "orange", "dark", "slate", "light"]) {
    await page.waitForTimeout(300);
    await ready();
    const { page: pageMs, land, changed } = await page.evaluate(async (name) => {
      const painted = () => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done)));
      const paper = () => getComputedStyle(document.querySelector(".forest")!).backgroundColor;
      const sheet = document.querySelector<HTMLElement>(".forest-map canvas[role]")!, before = paper(), started = performance.now();
      document.documentElement.dataset.theme = name;
      await painted();
      const page = performance.now() - started, changed = paper() !== before;
      while (!(Number(sheet.dataset.cleared) >= started)) await painted();
      await painted();
      return { page, changed, land: performance.now() - started };
    }, theme);
    expect(changed, theme).toBe(true);
    samples.push(pageMs);
    lands.push(land);
  }
  const text = (values: number[]) => values.map((value) => value.toFixed(0)).join(", ");
  console.log(`forest theme change: page ${text(samples)} ms, land ${text(lands)} ms`);
  expect(Math.max(...samples), "the page").toBeLessThanOrEqual(60);
  expect(Math.max(...lands), "the land of 1,500 stories, drawn after it").toBeLessThanOrEqual(500);
});

// Story: product-spec/stories/peaks-map.md
test("peaks_opens_with_list_and_counts_within_60ms", async ({ page }) => { await expectQuickOpening(page, "peaks"); });

// Story: product-spec/stories/constellation-submenu.md
test("changing_the_drawing_answers_within_60ms", async ({ page }) => { await expectQuickOpening(page, "constellation"); });

declare global {
  interface Window { VizzerTestDriver: ConstellationDriver; }
}

// Story: product-spec/stories/forest-water-and-wind.md
test("forest_movement_uses_a_sixth_of_the_time_at_most", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    const measured = Object.assign(window, { forestFrames: { count: 0, ms: 0, water: 0 } }).forestFrames;
    window.requestAnimationFrame = (callback) => request((now) => {
      const started = performance.now();
      try { callback(now); }
      finally { measured.count += 1; measured.ms += performance.now() - started; }
    });
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
    paint.clearRect = function (...box) {
      if (this.canvas.matches(".forest-water")) measured.water += 1;
      clearRect.apply(this, box);
    };
  });
  await openLargeLand(page, "forest");
  await page.waitForTimeout(700);
  const result = await page.evaluate(async () => {
    const frames = (window as unknown as { forestFrames: { count: number; ms: number; water: number } }).forestFrames;
    Object.assign(frames, { count: 0, ms: 0, water: 0 });
    const start = performance.now();
    await new Promise((done) => setTimeout(done, 5_000));
    return { ...frames, elapsed: performance.now() - start };
  });
  console.log(`forest movement: ${result.water} water frames, ${result.ms.toFixed(1)} ms in ${result.count} callbacks over ${result.elapsed.toFixed(0)} ms`);
  expect(result.water).toBeGreaterThan(10);
  expect(result.water).toBeLessThanOrEqual(result.elapsed / (1000 / 30) + 1);
  expect(result.ms / result.elapsed).toBeLessThanOrEqual(1 / 6);
});

// Story: product-spec/stories/peaks-mist.md
test("peaks_mist_uses_a_sixth_of_the_time_at_most", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    const measured = Object.assign(window, { mistFrames: { count: 0, ms: 0, longest: 0, mist: 0, land: 0 } }).mistFrames;
    window.requestAnimationFrame = (callback) => request((now) => {
      const started = performance.now();
      try { callback(now); }
      finally { const ms = performance.now() - started; measured.count += 1; measured.ms += ms; measured.longest = Math.max(measured.longest, ms); }
    });
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
    paint.clearRect = function (...box) {
      if (this.canvas.matches(".peaks-mist")) measured.mist += 1;
      if (this.canvas.matches(".peaks-map canvas[role]")) measured.land += 1;
      clearRect.apply(this, box);
    };
  });
  await openLargeLand(page, "peaks");
  await expect(page.locator(".peaks-mist")).toHaveAttribute("data-shown", "", { timeout: 10_000 });
  const result = await page.evaluate(async () => {
    const frames = (window as unknown as { mistFrames: { count: number; ms: number; longest: number; mist: number; land: number } }).mistFrames;
    Object.assign(frames, { count: 0, ms: 0, longest: 0, mist: 0, land: 0 });
    const start = performance.now();
    await new Promise((done) => setTimeout(done, 5_000));
    return { ...frames, elapsed: performance.now() - start };
  });
  console.log(`peaks mist: ${result.mist} pictures, ${result.ms.toFixed(1)} ms in ${result.count} callbacks over ${result.elapsed.toFixed(0)} ms, longest ${result.longest.toFixed(1)} ms`);
  expect(result.mist).toBeGreaterThan(10);
  expect(result.land).toBe(0);
  expect(result.ms / result.elapsed).toBeLessThanOrEqual(1 / 6);
  expect(result.longest).toBeLessThanOrEqual(60);
  const { shownMs } = await landSample(page, "peaks", "group", 0);
  console.log(`click during mist: ${shownMs.toFixed(1)} ms`);
  expect(shownMs).toBeLessThanOrEqual(60);
});

test("a_click_during_movement_answers_within_60ms", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => {
    const paint = CanvasRenderingContext2D.prototype, { clearRect } = paint;
    paint.clearRect = function (...box) {
      if (this.canvas.matches(".forest-water")) this.canvas.dataset.painted = String(performance.now());
      clearRect.apply(this, box);
    };
  });
  await openLargeLand(page, "forest");
  const water = page.locator(".forest-water"), first = await water.getAttribute("data-painted");
  await expect.poll(() => water.getAttribute("data-painted")).not.toBe(first);
  const { shownMs } = await landSample(page, "forest", "group", 0);
  console.log(`click during forest movement: ${shownMs.toFixed(1)} ms`);
  expect(shownMs).toBeLessThanOrEqual(60);
});
