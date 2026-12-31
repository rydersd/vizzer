import { expect, test, type Page } from "@playwright/test";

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
  await expect(answered).toHaveCSS('opacity', '0.82');
  expect(await answered.evaluate((node) => getComputedStyle(node).borderTopWidth))
    .not.toBe(await open.evaluate((node) => getComputedStyle(node).borderTopWidth));
});

declare const DATA: { nodes: { id: string; oq?: number[] }[]; questions: { id: string; n: number; problems?: string[] }[]; questionAttention?: string };
declare function openNode(index: number): void;
declare function refreshDossier(): void;
declare function renderQuestionAttention(): void;
declare function openHierarchyDetails(group: string): void;
declare const P: { x: number; y: number }[];

const focus = (page: Page) => page.evaluate(() => [...document.documentElement.classList].filter((name) => name.startsWith('question-')).sort());
const ask = async (page: Page) => {
  await page.goto('/map-panel.html');
  await page.evaluate(() => openNode(DATA.nodes.findIndex((node) => node.id === 'story:full-03')));
  await expect.poll(() => focus(page)).toEqual(['question-answering', 'question-focus']);
};

test("question focus ends when another thing is shown, and follows the filter", async ({ page }) => {
  await ask(page);
  await page.evaluate(() => openHierarchyDetails('capability:drawing'));
  await expect.poll(() => focus(page)).toEqual([]);
  await page.locator('#questionfilter').click();
  await expect.poll(() => focus(page)).toEqual(['question-focus']);
  await page.locator('#questionfilter').click();
  await expect.poll(() => focus(page)).toEqual([]);
});

test("question focus ends when a phone-sized page zooms to the story and hides the panel", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/map-panel.html');
  const at = await page.evaluate(() => { const { x, y } = P[DATA.nodes.findIndex((node) => node.id === 'story:full-03')]; return { x, y }; });
  // The first press opens the panel over the map; the second one zooms and puts it away.
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => focus(page)).toEqual(['question-answering', 'question-focus']);
  await page.reload();
  await page.mouse.dblclick(at.x, at.y);
  await expect(page.locator('#dossier')).not.toHaveClass(/open/);
  await expect(page.locator('#dossieridentity h2')).toContainText('Full story 03');
  expect(await focus(page)).toEqual([]);
});

test("data that arrives late leaves a panel closed that the zoom put away", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/map-panel.html');
  const at = await page.evaluate(() => { const { x, y } = P[DATA.nodes.findIndex((node) => node.id === 'story:full-03')]; return { x, y }; });
  await page.mouse.dblclick(at.x, at.y);
  await expect(page.locator('#dossier')).not.toHaveClass(/open/);
  await page.evaluate(() => refreshDossier());
  await expect(page.locator('#dossier')).not.toHaveClass(/open/);
  expect(await focus(page)).toEqual([]);
  // Asking for one of its questions does bring it back.
  await page.evaluate(() => {
    const n = DATA.nodes.findIndex((node) => node.id === 'story:full-03');
    const question = DATA.questions.find((entry) => entry.n === n)!;
    question.problems = ['repaired']; DATA.questionAttention ??= 'Questions'; renderQuestionAttention();
    document.querySelector<HTMLElement>(`#questionattention [data-attention-open="${question.id}"]`)!.click();
  });
  await expect(page.locator('#dossier')).toHaveClass(/open/);
});

test("a background picture fades from the strength the owner chose", async ({ page }) => {
  await ask(page);
  const strength = () => page.locator('#cluster-background').evaluate((layer) => {
    (layer as HTMLElement).style.opacity = '0.5';
    const style = getComputedStyle(layer);
    return Number(style.opacity) * Number(/opacity\(([\d.]+)\)/.exec(style.filter)?.[1] ?? 1);
  });
  expect(await strength()).toBeCloseTo(0.5 * 0.45);
  await page.emulateMedia({ forcedColors: 'active' });
  expect(await strength()).toBeCloseTo(0.5);
});

test("story text beside a question keeps readable contrast", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const theme of ['light', 'dark', 'slate']) {
    await ask(page);
    const ratio = await page.evaluate((name) => {
      document.documentElement.dataset.theme = name;
      const fade = Number(getComputedStyle(document.querySelector('#dbody > .kv')!).opacity);
      const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const rgb = (token: string) => {
        context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const light = (color: number[]) => color.map((part) => part / 255).map((part) => part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)
        .reduce((sum, part, at) => sum + part * [0.2126, 0.7152, 0.0722][at], 0);
      const back = rgb('--panel'), text = rgb('--mut').map((part, at) => part * fade + back[at] * (1 - fade));
      const [high, low] = [light(text), light(back)].sort((a, b) => b - a);
      return (high + 0.05) / (low + 0.05);
    }, theme);
    expect(ratio, theme).toBeGreaterThanOrEqual(4.5);
  }
});
