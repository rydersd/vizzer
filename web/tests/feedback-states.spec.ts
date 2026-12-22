import { expect, test } from "@playwright/test";

// The page's failure states, driven through the served page: no server, and a save the server refuses.
test("feedback_page_without_a_server_disables_saving", async ({ page }) => {
  await page.route("**/api/feedback", (route) => route.fulfill({ status: 404, json: { error: "not served" } }));
  await page.goto("/feedback.html");
  await expect(page.locator("#feedback-paste-status")).toHaveText("Open this page through vizzer serve to add feedback.");
  await expect(page.getByRole("button", { name: "Save feedback" })).toBeDisabled();
});

test("feedback_save_refused_says_not_saved_and_keeps_the_text", async ({ page }) => {
  await page.route("**/api/feedback", async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({ json: { sources: ["notes"], csrfToken: "fixture-csrf" } });
      return;
    }
    await route.fulfill({ status: 400, json: { error: "text is required" } });
  });
  await page.goto("/feedback.html");
  await expect(page.locator('#feedback-paste select[name="source"]')).toHaveValue("notes");
  await page.locator('textarea[name="text"]').fill("A report the server refuses.");
  await page.getByRole("button", { name: "Save feedback" }).click();
  await expect(page.locator("#feedback-paste-status")).toHaveText("Not saved: text is required");
  await expect(page.locator('textarea[name="text"]')).toHaveValue("A report the server refuses.");
});
