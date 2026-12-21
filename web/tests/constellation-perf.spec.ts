import { expect, test } from "@playwright/test";

declare const DATA: { work: unknown[] };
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
