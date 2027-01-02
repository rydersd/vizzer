import type { Page } from "@playwright/test";

export const skipForestKey = (page: Page) => page.addInitScript(() => {
  try { localStorage.setItem("vizzer:forest-key-seen", "1"); } catch { /* Some tests refuse storage. */ }
});
