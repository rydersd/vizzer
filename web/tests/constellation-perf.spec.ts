import { expect, test } from "@playwright/test";

declare const DATA: { nodes: { t: string }[]; work: unknown[] };
declare function openNode(index: number): void;

// Story: product-spec/stories/open-dependency-periphery.md — selection and
// pull-in stay inside the 60 ms interaction budget on a large project
// (fixture: 403 Stories). Timed from the selection call to the pulled
// prerequisites being painted on the next frame.
test("dependency_pull_within_60ms", async ({ page }) => {
  await page.goto("/constellation.html");
  await expect(page.locator("#dependencyperiphery")).toBeAttached();

  const elapsed = await page.evaluate(async () => {
    const index = DATA.nodes.findIndex((node) => node.t === "Focus target");
    if (index < 0) throw new Error("fixture lacks the Focus target story");
    const layer = document.querySelector("#dependencyperiphery")!;
    const started = performance.now();
    openNode(index);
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

declare function renderWorkQueue(): void;

test("work_queue_within_60ms", async ({ page }) => {
  await page.goto("/constellation.html");
  const elapsed = await page.evaluate(async () => {
    DATA.work = Array.from({ length: 50 }, (_, index) => ({
      n: 0, agent: `Agent ${index}`, task: `Task ${index}`, state: "active",
      done: 0, total: 1, updatedAt: "2026-12-21T12:10:00Z",
      staleAt: "2026-12-21T14:10:00Z", startedAt: "2026-12-21T12:00:00Z",
    }));
    const started = performance.now();
    renderWorkQueue();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    return performance.now() - started;
  });
  await expect(page.locator("#workqueue .workqueue-row")).toHaveCount(50);
  expect(elapsed).toBeLessThan(60);
});

declare function renderClusterLoad(): void;
declare function refreshClusterLoad(): Promise<void>;
declare let clusterLoadPayload: unknown;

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
    const strip = document.querySelector("#clusterload")!;
    const started = performance.now();
    await refreshClusterLoad();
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
      openNode(0);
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
    // The Background popover opens under its trigger, never across the strip or the header row above it.
    await page.evaluate(() => (document.getElementById("background-open") as HTMLElement).click());
    const popover = await page.evaluate(() => ({
      trigger: document.getElementById("background-open")!.getBoundingClientRect().bottom,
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
    clusterLoadPayload = { source: "ok", message: null, machines: ["rezmac", "rezbox", "doombook", "rez4090", "rez23"].map((name) => ({
      name, online: true, stale: false, cpuPercent: 42.3,
      memory: { usedBytes: 41_000_000_000, totalBytes: 68_700_000_000 }, gpus: [],
    })) };
    renderClusterLoad();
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
