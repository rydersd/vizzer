import { expect, test } from "@playwright/test";

import { CONSTELLATION_STATES, MAP_THEMES, captureConstellationState, pixelDifference } from "./constellation-states";

// Proves the captures can judge the migration: the same page twice is the same
// picture, and every state really looks different from the plain map.
const MAX_DIFF_RATIO = 0.005;
// Two pictures of the same state are identical, so a small change is a real one.
const MIN_CHANGE = 0.001;

for (const theme of MAP_THEMES) {
  test(`map_states_are_reproducible_in_${theme}`, async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const compare = await context.newPage();
    const capture = async (state: typeof CONSTELLATION_STATES[number]) => {
      const page = await context.newPage();
      try { return await captureConstellationState(page, state, theme); } finally { await page.close(); }
    };
    const idle = await capture("map-idle");
    for (const state of CONSTELLATION_STATES) {
      const first = await capture(state), second = await capture(state);
      expect.soft(await pixelDifference(compare, first, second), `${theme}/${state} differs from itself`)
        .toBeLessThanOrEqual(MAX_DIFF_RATIO);
      if (state !== "map-idle") {
        expect.soft(await pixelDifference(compare, idle, first), `${theme}/${state} looks like the plain map`)
          .toBeGreaterThan(MIN_CHANGE);
      }
    }
    await context.close();
  });
}
