import { expect, test, type Page } from "@playwright/test";

// Story: product-spec/stories/garden-speed.md
// With the graphics card, as the browsers people use draw. Without it the same frames take 50 to 130 ms.
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, channel: "chromium", launchOptions: { args: ["--enable-gpu", "--use-angle=metal", "--ignore-gpu-blocklist"] } });
test.describe.configure({ timeout: 90_000 });

const PAGES = { small: "/map-garden.html", large: "/constellation.html" } as const;
interface Sample { shownMs: number; doneMs: number; longestTaskMs: number }

const ready = (page: Page) => expect(page.locator(".garden-over")).toHaveAttribute("data-ready", "true", { timeout: 15_000 });
const open = async (page: Page, path: string) => {
  await page.goto(`${path}#garden`);
  await ready(page);
  await page.waitForTimeout(2_600); // the raking and the page's own start are over
};
const button = (name: RegExp) => `[...document.querySelectorAll(".garden-buttons button")].find((one) => ${name}.test(one.textContent))`;

/** Acts once: time to the painted answer, to the finished garden, and the longest pause on the way. */
const act = (page: Page, target: string, isShown: string, isDone: string) => page.evaluate(async ([target, isShown, isDone]) => {
  const painted = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  const check = (words: string) => new Function(`return ${words}`)() as boolean;
  const tasks: number[] = [], watch = new PerformanceObserver((list) => tasks.push(...list.getEntries().map((entry) => entry.duration)));
  const element = new Function(`return ${target}`)() as HTMLElement;
  await painted();
  await painted();
  watch.observe({ type: "longtask" });
  const started = performance.now();
  element.click();
  do await painted(); while (!check(isShown));
  const shownMs = performance.now() - started;
  while (!check(isDone)) await painted();
  const doneMs = performance.now() - started;
  await new Promise((resolve) => setTimeout(resolve, 60));
  return { shownMs, doneMs, longestTaskMs: Math.max(0, ...tasks) };
}, [target, isShown, isDone] as const) as Promise<Sample>;

const WAITING = 'document.querySelector(".garden-wait")', DONE = 'document.querySelector(".garden-over[data-ready]") && !document.querySelector(".garden-wait")';

/** Sends events one frame apart: for each the time until it is painted, and the time between the frames. */
const gesture = (page: Page, kind: "turn" | "move" | "zoom" | "point") => page.evaluate(async (kind) => {
  const over = document.querySelector<HTMLElement>(".garden-over")!, { left, top, width, height } = over.getBoundingClientRect();
  const at = (x: number, y: number, more: object = {}) => ({ clientX: left + x, clientY: top + y, pointerId: 1, bubbles: true, cancelable: true, ...more });
  over.setPointerCapture = () => undefined;
  const answers: number[] = [], frames: number[] = [], held = { buttons: 1, shiftKey: kind === "move" };
  if (kind === "turn" || kind === "move") over.dispatchEvent(new PointerEvent("pointerdown", at(width * 0.2, height * 0.3, held)));
  let last = 0;
  for (let i = 1; i <= 60; i += 1) {
    const started = performance.now(), x = width * 0.2 + i * 4, y = height * 0.3 + i * 3;
    if (kind === "zoom") over.dispatchEvent(new WheelEvent("wheel", at(width / 2, height / 2, { deltaY: i <= 30 ? -30 : 30 })));
    else over.dispatchEvent(new PointerEvent("pointermove", at(x, y, kind === "point" ? {} : held)));
    await new Promise<void>((resolve) => requestAnimationFrame((now) => { if (last) frames.push(now - last); last = now; setTimeout(resolve); }));
    answers.push(performance.now() - started);
  }
  over.dispatchEvent(new PointerEvent("pointerup", at(0, 0)));
  const sorted = (all: number[]) => all.sort((a, b) => a - b);
  return { worstMs: sorted(answers).at(-1)!, middleFrameMs: sorted(frames)[30]!, slowFrames: frames.filter((ms) => ms > 25).length };
}, kind);

for (const [size, path] of Object.entries(PAGES)) {
  test(`every_action_answers_within_60ms_${size}`, async ({ page }) => {
    const rows: [string, Sample][] = [];
    await page.goto(`${path}#constellation`);
    await page.waitForTimeout(1_500);
    for (const run of [1, 2]) {
      await page.evaluate(() => { document.querySelector<HTMLElement>('#drawings [data-view="constellation"]')!.click(); });
      await page.waitForTimeout(400);
      rows.push([`open ${run}`, await act(page, 'document.querySelector(\'#drawings [data-view="garden"]\')', 'document.querySelectorAll(".garden-list li").length > 0', DONE)]);
      await page.waitForTimeout(2_300);
      rows.push([`new garden ${run}`, await act(page, button(/New garden/), WAITING, DONE)]);
      rows.push([`new formations ${run}`, await act(page, button(/New formations/), WAITING, DONE)]);
      await page.waitForTimeout(2_300);
      const other = run === 1 ? "ink" : "sand";
      rows.push([`draw in ${other}`, await act(page, button(/Draw in/), `!${button(new RegExp(`Draw in ${other}`))}`, "true")]);
      await page.waitForTimeout(900);
    }
    console.log(`${size}, ${await page.evaluate(() => VizzerTestDriver.data().nodes.length)} stories`);
    for (const [name, { shownMs, doneMs, longestTaskMs }] of rows) {
      console.log(`  ${name}: shown ${shownMs.toFixed(0)} ms, done ${doneMs.toFixed(0)} ms, longest task ${longestTaskMs.toFixed(0)} ms`);
      expect.soft(shownMs, `${size} ${name}: answer`).toBeLessThanOrEqual(60);
      expect.soft(longestTaskMs, `${size} ${name}: longest task`).toBeLessThanOrEqual(60);
      if (/garden|formations|open/.test(name)) expect.soft(doneMs, `${size} ${name}: finished`).toBeLessThanOrEqual(1_000);
    }
  });

  test(`moving_and_turning_keep_frame_rate_${size}`, async ({ page }) => {
    await open(page, path);
    for (const kind of ["point", "turn", "move", "zoom"] as const) for (const run of [1, 2]) {
      const { worstMs, middleFrameMs, slowFrames } = await gesture(page, kind);
      console.log(`  ${size} ${kind} ${run}: worst answer ${worstMs.toFixed(0)} ms, middle frame ${middleFrameMs.toFixed(1)} ms, ${slowFrames} of 59 frames over 25 ms`);
      expect.soft(worstMs, `${size} ${kind}: answer`).toBeLessThanOrEqual(60);
      expect.soft(middleFrameMs, `${size} ${kind}: frame`).toBeLessThanOrEqual(17.5);
      await page.waitForTimeout(500);
    }
  });
}

test("a_newer_request_replaces_the_one_in_progress", async ({ page }) => {
  await open(page, PAGES.large);
  // The second click comes while the first garden is still being made.
  const shows = await page.evaluate(async () => {
    const press = () => [...document.querySelectorAll<HTMLElement>(".garden-buttons button")].find((one) => one.textContent === "New garden")!.click();
    const over = document.querySelector<HTMLElement>(".garden-over")!;
    let shows = 0;
    new MutationObserver(() => { if (over.dataset.ready) shows += 1; }).observe(over, { attributeFilter: ["data-ready"] });
    press();
    await new Promise((resolve) => setTimeout(resolve, 60));
    press();
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    return shows;
  });
  expect(shows).toBe(1);
  const places = () => page.locator(".garden-map").evaluate((box) => [...Array(40).keys()].map((index) => (box as unknown as { vizzerGarden: { placeOf(index: number): object | null } }).vizzerGarden.placeOf(index)));
  const now = await places();
  await page.reload();
  await ready(page);
  await page.waitForTimeout(2_300);
  expect(await places()).toEqual(now);
});

test("idle_garden_does_not_repaint", async ({ page }) => {
  await page.addInitScript(() => {
    const counted = window as unknown as { strokes: number }, { drawImage, fill, clearRect } = CanvasRenderingContext2D.prototype;
    counted.strokes = 0;
    const count = <A extends unknown[]>(real: (...given: A) => void) => function (this: CanvasRenderingContext2D, ...given: A) { if (this.canvas.closest?.(".garden-map")) counted.strokes += 1; real.apply(this, given); };
    Object.assign(CanvasRenderingContext2D.prototype, { drawImage: count(drawImage as never), fill: count(fill as never), clearRect: count(clearRect) });
  });
  await open(page, PAGES.small);
  const strokes = () => page.evaluate(() => (window as unknown as { strokes: number }).strokes);
  const before = await strokes();
  expect(before).toBeGreaterThan(0);
  await page.waitForTimeout(1_500);
  expect(await strokes()).toBe(before);
});
