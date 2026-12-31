import type { Page } from "@playwright/test";

// Keep this list in lockstep with src/vizzer/render/constellation/views.js.
export const IN_APP_VIEWS = [
  "dashboard", "velocity", "journeys", "roadmap", "structure", "features",
  "completion", "workstreams", "reviews", "ledgers",
] as const;

export type ConstellationState =
  | "map-idle"
  | "panel-open"
  | "panel-on-question"
  | `view-${typeof IN_APP_VIEWS[number]}`
  | "rail-expanded"
  | "search-active"
  | "story-reader-open"
  | "narrow-700";

export const CONSTELLATION_STATES: readonly ConstellationState[] = [
  "map-idle", "panel-open", "panel-on-question",
  ...IN_APP_VIEWS.map((view) => `view-${view}` as const),
  "rail-expanded", "search-active", "story-reader-open", "narrow-700",
];

export const MAP_THEMES = ["light", "dark", "cyber", "orange", "rez", "slate"] as const;
const START = new Date("2026-12-23T12:00:00.000Z");

// The page's clock is stopped at one moment and then stepped by hand, so every
// capture paints the same frames however fast the computer is.
export async function openDeterministicConstellation(page: Page, path: string, theme: string): Promise<void> {
  await page.addInitScript((mode) => {
    localStorage.setItem("vizzer:color-mode", mode);
    // A page opens on the view last used (constellation-submenu.spec.ts). Here every page starts on the map.
    for (const key of Object.keys(localStorage)) if (key.startsWith("vizzer:last-view:")) localStorage.removeItem(key);
    let seed = 0x5eed1234;
    Math.random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x1_0000_0000;
    };
  }, theme);
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: theme === "light" ? "light" : "dark" });
  await page.route("**/api/**", (route) => route.request().url().includes("/api/question-story/")
    ? route.fulfill({ json: { path: "synthetic/story.md", markdown: "# Synthetic story\n\nDeterministic reader body." } })
    : route.fulfill({ status: 404, body: "" }));
  await page.clock.install({ time: START });
  await page.goto(path);
  await page.evaluate(async () => { await document.fonts.ready; });
  await page.clock.pauseAt(new Date(START.getTime() + 60_000));
}

/**
 * Gives the page before the migration and today's the same empty header, for comparing
 * everything below it. The header itself changed on purpose
 * (product-spec/stories/header-counters-and-folded-filters.md); slim-header.spec.ts covers it.
 */
export async function setHeaderAside(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("#top{box-sizing:border-box!important;height:96px!important;overflow:hidden!important}#top,#top *{visibility:hidden!important}");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
}

/** Opens a fresh page in one named state and captures it. Use each page once. */
export async function captureConstellationState(
  page: Page, state: ConstellationState, theme: string, path = "/map-full.html",
): Promise<Buffer> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openDeterministicConstellation(page, path, theme);
  await driveConstellationState(page, state);
  // Requests run on real time, not the page's stopped clock: let answers land first.
  await page.waitForLoadState("networkidle");
  await new Promise((done) => setTimeout(done, 120));
  await page.clock.runFor(500);
  if (await page.locator("#boot").isVisible()) errors.push(`start-up box: ${await page.locator("#boot").innerText()}`);
  if (errors.length) throw new Error(`${theme}/${state}: ${errors.join("; ")}`);
  return page.screenshot({ animations: "disabled" });
}

/** Share of pixels that differ visibly; 1 when the sizes differ. */
export async function pixelDifference(page: Page, left: Buffer, right: Buffer): Promise<number> {
  return page.evaluate(async ([a, b]) => {
    const pixels = async (b64: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${b64}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      return { width: image.width, data: context.getImageData(0, 0, image.width, image.height).data };
    };
    const [first, second] = await Promise.all([pixels(a), pixels(b)]);
    const x = first.data, y = second.data;
    if (first.width !== second.width || x.length !== y.length) return 1;
    let changed = 0;
    for (let i = 0; i < x.length; i += 4) {
      if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 24) changed += 1;
    }
    return changed / (x.length / 4);
  }, [left.toString("base64"), right.toString("base64")] as const);
}

async function driveConstellationState(page: Page, state: ConstellationState): Promise<void> {
  if (state === "narrow-700") {
    await page.setViewportSize({ width: 700, height: 900 });
    await page.evaluate(() => dispatchEvent(new Event("resize")));
    return;
  }
  if (state === "map-idle") return;
  if (state === "panel-open") {
    await page.evaluate(() => openNode(0));
    return;
  }
  if (state === "panel-on-question" || state === "story-reader-open") {
    await page.evaluate(() => {
      const index = DATA.nodes.findIndex((node: { oq?: unknown[] }) => (node.oq || []).length > 0);
      if (index < 0) throw new Error("fixture has no question story");
      openNode(index);
    });
    if (state === "story-reader-open") {
      await page.locator("[data-open-question-story]").first().click();
      await page.locator(".storyreader").waitFor();
    }
    return;
  }
  if (state === "rail-expanded") {
    await page.locator("details.railcapability").nth(1).locator("> summary").click();
    return;
  }
  if (state === "search-active") {
    await page.locator("#searchinput").fill("full story 0");
    return;
  }
  const view = state.replace(/^view-/, "");
  await page.evaluate((next) => switchView(next), view);
}

declare const DATA: { nodes: { oq?: unknown[] }[] };
declare function openNode(index: number): void;
declare function switchView(view: string): void;
