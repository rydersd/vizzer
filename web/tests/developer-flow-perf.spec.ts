import { expect, test } from "@playwright/test";

test("developer_flow_filter_within_60ms", async ({ page }) => {
  await page.goto("/developer-flow.html");
  await expect(page.getByRole("searchbox", { name: "Filter objects" })).toBeVisible();
  await expect(page.locator(".layout-state")).toHaveCount(0);

  const elapsed = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Filter objects"]')!;
    const started = performance.now();
    const nativeValueSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    nativeValueSetter.call(input, "query");
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "query" }));
    await new Promise<void>((resolve) => {
      const settle = () => document.querySelector(".layout-state")
        ? requestAnimationFrame(settle)
        : requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      settle();
    });
    return performance.now() - started;
  });

  expect(elapsed).toBeLessThanOrEqual(60);
  await expect(page.getByRole("region", { name: "Search group" })).toBeVisible();
  await expect(page.getByText("Query service", { exact: true })).toBeVisible();
  await expect(page.getByText("Export service", { exact: true })).toHaveCount(0);
});

test("developer_flow_lays_out_when_the_browser_refuses_its_worker", async ({ page }) => {
  await page.route("**/developer-flow.html", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: {
      ...response.headers(),
      "content-security-policy": "script-src 'unsafe-inline'; worker-src 'none'",
    } });
  });
  const refusals: string[] = [];
  page.on("console", (message) => { if (/worker/i.test(message.text())) refusals.push(message.text()); });
  await page.goto("/developer-flow.html");
  await expect(page.locator(".layout-state")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Search group" })).toBeVisible();
  expect(refusals.length).toBeGreaterThan(0);
});
