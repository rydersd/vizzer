import type { Page } from "@playwright/test";

/** Changes the window and waits for the frame in which the page lays itself out again. */
export async function resize(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}
