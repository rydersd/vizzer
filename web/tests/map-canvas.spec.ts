import { expect, test, type Browser, type Page } from "@playwright/test";

import { openDeterministicConstellation, setHeaderAside } from "./constellation-states";

type Trace = { method: string; args: unknown[]; transform: number[]; styles: Record<string, unknown>; text?: string; canvas: string }[];
type Sequence = Record<string, { trace: Trace; state: Record<string, unknown> }>;

const recorder = () => {
  const target = globalThis as typeof globalThis & { __vizzerCanvasRecorder?: { reset(): void; take(): Trace } };
  const records: Trace = [];
  const round = (value: unknown): unknown => typeof value === "number" && Number.isFinite(value)
    ? Math.round(value * 1000) / 1000 : typeof value === "string" ? value : value == null ? value : String(value);
  const methods = ["beginPath", "closePath", "moveTo", "lineTo", "arc", "arcTo", "bezierCurveTo", "quadraticCurveTo", "rect", "ellipse", "fill", "stroke", "fillRect", "strokeRect", "clearRect", "fillText", "strokeText", "drawImage", "save", "restore", "translate", "scale", "rotate", "transform", "setTransform", "resetTransform", "clip"] as const;
  const styles = ["fillStyle", "strokeStyle", "font", "lineWidth", "globalAlpha", "textAlign", "textBaseline", "lineCap", "lineJoin"] as const;
  for (const method of methods) {
    const original = CanvasRenderingContext2D.prototype[method];
    if (typeof original !== "function") continue;
    Object.defineProperty(CanvasRenderingContext2D.prototype, method, {
      configurable: true,
      value: function record(this: CanvasRenderingContext2D, ...args: unknown[]) {
        const matrix = this.getTransform();
        const state = Object.fromEntries(styles.map((key) => [key, round(this[key])])) as Record<string, unknown>;
        records.push({ method, args: args.map(round), transform: [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f].map(round) as number[], styles: state,
          ...(method === "fillText" || method === "strokeText" ? { text: String(args[0]) } : {}), canvas: this.canvas.id || "anonymous" });
        return original.apply(this, args as never);
      },
    });
  }
  target.__vizzerCanvasRecorder = { reset: () => { records.length = 0; }, take: () => structuredClone(records) };
};

// The page's clock is stopped; stepping it by hand also runs the waiting frames.
async function pauseAndPaint(page: Page): Promise<void> {
  await page.clock.runFor(250);
}

async function capture(page: Page, name: string, action: () => Promise<void>): Promise<[string, Sequence[string]]> {
  await page.evaluate(() => window.__vizzerCanvasRecorder!.reset());
  await action();
  await pauseAndPaint(page);
  return [name, await page.evaluate(() => ({
    trace: window.__vizzerCanvasRecorder!.take(),
    state: {
      selected: typeof sel === "number" ? DATA.nodes[sel]?.id ?? null : null,
      hover: typeof hover === "number" ? DATA.nodes[hover]?.id ?? null : null,
      camera: [rx, ry, zoom, panX, panY].map((value) => Math.round(value * 1000) / 1000),
      tooltip: document.getElementById("tip")?.textContent ?? "",
      menuOpen: document.getElementById("nodemenu")?.hidden === false,
      dossierOpen: document.documentElement.classList.contains("dossier-open"),
    },
  }))];
}

async function captureSequences(browser: Browser, path: string, touch = false): Promise<Sequence> {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, hasTouch: touch });
  const page = await context.newPage();
  await page.addInitScript(recorder);
  await setHeaderAside(page);
  await openDeterministicConstellation(page, path, "light");
  await pauseAndPaint(page);
  const point = await page.evaluate(() => {
    // Opening a story with an open question fades the rest since owner-question-focus.
    const index = DATA.nodes.findIndex((node, at) => !node.foundation && !node.oq?.length && P[at]?.on);
    if (index < 0) throw new Error("fixture has no visible map node");
    return { index, x: P[index].x, y: P[index].y };
  });
  const sequence = Object.fromEntries([
    await capture(page, "idle_with_labels", async () => {}),
    await capture(page, "hover_known_node_with_tooltip", async () => { await page.mouse.move(point.x, point.y); }),
    await capture(page, "click_to_open", async () => { await page.mouse.click(point.x, point.y); }),
    await capture(page, "drag_to_orbit", async () => {
      await page.evaluate(({ x, y }) => {
        const cv = document.getElementById("cv")!;
        for (const [type, dx, dy] of [["pointerdown", 0, 0], ["pointermove", 32, 18], ["pointerup", 32, 18]] as const)
          cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, button: 0, clientX: x + dx, clientY: y + dy }));
      }, point);
    }),
    await capture(page, "plain_wheel_orbit", async () => { await page.evaluate(({ x, y }) => document.getElementById("cv")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, clientX: x, clientY: y, deltaX: 12, deltaY: 24 })), point); }),
    await capture(page, "ctrl_wheel_zoom", async () => { await page.evaluate(({ x, y }) => document.getElementById("cv")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ctrlKey: true, clientX: x, clientY: y, deltaY: -100 })), point); }),
    await capture(page, "meta_wheel_pan", async () => { await page.evaluate(({ x, y }) => document.getElementById("cv")!.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, metaKey: true, clientX: x, clientY: y, deltaX: 17, deltaY: 23 })), point); }),
    await capture(page, "node_menu_keyboard_and_escape", async () => {
      await page.evaluate(({ x, y }) => document.getElementById("cv")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: x, clientY: y })), point);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Escape");
    }),
    await capture(page, "touch_tap_and_drag", async () => {
      await page.evaluate(({ x, y }) => {
        const cv = document.getElementById("cv")!;
        const fire = (type: string, dx: number, dy: number, pointerId: number) => cv.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, pointerType: "touch", button: 0, clientX: x + dx, clientY: y + dy }));
        fire("pointerdown", 0, 0, 21); fire("pointerup", 0, 0, 21);
        fire("pointerdown", 0, 0, 22); fire("pointermove", 28, 16, 22); fire("pointerup", 28, 16, 22);
      }, point);
    }),
  ]);
  await context.close();
  return sequence;
}

test("canvas_trace_is_repeatable_for_same_page", async ({ browser }) => {
  const [first, second] = await Promise.all([0, 1].map(() => captureSequences(browser, "/map-full.html")));
  expect(second).toEqual(first);
});

test("canvas_traces_match_legacy_for_interactions", async ({ browser }) => {
  const [legacy, current] = await Promise.all(["/legacy/map-full.html", "/map-full.html"].map((path) => captureSequences(browser, path, true)));
  for (const step of Object.keys(legacy)) {
    expect.soft(current[step].state, step).toEqual(legacy[step].state);
    // One line per call, so a difference names the call and not the whole trace.
    const lines = (trace: Trace) => trace.map((call) => JSON.stringify(call));
    const before = lines(legacy[step].trace), after = lines(current[step].trace);
    const at = before.findIndex((line, index) => line !== after[index]);
    expect.soft({ calls: after.length, at, call: after[at] }, step).toEqual({ calls: before.length, at: -1, call: undefined });
    expect(before.length, `${step} draws something`).toBeGreaterThan(0);
  }
});

declare const DATA: { nodes: { id: string; foundation?: boolean; oq?: number[] }[] };
declare const P: { x: number; y: number; on?: boolean }[];
declare const sel: number;
declare const hover: number;
declare const rx: number;
declare const ry: number;
declare const zoom: number;
declare const panX: number;
declare const panY: number;

declare global {
  interface Window { __vizzerCanvasRecorder?: { reset(): void; take(): Trace }; }
}
