import type { Page } from "@playwright/test";

/** The keys of the forest and of Peaks open by themselves once. Tests of other things start after that. */
export const skipKeys = (page: Page) => page.addInitScript(() => {
  try { for (const view of ["forest", "peaks"]) localStorage.setItem(`vizzer:${view}-key-seen`, "1"); } catch { /* Some tests refuse storage. */ }
});
