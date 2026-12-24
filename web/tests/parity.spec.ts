/**
 * React view platform screenshot parity.
 *
 * Story: product-spec/stories/react-view-platform.md. The vision view is the
 * first (and simplest) migrated view. For every named theme, the React view
 * must match today's Python-rendered view of the same fixture, compared live
 * in the same browser, so parity holds on any OS without committed baselines.
 * The fixture server (web/playwright.config.ts) serves `/legacy/vision.html`
 * (the existing renderer) and `/vision.html` (the React bundle).
 */
import { expect, test, type Page } from "@playwright/test";

import { CONSTELLATION_STATES, MAP_THEMES, captureConstellationState, pixelDifference } from "./constellation-states";

const THEMES = ["dark", "light", "cyber", "orange", "rez", "slate"] as const;
const VIEWS = {
  vision: "vision",
  "story-map": "story-map",
  radar: "radar",
  "release-guide": "release-guide",
  "agent-ops": "agent-ops",
  "agent-ops-empty": "agent-ops",
  "agent-ops-unavailable": "agent-ops",
  "developer-flow": "developer-flow",
  feedback: "feedback",
  "feedback-empty": "feedback",
} as const;
// Anti-aliasing differs slightly between DOM trees; layout or colour drift does not.
const MAX_DIFF_RATIO = 0.005;

async function shot(page: Page, path: string, theme: string): Promise<Buffer> {
  await page.goto(path);
  await page.evaluate((selected) => {
    document.documentElement.dataset.theme = selected;
  }, theme);
  await page.evaluate(() => document.fonts.ready);
  if (path.endsWith("/developer-flow.html")) {
    await page.locator(".layout-state").waitFor({ state: "detached" });
    // ELK has committed the graph at this point; let the legacy 240 ms
    // fit-to-view animation reach the same terminal viewport as React.
    await page.waitForTimeout(260);
  }
  return page.screenshot({ animations: "disabled", fullPage: true });
}

for (const [pageName, expectedView] of Object.entries(VIEWS)) {
  test.describe(pageName, () => {
  test("migrated_view_matches_per_theme", async ({ page }) => {
    await page.goto(`/${pageName}.html`);
    await expect(page.locator("html")).toHaveAttribute("data-vizzer-view", expectedView);

    for (const theme of THEMES) {
      const legacy = await shot(page, `/legacy/${pageName}.html`, theme);
      const migrated = await shot(page, `/${pageName}.html`, theme);
      const { diffRatio, sameSize } = await page.evaluate(
      async ([a, b]) => {
        const load = (b64: string) => new Promise<HTMLImageElement>((resolve) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.src = `data:image/png;base64,${b64}`;
        });
        const [left, right] = await Promise.all([load(a), load(b)]);
        if (left.width !== right.width || left.height !== right.height) {
          return { diffRatio: 1, sameSize: false };
        }
        const pixels = (img: HTMLImageElement) => {
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const context = canvas.getContext("2d")!;
          context.drawImage(img, 0, 0);
          return context.getImageData(0, 0, img.width, img.height).data;
        };
        const x = pixels(left), y = pixels(right);
        let differing = 0;
        for (let i = 0; i < x.length; i += 4) {
          if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 24) {
            differing += 1;
          }
        }
        return { diffRatio: differing / (x.length / 4), sameSize: true };
      },
      [legacy.toString("base64"), migrated.toString("base64")] as const,
    );
      expect(sameSize, `${pageName}/${theme}: page size differs`).toBe(true);
      expect(diffRatio, `${pageName}/${theme}: ${(diffRatio * 100).toFixed(2)}% of pixels differ`)
        .toBeLessThanOrEqual(MAX_DIFF_RATIO);
    }
  });
  });
}

test.describe("constellation", () => {
  test("migrated_view_matches_per_theme", async ({ browser }) => {
    const migratedPath = process.env.VIZZER_MAP_PATH;
    test.skip(!migratedPath, "The React map does not exist yet; VIZZER_MAP_PATH names it.");
    test.setTimeout(300_000);
    expect(migratedPath, "two different pages must be compared").not.toBe("/constellation.html");
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const compare = await context.newPage();
    for (const theme of MAP_THEMES) for (const state of CONSTELLATION_STATES) {
      const shots: Buffer[] = [];
      for (const path of ["/constellation.html", migratedPath!]) {
        const page = await context.newPage();
        shots.push(await captureConstellationState(page, state, theme, path));
        await page.close();
      }
      expect.soft(await pixelDifference(compare, shots[0], shots[1]), `constellation/${theme}/${state}`)
        .toBeLessThanOrEqual(MAX_DIFF_RATIO);
    }
  });
});
