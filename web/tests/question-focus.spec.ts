import { expect, test } from "@playwright/test";

test("question focus fades and restores page regions, with readable cards", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto('/map-panel.html#constellation?story=story%3Afull-03');
  const card = page.locator('#dbody .questioncard').first();
  await expect(card).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/question-answering/);
  const sizes = await card.locator('.questionoption, .questionoption b, .questionoption span, .recommendation').evaluateAll(nodes => nodes.map(node => parseFloat(getComputedStyle(node).fontSize)));
  expect(sizes.length).toBeGreaterThan(0);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(14);
  const rail = page.locator('#rail');
  await expect(rail).toHaveCSS('opacity', '0.45');
  await rail.hover();
  await expect(rail).toHaveCSS('opacity', '1');
  await page.locator('#search input').focus();
  await expect(page.locator('#search')).toHaveCSS('opacity', '1');
  const firstControl = await page.locator('#dbody').evaluate(body => Boolean(body.querySelector('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href]')?.closest('.questioncard')));
  expect(firstControl).toBe(true);
  await page.locator('#close').click();
  await expect(page.locator('html')).not.toHaveClass(/question-answering/);
});

test("an answered question fades with the rest of the story", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto('/map-panel.html#constellation?story=story%3Afull-03');
  const open = page.locator('#dbody form.questioncard').first();
  await expect(open).toHaveCSS('opacity', '1');
  await page.locator('#dbody').evaluate((body) => {
    const answered = document.createElement('div');
    answered.className = 'questioncard answered';
    body.append(answered);
  });
  const answered = page.locator('#dbody > .questioncard.answered').last();
  await expect(answered).toHaveCSS('opacity', '0.45');
  expect(await answered.evaluate((node) => getComputedStyle(node).borderTopWidth))
    .not.toBe(await open.evaluate((node) => getComputedStyle(node).borderTopWidth));
});
