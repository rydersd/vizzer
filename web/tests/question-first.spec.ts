import { expect, test } from "@playwright/test";

// The hub opens this story through the URL, rather than through a map click.
test("a hub story link puts the open question first without scrolling", async ({ page }) => {
  const failures: string[] = [];
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto('/map-panel.html#constellation?story=story%3Afull-03');
    const card = page.locator('#dbody .questioncard').first();
    await expect(card).toBeVisible();
    const position = await card.evaluate((element) => {
      const body = document.querySelector('#dbody')!;
      const rect = element.getBoundingClientRect(), bodyRect = body.getBoundingClientRect();
      const children = [...body.children];
      return { scroll: body.scrollTop, top: rect.top, bodyTop: bodyRect.top,
        preceding: children.slice(0, children.indexOf(element)).map((item) => item.className) };
    });
    if (position.scroll !== 0 || position.top < position.bodyTop || position.top >= viewport.height ||
        position.preceding.some((name) => !String(name).includes('questionblocker'))) {
      failures.push(`${viewport.width}x${viewport.height}: ${JSON.stringify(position)}`);
    }
  }
  expect(failures).toEqual([]);
});
