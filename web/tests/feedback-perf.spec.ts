import { expect, test } from "@playwright/test";

// The served capture submit is the feedback page's heaviest interaction: it
// serializes the user payload and paints the receipt after the POST resolves.
test("feedback_capture_submit_within_60ms", async ({ page }) => {
  await page.route("**/api/feedback", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { sources: ["notes"], csrfToken: "fixture-csrf" } });
      return;
    }
    await route.fulfill({ json: { id: "notes:fixture" } });
  });
  await page.goto("/feedback.html");
  await expect(page.locator('#feedback-paste select[name="source"]')).toHaveValue("notes");
  await page.locator('textarea[name="text"]').fill("A reproducible feedback report.");

  const elapsed = await page.evaluate(async () => {
    const form = document.querySelector<HTMLFormElement>("#feedback-paste")!;
    const status = document.querySelector("#feedback-paste-status")!;
    const started = performance.now();
    form.requestSubmit();
    await new Promise<void>((resolve) => {
      const check = () => status.textContent?.startsWith("Saved as")
        ? resolve() : requestAnimationFrame(check);
      check();
    });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return performance.now() - started;
  });

  await expect(page.locator("#feedback-paste-status")).toHaveText("Saved as notes:fixture. It appears below after the next refresh.");
  expect(elapsed).toBeLessThanOrEqual(60);
});
