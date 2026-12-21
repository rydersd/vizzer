import { expect, test } from "@playwright/test";

declare function openNode(index: number): void;
declare function applyDossierWidth(width: number): void;
declare const DATA: { work: unknown[] };
declare function renderWorkQueue(): void;

test("team_rows_differ_from_agent_rows", async ({ page }) => {
  await page.goto("/constellation.html");

  await expect(page.locator("#workqueue .workqueue-team")).toContainText("3 members");
  const solo = page.locator("#workqueue .workqueue-agent").filter({ hasText: "Solo" });
  await expect(solo).toHaveCount(1);
  await expect(solo).toContainText("Codex · Luna");
  await expect(page.locator("#workqueue .workqueue-team.workqueue-agent")).toHaveCount(0);
  await expect(page.locator('[data-workqueue-state="queued"] time')).toHaveCount(0);
  await expect(page.locator('[data-workqueue-state="active"]').filter({ hasText: "3 members" })).toContainText("tests 6 passed / 7 run");
  await expect(page.locator('[data-workqueue-state="active"]').filter({ hasText: "3 members" })).toContainText("progress 1 of 2");
});

test("complete_records_are_not_active_work", async ({ page }) => {
  await page.goto("/constellation.html");
  await page.evaluate(() => {
    DATA.work = [...DATA.work, {
      n: 0, agent: "Finished agent", task: "Finished task", state: "complete",
      done: 1, total: 1, updatedAt: "2026-12-21T12:10:00Z",
    }];
    renderWorkQueue();
  });

  await expect(page.locator('[data-workqueue-state="complete"]')).toHaveCount(0);
  await expect(page.locator('[data-workqueue-state="queued"]')).toHaveCount(1);
});

test("queue_pins_to_open_detail_panel", async ({ page }) => {
  await page.goto("/constellation.html");
  const pinned = () => page.evaluate(() => {
    const queue = document.querySelector<HTMLElement>("#workqueue")!;
    const dossier = document.querySelector<HTMLElement>("#dossier")!;
    return Math.abs(queue.getBoundingClientRect().right - dossier.getBoundingClientRect().left);
  });

  await page.evaluate(() => openNode(0));
  expect(await pinned()).toBeLessThanOrEqual(1);
  await page.evaluate(() => applyDossierWidth(480));
  expect(await pinned()).toBeLessThanOrEqual(1);
  await page.locator("#close").click();
  await expect(page.locator("html")).not.toHaveClass(/dossier-open/);
});
