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
