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
