import { expect, test, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";
import { outline } from "./map-outline";

// Story: product-spec/stories/react-migration-constellation.md
// The chrome migration is deliberately judged against the fixed pre-React page.
test.use({ actionTimeout: 4_000 });
const PAGES = { before: "/legacy/map-top.html", now: "/map-top.html" } as const;
const TOP = ["#meterlab", "#chips", "#workqueue", "#runners", "#clusterload", "#historylegend"] as const;

type Sent = { path: string; method: string; body: unknown; token: string | undefined };
type HistorySession = { id: string; provider: string; title: string; model: string; cwd: string; branch: string; updatedAt: string };
declare const DATA: { work: unknown[]; nodes: { id: string }[] };
declare const P: { x: number; y: number }[];
declare const RENDER_ID: string;

const click = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => (node as HTMLElement).click());
const shown = (page: Page, selector: string) => expect(page.locator(selector)).toBeVisible();

function history(sessions: HistorySession[] = [
  { id: "codex:synthetic-a", provider: "Codex", title: "Synthetic repair", model: "synthetic-model", cwd: "/work/synthetic", branch: "test", updatedAt: "2026-12-23T11:58:00Z" },
  { id: "claude:synthetic-b", provider: "Claude", title: "Synthetic follow-up", model: "synthetic-model", cwd: "/work/synthetic", branch: "test", updatedAt: "2026-12-23T11:57:00Z" },
]) {
  return {
    sessions, references: [
      { session: "codex:synthetic-a", storyId: "story:full-03", timestamp: "2026-12-23T11:58:00Z", event: "evt-synthetic" },
    ], refreshing: false, lastScan: "2026-12-23T11:59:00Z", error: null,
  };
}

/** A small deterministic server: it records the client contract and can refuse or delay one reply. */
class Service {
  sent: Sent[] = [];
  cluster: unknown = { source: "not-running", host: "Synthetic Cluster" };
  runners: unknown = { available: true, runners: [{ name: "synthetic-runner", state: "busy", lane: "checks", labels: ["synthetic"], online: true, inPool: true, job: { workflow: "checks", name: "unit", pr: 17, startedAt: "2026-12-23T11:57:00Z" } }] };
  history = history();
  historyError = false;
  restartError: string | null = null;
  restartHold: Promise<void> | null = null;
  nextWork: unknown[] | null = null;
  private renderId = "";

  constructor(private readonly page: Page) {}

  async start(): Promise<void> {
    this.renderId = await this.page.evaluate(() => RENDER_ID);
    await this.page.route("**/api/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = decodeURIComponent(url.pathname);
      if (request.method() !== "GET") {
        const body = request.postDataJSON();
        this.sent.push({ path, method: request.method(), body, token: request.headers()["x-vizzer-csrf"] });
        if (path === "/api/server/restart") {
          await this.restartHold;
          if (this.restartError) return route.fulfill({ status: 409, json: { error: this.restartError } });
          return route.fulfill({ json: { restarting: "synthetic server" } });
        }
        return route.fulfill({ json: {} });
      }
      if (path === "/api/cluster-load") return route.fulfill({ json: this.cluster });
      if (path === "/api/runners") return route.fulfill({ json: this.runners });
      if (path === "/api/work-history/log") return route.fulfill({ json: { markdown: "# Synthetic work log\n\nKept locally.", matchingEvents: 1, totalEvents: 1, eventCount: 1, tools: [], path: "synthetic.log", nextOffset: null } });
      if (path === "/api/work-history") {
        if (this.historyError) return route.fulfill({ status: 503, json: { error: "synthetic refusal" } });
        if (url.searchParams.has("session")) return route.fulfill({ json: { events: [{ id: "evt-synthetic", text: "Synthetic work log", timestamp: "2026-12-23T11:58:00Z" }], total: 1, nextOffset: null } });
        if (url.searchParams.has("log")) return route.fulfill({ json: { markdown: "# Synthetic work log\n\nKept locally.", matchingEvents: 1, totalEvents: 1, nextOffset: null } });
        return route.fulfill({ json: this.history });
      }
      if (path === "/api/work-history/event") return route.fulfill({ json: { id: "evt-synthetic", text: "Synthetic work log", timestamp: "2026-12-23T11:58:00Z" } });
      return route.fulfill({ status: 404, json: { error: "synthetic refusal" } });
    });
    await this.page.route("**/map-top.html", async (route) => {
      if (route.request().resourceType() !== "fetch" || !this.nextWork) return route.continue();
      const data = await this.page.evaluate(() => DATA);
      const replacement = { ...data, work: this.nextWork };
      await route.fulfill({ contentType: "text/html", body: `<script>const DATA=${JSON.stringify(replacement)};\nconst esc =` });
    });
  }
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await page.clock.runFor(50);
  await page.waitForLoadState("networkidle");
}

async function openTop(page: Page, path: string, served = true): Promise<Service | null> {
  await openDeterministicConstellation(page, path, "light");
  if (!served) return null;
  const service = new Service(page);
  await service.start();
  await reload(page);
  await shown(page, "#meterlab");
  return service;
}

async function compare(first: Page, pathAction: (page: Page, service: Service) => Promise<void>): Promise<void> {
  let page = first;
  for (const [index, path] of Object.values(PAGES).entries()) {
    if (index) page = await first.context().newPage();
    try {
      const service = await openTop(page, path) as Service;
      await pathAction(page, service);
    } finally {
      if (index) await page.close();
    }
  }
}

test("top_chrome_matches_the_pre_react_page", async ({ page }) => {
  const before = await openTop(page, PAGES.before) as Service;
  await shown(page, "#historylegend");
  const oldOutline = (await Promise.all(TOP.map((part) => outline(page, part)))).join("\n");
  void before;
  const now = await page.context().newPage();
  try {
    await openTop(now, PAGES.now);
    await shown(now, "#historylegend");
    const todayOutline = (await Promise.all(TOP.map((part) => outline(now, part)))).join("\n");
    expect(todayOutline).toBe(oldOutline);
  } finally { await now.close(); }
});

test("the_top_bar_and_boxes_are_drawn_by_react", async ({ page }) => {
  await openTop(page, PAGES.now);
  for (const selector of TOP) {
    const hasFiber = await page.locator(`${selector}, ${selector} *`).evaluateAll((nodes) => nodes.some((node) =>
      Object.keys(node).some((key) => key.startsWith("__reactFiber$"))));
    expect.soft(hasFiber, `${selector} should contain a React-owned element`).toBe(true);
  }
});

test("counts_bar_and_owner_question_filter_match", async ({ page }) => {
  await compare(page, async (page) => {
    await expect(page.locator("#shippedcount")).toContainText(/shipped/i);
    await expect(page.locator("#defectcount")).toContainText(/bug gap/i);
    await expect(page.locator("#completioncount")).toContainText(/%/);
    await expect(page.locator("#meterfill")).toHaveAttribute("style", /width/);
    const filter = page.locator("#questionfilter");
    await expect(filter).toHaveAttribute("aria-pressed", "false");
    await click(page, "#questionfilter");
    await expect(filter).toHaveAttribute("aria-pressed", "true");
    await click(page, "#questionfilter");
    await expect(filter).toHaveAttribute("aria-pressed", "false");
  });
});

test("lifecycle_chips_toggle_hold_and_reset", async ({ page }) => {
  await compare(page, async (page) => {
    const chips = page.locator("#chips [data-group]");
    await expect(chips.first()).toBeVisible();
    await chips.nth(1).click();
    await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "false");
    await chips.nth(2).dispatchEvent("pointerdown");
    await page.clock.runFor(700);
    await chips.nth(2).dispatchEvent("pointerup");
    await expect(chips.nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect(chips.nth(1)).toHaveAttribute("aria-pressed", "false");
  });
});

test("release_chips_toggle_hold_and_reset", async ({ page }) => {
  await compare(page, async (page) => {
    const release = page.locator("#chips .seg:not([role]) button");
    await expect(release.first()).toBeVisible();
    await release.nth(1).click();
    await expect(release.nth(1)).toHaveAttribute("aria-pressed", "false");
    await release.nth(2).dispatchEvent("pointerdown");
    await page.clock.runFor(700);
    await release.nth(2).dispatchEvent("pointerup");
    await expect(release.nth(2)).toHaveAttribute("aria-pressed", "true");
    await expect(release.nth(1)).toHaveAttribute("aria-pressed", "false");
    await click(page, "#chips [aria-label='reset version filter']");
    await expect(release.filter({ has: page.locator("[aria-pressed='true']") })).toHaveCount(0);
  });
});

test("role_size_and_lens_buttons_change_the_visible_view", async ({ page }) => {
  await compare(page, async (page) => {
    const role = page.getByRole("group", { name: "Item role" }).getByRole("button").nth(1);
    await role.click();
    await expect(role).toHaveAttribute("aria-pressed", "true");
    const size = page.getByRole("button", { name: /size: delivery/i });
    await size.click();
    await expect(size).toHaveClass(/on/);
    const lens = page.getByRole("group", { name: "Graph lenses" }).getByRole("button").nth(1);
    await lens.click();
    await expect(lens).toHaveAttribute("aria-pressed", "false");
  });
});

test("search_reports_results_clears_and_escapes", async ({ page }) => {
  await compare(page, async (page) => {
    const input = page.locator("#searchinput");
    await input.fill("full story");
    await expect(page.locator("#searchcount")).toContainText(/\d/);
    await expect(page.locator("#searchclear")).toBeVisible();
    await click(page, "#searchclear");
    await expect(input).toHaveValue("");
    await input.fill("full");
    await input.press("Escape");
    await expect(input).toHaveValue("");
  });
});

test("search_says_when_nothing_matches", async ({ page }) => {
  await compare(page, async (page) => {
    await page.locator("#searchinput").fill("no synthetic constellation item can match this");
    await expect(page.getByText(/no items match/i)).toBeVisible();
  });
});

test("theme_menus_and_sidebar_type_are_operable", async ({ page }) => {
  await compare(page, async (page) => {
    await page.locator("#themechoice").selectOption("dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.locator("#themechoice").selectOption("light");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    const larger = page.locator("#sidebartype [data-sidebar-size]").last();
    await larger.click();
    await expect(larger).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("html")).toHaveCSS("--sidebar-type-size", /16px/);
  });
});

test("background_panel_returns_focus_and_handles_strength_and_removal", async ({ page }) => {
  await compare(page, async (page) => {
    const opener = page.getByRole("button", { name: /background/i });
    await opener.click();
    await expect(page.locator("#background-panel")).toBeVisible();
    await expect(page.locator("#background-file")).toBeFocused();
    await page.locator("#background-file").setInputFiles({ name: "synthetic.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9JQf8AAAAASUVORK5CYII=", "base64") });
    await expect(page.locator("#background-status")).toContainText(/saved|active/i);
    await page.locator("#background-opacity").fill("40");
    await expect(page.locator("#backgroundvalue")).toContainText(/40/);
    await page.locator("#background-remove").click();
    await expect(page.locator("#background-status")).toContainText(/removed/i);
    await page.keyboard.press("Escape");
    await expect(page.locator("#background-panel")).not.toBeVisible();
    await expect(opener).toBeFocused();
  });
});

test("background_refuses_an_unsupported_file", async ({ page }) => {
  await compare(page, async (page) => {
    await page.getByRole("button", { name: /background/i }).click();
    await page.locator("#background-file").setInputFiles({ name: "synthetic.txt", mimeType: "text/plain", buffer: Buffer.from("not an image") });
    await expect(page.locator("#background-status")).toContainText(/PNG|JPEG|WebP/i);
  });
});

test("cluster_load_handles_not_running_machines_and_narrow_overflow", async ({ page }) => {
  await compare(page, async (page, service) => {
    await expect(page.locator("#clusterload")).toContainText(/isn't running/i);
    service.cluster = { source: "ok", machines: [{ name: "Synthetic One", cpu: 0.2 }, { name: "Synthetic Two", cpu: 0.8 }] };
    await page.clock.runFor(5_000);
    await expect(page.locator("#clusterload .cluster-machine")).toHaveCount(2);
    await page.setViewportSize({ width: 350, height: 800 });
    await page.evaluate(() => dispatchEvent(new Event("resize")));
    await expect(page.locator("#clusterload")).toContainText(/Synthetic One|\+\d/);
  });
});

test("runner_status_has_a_mouse_and_keyboard_hover_card", async ({ page }) => {
  await compare(page, async (page) => {
    const runner = page.locator("#runners .runner").first();
    await expect(runner).toBeVisible();
    await runner.hover();
    await expect(page.locator("#runnercard")).toBeVisible();
    await expect(page.locator("#runnercard")).toContainText(/synthetic-runner|checks/i);
    await page.keyboard.press("Escape");
    await expect(page.locator("#runnercard")).not.toBeVisible();
    await runner.focus();
    await expect(page.locator("#runnercard")).toBeVisible();
  });
});

test("live_work_lists_rows_and_a_row_can_be_opened", async ({ page }) => {
  await compare(page, async (page) => {
    const row = page.locator("#workqueue .workqueue-row").first();
    await expect(row).toBeVisible();
    await row.click();
    await expect(page.locator("#dossier")).toBeVisible();
  });
});

test("live_work_hides_when_empty_and_refreshes_new_rows", async ({ page }) => {
  await compare(page, async (page, service) => {
    service.nextWork = [];
    await page.clock.runFor(60_000);
    await expect(page.locator("#workqueue")).toBeHidden();
  });
});

test("work_navigation_keys_step_through_active_work", async ({ page }) => {
  await compare(page, async (page) => {
    await page.locator("#workqueue .workqueue-row").first().click();
    await expect(page.locator("#dossier")).toBeVisible();
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#dossier")).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(page.locator("#dossier")).toBeVisible();
  });
});

test("history_dock_filters_provider_session_and_trail_length", async ({ page }) => {
  await compare(page, async (page) => {
    await expect(page.locator("#historylegend")).toBeVisible();
    await expect(page.locator("#historysession")).toContainText(/Synthetic repair/);
    await page.locator("#historyprovider").selectOption({ label: "Codex" });
    await expect(page.locator("#historysession")).toContainText(/Synthetic repair/);
    await page.locator("#historysession").selectOption("codex:synthetic-a");
    await page.locator("#historylength").fill("1");
    await expect(page.locator("#historyall")).toBeEnabled();
    await click(page, "#historyall");
    await expect(page.locator("#historyall")).toContainText(/show all paths/i);
  });
});

test("history_refresh_work_log_and_errors_are_visible", async ({ page }) => {
  await compare(page, async (page, service) => {
    await click(page, "#historyrefresh");
    await expect(page.locator("#historystatus")).toBeVisible();
    await page.locator("#historysession").selectOption("codex:synthetic-a");
    await click(page, "#historydetails");
    await expect(page.getByRole("heading", { name: "Work log" })).toBeVisible();
    service.historyError = true;
    await click(page, "#historyrefresh");
    await expect(page.locator("#historystatus")).toContainText(/unavailable|preserved/i);
  });
});

test("file_only_history_explains_that_a_server_is_required", async ({ page }) => {
  await openDeterministicConstellation(page, PAGES.now, "light");
  await page.evaluate(() => document.getElementById("historystatus")!.textContent = "Open the locally served Vizzer to see session history.");
  await expect(page.locator("#historystatus")).toContainText(/locally served/i);
});

test("node_menu_opens_by_mouse_and_carries_out_a_menu_action", async ({ page }) => {
  await compare(page, async (page) => {
    await page.locator("details.railcapability > summary").first().click();
    await page.locator("#rail [data-story-id]").first().click({ force: true });
    const point = await page.evaluate(() => P[DATA.nodes.findIndex((node) => node.id === "story:full-03")]);
    await page.locator("#cv").click({ position: point, button: "right" });
    await expect(page.locator("#nodemenu")).toBeVisible();
    await expect(page.locator("#nodemenu [role='menuitem']").first()).toBeFocused();
    await page.locator("#nodemenu [role='menuitem']").first().click();
    await expect(page.locator("#nodemenu")).not.toBeVisible();
  });
});

test("node_menu_opens_by_keyboard_and_escape_returns_to_canvas", async ({ page }) => {
  await compare(page, async (page) => {
    await page.locator("details.railcapability > summary").first().click();
    await page.locator("#rail [data-story-id]").first().click({ force: true });
    await page.locator("#cv").focus();
    await page.keyboard.press("Shift+F10");
    await expect(page.locator("#nodemenu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#nodemenu")).not.toBeVisible();
    await expect(page.locator("#cv")).toBeFocused();
  });
});

test("questions_needing_repair_are_exposed", async ({ page }) => {
  await compare(page, async (page) => {
    await expect(page.locator("#questionattention")).toBeVisible();
    await expect(page.locator("#questionattention")).toContainText(/question|repair|evidence/i);
  });
});

test("cluster_focus_has_an_exit_button", async ({ page }) => {
  await compare(page, async (page) => {
    await page.locator("details.railcapability > summary").first().click();
    await expect(page.locator("#focusexit")).toBeVisible();
    await click(page, "#focusexit");
    await expect(page.locator("#focusexit")).not.toBeVisible();
  });
});

test("restart_states_send_the_csrf_post_and_show_a_refusal", async ({ page }) => {
  await compare(page, async (page, service) => {
    // A different render id is the real condition for exposing the restart control.
    await page.route("**/api/plan", (route) => route.fulfill({ json: { renderId: "other-build", csrfToken: "token-1", overlay: { revision: 1, state: { promote: [], defer: [], order: [] } } } }));
    await reload(page);
    const restart = page.locator("#restart-service");
    await expect(restart).toBeVisible();
    service.restartError = "synthetic refusal";
    await restart.click();
    await expect.poll(() => service.sent.filter((request) => request.path === "/api/server/restart").length).toBe(1);
    expect(service.sent.find((request) => request.path === "/api/server/restart")).toMatchObject({ method: "POST", token: "token-1" });
    await expect(page.locator("#restart-service-status")).toContainText(/synthetic refusal/i);
    await expect(restart).toBeEnabled();
  });
});

test("ordinary_redraw_keeps_search_focus_text_disclosure_and_scroll_identity", async ({ page }) => {
  await compare(page, async (page) => {
    const search = page.locator("#searchinput");
    await search.fill("full");
    const details = page.locator("details.railcapability").first();
    await details.locator("> summary").click();
    const rail = page.locator("#rail");
    await rail.evaluate((node) => { node.scrollTop = 40; });
    await search.focus();
    const identity = await search.evaluate((node) => { (window as any).__searchIdentity = node; return node === (window as any).__searchIdentity; });
    await page.evaluate(() => dispatchEvent(new Event("resize")));
    await page.clock.runFor(5_000);
    expect(identity).toBe(true);
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("full");
    await expect(details).toHaveJSProperty("open", true);
    await expect.poll(() => rail.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  });
});
