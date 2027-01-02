import { expect, type Page } from "@playwright/test";

import { outline } from "./map-outline";

declare const DATA: { root: string };
declare const RENDER_ID: string;

export type Step<Service> = [
  what: string,
  act: (page: Page, service: Service) => Promise<unknown>,
  /** The step must leave the page as it was. Every other step must change it. */
  expected?: "nothing changes",
];

// Changed on purpose since the old page (story: owner-question-focus): open questions lead the
// panel, and the question filter says that it fades the other stories. The rest must match.
const FILTER_WORDING = [
  ["Show only stories with explicit owner questions", "Bring owner questions forward and fade everything else"],
  ["Remove owner-question filter", "Bring the rest of the map forward again"],
  ["aria-label=Sidebar text size", "aria-label=Text size"],
] as const;

// The count of a search was too long for its line (story: forest-filters). Its two numbers must still match.
const SEARCH_COUNT = /\b(\d+) search results? within (\d+) visible items?\b/g;

// The Views menu names its button and lists the drawings since constellation-submenu.md, and
// constellation-submenu.spec.ts covers both. Its links to the other views must still match.
const OTHER_VIEWS = ["dashboard", "velocity", "journeys", "roadmap", "structure", "features", "completion", "workstreams", "reviews", "ledgers"]
  .map((view) => `#viewmenu [data-view="${view}"]`);

// Light, dark and the computer's setting left the theme list for a control of their own (story:
// constellation-named-themes), so the two theme menus differ; slim-header.spec.ts covers them.

/** Puts the old page's open questions where today's page has them. */
export async function questionsFirst(page: Page): Promise<void> {
  if (!new URL(page.url()).pathname.startsWith("/legacy/")) return;
  await page.locator("#dbody").evaluate((body) => {
    const asked = [...body.children].filter((child) => child.matches(".questionblocker, form.questioncard"));
    if (asked.some((child, at) => body.children[at] !== child)) body.prepend(...asked);
  });
}

/** Everything a person or an assistive tool can tell about some areas, and where the focus is. */
export async function seen(page: Page, areas: readonly string[]): Promise<string> {
  await questionsFirst(page);
  const parts: string[] = [];
  // The header's containers and counter wording changed deliberately. Compare
  // the unchanged controls individually, including their order and state.
  const comparable = areas.flatMap(area => area === "#top" ? ["#title", "#shippedcount", "#defectcount", "#chips", "#sidebartype", "#frictiontoggle", "#restart-service", "#restart-service-status", ...OTHER_VIEWS, "#exportmenu"] : [area]);
  for (const area of comparable) {
    const root = page.locator(area);
    if (!await root.count() || await root.evaluate((node) => (node as HTMLElement).hidden)) { parts.push(`${area}: not shown`); continue; }
    const own = await root.evaluate((node) => {
      const live = [...node.querySelectorAll("input, select"), node].flatMap((field) =>
        field instanceof HTMLInputElement ? [`${field.id}=${field.type === "checkbox" ? field.checked : field.value}`]
          : field instanceof HTMLSelectElement ? [`${field.id}=${field.value}`] : []);
      const value = node.matches("#shippedcount, #defectcount") ? ` text=${node.textContent}` : "";
      // A card or menu opens beside its control, and the slimmer header moved those up.
      const placed = node.matches("#railmenu, #runnercard");
      return `${node.getAttributeNames().sort().map((name) => `${name}=${placed && name === "style" ? "placed" : node.getAttribute(name)}`).join(" ")} [${live.join(", ")}]${value}`;
    });
    // Today's page says nothing about bug gaps when there are none.
    if (area === "#defectcount" && own.endsWith("text=0 bug gaps open")) { parts.push(`${area}: not shown`); continue; }
    parts.push(`${area}: ${own}\n${await outline(page, area)}`);
  }
  const { root, id, focus, page: html } = await page.evaluate(() => {
    const at = document.activeElement;
    const html = document.documentElement;
    return { root: DATA.root, id: RENDER_ID, page: `${[...html.classList].filter((name) => !/^question-(focus|answering)$/.test(name)).join(" ")} ${html.dataset.theme} ${html.dataset.view}`,
      focus: at?.id === "questionfilter" ? "questionfilter"
        // Background moved into the Look menu, whose own button takes the focus back.
        : at?.id === "background-open" || at?.matches("#lookmenu > summary") ? "background" : at ? `${at.tagName} #${at.id} .${at.className} ${at.textContent!.replace(/\s+/g, "").slice(0, 80)}` : "" };
  });
  const text = FILTER_WORDING.reduce((all, [old, today]) => all.replaceAll(old, today),
    [`focus: ${focus}`, `page: ${html}`, ...parts].join("\n----\n"));
  return text.replace(SEARCH_COUNT, "$1 of $2 match").replaceAll("/legacy/", "/").replaceAll(" data-built=1", "").replaceAll(id, "RENDER_ID")
    .replaceAll(encodeURIComponent(root), "ROOT").replaceAll(root, "ROOT");
}

/** What the page shows once two looks in a row agree. */
async function settled(page: Page, areas: readonly string[]): Promise<string> {
  let last = await seen(page, areas);
  for (let look = 0; look < 40; look += 1) {
    await new Promise((resolve) => setTimeout(resolve, 60));
    const next = await seen(page, areas);
    if (next === last) return next;
    last = next;
  }
  throw new Error("The page never came to rest.");
}

/** Does the same things on the page before the migration and on today's, and compares what both show after each. */
export async function sameAtEveryStep<Service>(
  before: [Page, Service], now: [Page, Service], areas: readonly string[], steps: Step<Service>[],
): Promise<void> {
  let last = await settled(before[0], areas);
  await expect.poll(() => seen(now[0], areas), { message: "at the start" }).toBe(last);
  for (const [what, act, expected] of steps) {
    await act(...before);
    if (expected) expect(await settled(before[0], areas), `${what}: should change nothing`).toBe(last);
    else await expect.poll(() => seen(before[0], areas), { message: `${what}: should change something` }).not.toBe(last);
    last = await settled(before[0], areas);
    await act(...now);
    await expect.poll(() => seen(now[0], areas), { message: what }).toBe(last);
  }
}
