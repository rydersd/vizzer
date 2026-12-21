import { expect, test } from "@playwright/test";

declare const DATA: { questionAttention: string };
declare function renderQuestionAttention(): void;

test("journeys_clear_the_queue_and_owner_notice", async ({ page }) => {
  await page.setViewportSize({ width: 1420, height: 915 });
  await page.goto("/constellation.html");
  const queue = page.locator("#workqueue");
  await expect(queue).toBeVisible();
  await page.locator("#viewmenu summary").click();
  await expect(page.locator("#viewmenu > div")).toBeInViewport({ ratio: 1 });
  await page.locator('#viewmenu [data-view="journeys"]').click();
  await expect(page.locator(".jm")).toBeVisible();
  await expect(queue).toBeHidden();

  await page.setViewportSize({ width: 485, height: 860 });
  await page.evaluate(() => {
    DATA.questionAttention = "An owner question needs attention before it can be attached to its story.";
    renderQuestionAttention();
  });
  await expect(page.locator("#questionattention")).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const rect = (id: string) => document.getElementById(id)!.getBoundingClientRect();
    const panel = rect("viewpanel");
    return panel.height > 0 && panel.top >= rect("search").bottom
      && panel.bottom <= rect("questionattention").top;
  })).toBe(true);

  await page.goBack();
  await expect(queue).toBeVisible();
  await expect(page.locator(".workqueue-row")).toHaveCount(3);
});
