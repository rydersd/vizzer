import { expect, test, type Page } from "@playwright/test";

import { openDeterministicConstellation } from "./constellation-states";
import { outline } from "./map-outline";
import { questionsFirst } from "./map-steps";

// Story: product-spec/stories/react-migration-constellation.md
// The story panel: every behaviour runs on the page before the migration and on today's page.
test.use({ actionTimeout: 4_000 });
const PAGES = { before: "/legacy/map-panel.html", now: "/map-panel.html" } as const;
const PARTS = ["#dossieridentity", "#dbody", "#dossierfooter"] as const;

type Answer = Record<string, unknown>;
type Question = { id: string; storyId: string; fingerprint: string; options: { id: string; label: string }[] };
declare const DATA: { root: string; nodes: { id: string; t: string }[]; groups: { id: string }[]; questions: Question[] };
declare const RENDER_ID: string;
declare function openNode(index: number): void;
declare function openHierarchyDetails(group: string): void;
declare function openPlanningArea(id: string): Promise<void>;
declare function refreshDossier(): void;

const panel = (page: Page) => page.locator("#dossier");
const press = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => (node as HTMLElement).click());
const open = (page: Page, story: string) => page.evaluate((id) => openNode(DATA.nodes.findIndex((node) => node.id === id)), story);

/** A stand-in for `vizzer serve`: it remembers what was sent and can refuse. */
class Service {
  sent: { path: string; method: string; token: string; body: any }[] = [];
  refuse: string | null = null;
  missing = new Set<string>();
  hold: Promise<void> | null = null;
  revision = 7;
  decisions: Answer[] = [];
  queues: Record<string, string[]> = { codex: [], claude: ["story:full-05"] };

  constructor(private page: Page) {}

  async start(): Promise<void> {
    // Read once: the page cannot be asked while it reloads.
    const { renderId, questions } = await this.page.evaluate(() => ({ renderId: RENDER_ID, questions: DATA.questions }));
    await this.page.route("**/api/**", async (route) => {
      const request = route.request(), path = decodeURIComponent(new URL(request.url()).pathname);
      if (request.method() !== "GET") {
        const body = request.postDataJSON();
        this.sent.push({ path, method: request.method(), token: request.headers()["x-vizzer-csrf"], body });
        await this.hold;
        if (this.refuse) return route.fulfill({ status: 409, json: { error: this.refuse } });
        return route.fulfill({ json: await this.accept(path, body) });
      }
      if (this.missing.has(path)) return route.fulfill({ status: 503, json: { error: "off" } });
      const common = { renderId, csrfToken: "token-1" };
      const replies: Record<string, () => Promise<unknown> | unknown> = {
        "/api/questions": () => ({ ...common, revision: this.revision, decisions: this.decisions, questions }),
        "/api/discussions": () => ({ ...common, queue: { revision: 3, queues: this.queues, requests: [] } }),
        "/api/plan": () => ({ ...common, overlay: { revision: 2, state: { promote: ["story:full-01"], defer: [], order: ["story:full-01"] } } }),
        "/api/area-chat": () => ({ areas: [{ id: "paint", title: "Paint & <ink>", capability: "drawing", groupId: "" }] }),
        "/api/area-chat/paint": () => ({ title: "Paint & <ink>", project: "Full", purpose: "Why **paint**", plans: "", messages: [
          { id: "m1", author: "Owner", createdAt: "2026-12-20T10:00:00Z", text: "Is it <wet>?" }], pending: 1, csrfToken: "token-1" }),
      };
      if (replies[path]) return route.fulfill({ json: await replies[path]() });
      if (path.endsWith("/body")) return route.fulfill({ body: "# Whole story\n\nAll of **it**." });
      if (path.startsWith("/api/question-story/")) return route.fulfill({ json: { path: "docs/story.md", markdown: "# A story\n\nIts text." } });
      return route.fulfill({ status: 404, json: { error: "off" } });
    });
  }

  private async accept(path: string, body: any): Promise<unknown> {
    if (path === "/api/questions/answers") {
      this.revision += 1;
      const questions = await this.page.evaluate(() => DATA.questions);
      const decisions = body.answers.map((entry: any) => ({
        question: questions.find((question) => question.id === entry.questionId), fingerprint: entry.expectedFingerprint,
        revision: this.revision, answeredAt: "2026-12-23T12:02:00Z", answeredBy: "Owner", ...entry.answer }));
      this.decisions.push(...decisions);
      return { revision: this.revision, decisions };
    }
    if (path.endsWith("/revise")) {
      const decision = await this.page.evaluate((id) => {
        const shown = (DATA as unknown as { decisions: any[] }).decisions.find((entry) => entry.id === id);
        return { question: shown, fingerprint: shown.fingerprint };
      }, path.split("/")[3]);
      this.revision += 1;
      return { revision: this.revision, decision: { ...decision, revision: this.revision, supersedes: body.supersedes,
        superseded: [{ revision: body.supersedes, choice: "Wash first", answeredAt: "2026-12-19T10:00:00Z", answeredBy: "Owner" }],
        answeredAt: "2026-12-23T12:02:00Z", answeredBy: "Owner", ...body.answer } };
    }
    if (path === "/api/discussions/queue") {
      this.queues = { ...this.queues, [body.provider]: [body.storyId, ...this.queues[body.provider]] };
      return { changed: true, queue: { revision: 4, queues: this.queues, requests: body.request ? [{
        kind: body.request.kind, storyId: body.storyId, state: "queued", provider: body.provider, fingerprint: "0123456789abcdef" }] : [] } };
    }
    if (path === "/api/plan/analyze") return { analysis: { delta: { newPrerequisites: ["story:full-00"] }, warnings: ["Tight <fit>"],
      recommendations: { after: ["story:full-04"], displaced: [] }, opportunityCost: { displacedCurrentV1Targets: [] },
      releaseImplications: { affectedReleases: ["R1"] } } };
    return {};
  }
}

/** The page's clock is stopped, so what it does "right away" needs a push. */
async function reload(page: Page): Promise<void> {
  await page.reload();
  await page.clock.runFor(50);
  await page.waitForLoadState("networkidle");
}

async function openPanelPage(page: Page, path: string, served = true): Promise<Service> {
  const service = new Service(page);
  await openDeterministicConstellation(page, path, "light");
  if (served) {
    // Routes added last are asked first: load again with the service answering.
    await service.start();
    await reload(page);
    await expect(page.locator("#planningareas")).toBeAttached();
  }
  return service;
}

/** What the panel shows, without the parts that name this copy of the page. */
async function shown(page: Page): Promise<string> {
  await questionsFirst(page);
  const parts = await Promise.all(PARTS.map((part) => outline(page, part)));
  const { root, id } = await page.evaluate(() => ({ root: DATA.root, id: RENDER_ID }));
  return parts.join("\n----\n").replaceAll("/legacy/", "/").replaceAll(id, "RENDER_ID")
    .replaceAll(encodeURIComponent(root), "ROOT").replaceAll(root, "ROOT");
}

for (const served of [true, false]) {
  test(`the_panel_keeps_its_content_for_every_story (${served ? "served" : "service off"})`, async ({ context }) => {
    test.setTimeout(120_000);
    const [before, now] = [await context.newPage(), await context.newPage()];
    await openPanelPage(before, PAGES.before, served);
    await openPanelPage(now, PAGES.now, served);
    const stories = await before.evaluate(() => DATA.nodes.map((node) => node.id));
    expect(stories.length).toBeGreaterThan(40);
    const differing: string[] = [];
    for (const [at, id] of stories.entries()) {
      for (const page of [before, now]) await page.evaluate((index) => openNode(index), at);
      const [expected, actual] = [await shown(before), await shown(now)];
      expect(expected.split("\n").length, id).toBeGreaterThan(id.startsWith("doc:") ? 10 : 30);
      if (expected !== actual) differing.push(id);
      if (differing.length === 1 && differing[0] === id) expect.soft(actual, id).toBe(expected);
    }
    expect(differing).toEqual([]);
    for (const group of await before.evaluate(() => DATA.groups.map((entry) => entry.id))) {
      for (const page of [before, now]) await page.evaluate((id) => openHierarchyDetails(id), group);
      expect.soft(await shown(now), group).toBe(await shown(before));
    }
    if (!served) return;
    for (const page of [before, now]) {
      await page.evaluate(() => openPlanningArea("paint"));
      await expect(page.locator(".areamessages article")).toHaveCount(1);
    }
    expect.soft(await shown(now), "planning area").toBe(await shown(before));
  });
}

/** Elements in the panel that React did not create, apart from rendered Markdown. */
const strangers = (page: Page) => page.evaluate((parts) => parts.flatMap((part) =>
  [...document.querySelectorAll(`${part} *`)].filter((node) => !Object.keys(node).some((key) => key.startsWith("__reactFiber$"))
    && !node.parentElement!.closest(".storymd, .storymarkdown") && !node.hasAttribute("data-scroll-preserver"))
    .map((node) => `${part} <${node.tagName.toLowerCase()} class="${node.className}">`)).slice(0, 5), [...PARTS]);

test("the_panel_is_drawn_by_react", async ({ page }) => {
  await openPanelPage(page, PAGES.now);
  const drawn = async (what: string) => {
    expect.soft(await page.locator("#dossieridentity *").count(), what).toBeGreaterThan(0);
    expect.soft(await strangers(page), what).toEqual([]);
  };
  for (const at of ["00", "02", "03", "04", "05", "06", "08"]) {
    await open(page, `story:full-${at}`);
    await drawn(`story ${at}`);
  }
  await open(page, "doc:spec");
  await drawn("document");
  await page.evaluate(() => openHierarchyDetails("capability:drawing"));
  await drawn("group");
  await page.evaluate(() => openPlanningArea("paint"));
  await expect(page.locator(".areamessages article")).toHaveCount(1);
  await drawn("planning area");
  // The page no longer builds the panel as text, and nothing turns text into elements for React.
  const scripts = await page.locator("script:not([src]):not([data-vizzer-react])").allTextContents();
  const source = scripts.join("\n");
  expect.soft(source.split("dbody.innerHTML").length - 1, "writes to the panel body").toBe(0);
  for (const gone of ["dossierIdentity.innerHTML", "dossierFooter.innerHTML", "function questionCard(", "function decisionCard(",
    "function planSection(", "function storySidebarSectionsMarkup(", "function testReviewMarkup(", "function nodeInsightMarkup(",
    "function storyDiscussionActions(", "function bindQuestionControls(", "function bindPlanControls("]) {
    expect.soft(source.includes(gone), `${gone} is gone`).toBe(false);
  }
});

test("a_redraw_keeps_what_the_reader_is_doing", async ({ page }) => {
  await openPanelPage(page, PAGES.now);
  await open(page, "story:full-03");
  const comment = page.locator('form[data-question-id="question:synthetic-10"] [data-question-comment]');
  await press(page, 'form[data-question-id="question:synthetic-10"] [data-question-feedback]');
  await press(page, '[data-story-accordion="definition-of-done"]');
  await press(page, "[data-chat-overflow]");
  await comment.fill("Half a thought");
  await comment.evaluate((node) => {
    (node as HTMLTextAreaElement).setSelectionRange(4, 6);
    (window as unknown as { kept: Element }).kept = node;
  });
  const place = await page.locator("#dbody").evaluate((node) => node.scrollTop);
  await page.evaluate(() => refreshDossier());
  await expect(comment).toBeFocused();
  expect(await comment.evaluate((node) => (window as unknown as { kept: Element }).kept === node)).toBe(true);
  expect(await comment.evaluate((node) => [(node as HTMLTextAreaElement).selectionStart, (node as HTMLTextAreaElement).selectionEnd])).toEqual([4, 6]);
  await expect(page.locator('[data-story-accordion-panel="definition-of-done"]')).toBeVisible();
  await expect(page.locator("[data-chat-menu]")).toBeVisible();
  expect(await page.locator("#dbody").evaluate((node) => node.scrollTop)).toBe(place);
  // Another story starts fresh.
  await open(page, "story:full-04");
  await open(page, "story:full-03");
  await expect(page.locator('[data-story-accordion-panel="definition-of-done"]')).toBeHidden();
  await expect(comment).toHaveValue("Half a thought");
});

// The page before the migration drew these buttons and never connected them.
test("a_stuck_story_in_a_group_opens", async ({ page }) => {
  await openPanelPage(page, PAGES.now);
  await page.evaluate(() => openHierarchyDetails("capability:drawing"));
  const stuck = page.locator(".groupstuck button").first();
  const title = await stuck.locator("b").textContent();
  await stuck.evaluate((node) => (node as HTMLElement).click());
  await expect(page.locator("#dossieridentity h2")).toHaveText(title!);
});

for (const [name, path] of Object.entries(PAGES)) {
  test.describe(name, () => {
    test("an_answer_is_chosen_sent_and_shown", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-03");
      const submit = page.locator("[data-question-submit]");
      await expect(page.locator("form[data-question-id]")).toHaveCount(2);
      if (path === PAGES.now) await expect(page.locator("html")).toHaveClass(/question-answering/);
      await expect(submit).toBeDisabled();
      await press(page, 'form[data-question-id="question:synthetic-01"] [data-question-option]');
      await expect(page.locator("[data-question-queue-status]")).toHaveText("1 selected · 1 remaining");
      const second = 'form[data-question-id="question:synthetic-10"]';
      await press(page, `${second} [data-question-option][value="wash"]`);
      await press(page, `${second} [data-plan-case][value="opens"]`);
      await press(page, `${second} [data-option-feedback="ink"]`);
      await page.locator(`${second} [data-option-comment="ink"]`).fill("Too <quick>");
      await expect(page.locator(`${second} .questionstatus`)).toHaveClass(/ready/);
      await expect(submit).toBeEnabled();
      await submit.evaluate((node) => (node as HTMLElement).click());
      // The panel moves on to the next open question by itself.
      await expect(page.locator("#dossieridentity h2")).toContainText("Full story 06");
      await expect(page.locator("[data-question-option]").first()).toBeFocused();
      await open(page, "story:full-03");
      await expect(page.locator(".questioncard.answered")).toHaveCount(2);
      await expect(page.locator("form[data-question-id]")).toHaveCount(0);
      // The last answer brings the rest of the page forward again.
      await expect(page.locator("html")).not.toHaveClass(/question-(focus|answering)/);
      const [request] = service.sent;
      expect(request).toMatchObject({ path: "/api/questions/answers", token: "token-1", body: { expectedRevision: 7 } });
      expect(request.body.answers.map((entry: any) => entry.answer)).toEqual([
        { kind: "option", optionId: "continue" },
        { kind: "option", optionId: "wash", optionComments: { ink: "Too <quick>" }, includedCaseIds: ["draws"] }]);
      expect(await page.locator("#dbody").evaluate((node) => node.scrollTop)).toBe(0);
    });

    test("question_text_stays_text", async ({ page }) => {
      await openPanelPage(page, path);
      const attack = "</h3><img src=x onerror=alert(1)>";
      await page.evaluate((text) => {
        const question = DATA.questions.find((entry) => entry.id === "question:synthetic-01") as any;
        Object.assign(question, { prompt: text, falsifier: text, evidence: [text], recommendation: { ...question.recommendation, rationale: text } });
        question.options[0].tradeoff = text;
      }, attack);
      await open(page, "story:full-03");
      const card = page.locator('form[data-question-id="question:synthetic-01"]');
      await expect(card.locator("h3")).toHaveText(attack);
      expect((await card.innerText()).split(attack).length - 1).toBe(5);
      await expect(page.locator("#dossier img")).toHaveCount(0);
    });

    test("an_answer_on_its_way_cannot_be_sent_twice", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-06");
      let release = () => {};
      service.hold = new Promise((done) => { release = done; });
      await press(page, "[data-question-option]");
      await press(page, "[data-question-submit]");
      const submit = page.locator("[data-question-submit]");
      await expect(submit).toHaveText("Providing…");
      await expect(submit).toBeDisabled();
      await expect(page.locator("[data-question-option]").first()).toBeDisabled();
      // Another story and back: still busy, still one answer.
      await open(page, "story:full-04");
      await open(page, "story:full-06");
      await expect(submit).toBeDisabled();
      await submit.evaluate((node) => (node as HTMLElement).click());
      release();
      await expect(page.locator(".questioncard.answered, form[data-question-id]").first()).toBeVisible();
      await expect.poll(() => service.sent.length).toBe(1);
      await page.waitForTimeout(100);
      expect(service.sent).toHaveLength(1);
    });

    test("a_closed_panel_counts_its_questions_from_the_start", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-03");
      await page.locator('form[data-question-id="question:synthetic-10"] [data-question-option]').first().focus();
      const position = page.locator("[data-question-nav-position]");
      const second = await position.textContent();
      await press(page, "#close");
      await page.clock.runFor(100);
      await expect(page.locator("#questionnavstatus")).toHaveText("");
      await open(page, "story:full-03");
      await expect(position).not.toHaveText(second!);
    });

    test("a_refused_answer_keeps_the_choice_and_says_why", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-06");
      service.refuse = "Someone answered first";
      await press(page, "[data-question-option]");
      await press(page, "[data-question-submit]");
      await expect(page.locator("[data-question-queue-status]")).toHaveText("Someone answered first");
      await expect(page.locator("[data-question-submit]")).toBeEnabled();
      await expect(page.locator("[data-question-option]").first()).toBeChecked();
    });

    test("a_draft_answer_survives_other_stories_updates_and_a_reload", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-03");
      const form = page.locator('form[data-question-id="question:synthetic-10"]');
      await form.locator("[data-question-option][value=wash]").evaluate((node) => (node as HTMLElement).click());
      await form.locator("[data-question-feedback]").evaluate((node) => (node as HTMLElement).click());
      const comment = form.locator("[data-question-comment]");
      await comment.fill("Because & why");
      await expect(comment).toBeFocused();
      await open(page, "story:full-09");
      await open(page, "story:full-03");
      await page.evaluate(() => refreshDossier());
      await expect(form.locator("[data-question-option][value=wash]")).toBeChecked();
      await expect(comment).toHaveValue("Because & why");
      await expect(comment).toBeVisible();
      await reload(page);
      await open(page, "story:full-03");
      await expect(form.locator("[data-question-option][value=wash]")).toBeChecked();
      await expect(comment).toHaveValue("Because & why");
    });

    test("own_words_open_the_editor_and_come_back", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-06");
      await press(page, "[data-question-custom]");
      const editor = page.locator(".questioneditor");
      await expect(editor).toBeVisible();
      await page.locator(".questioneditor [data-markdown-mode]").evaluate((node) => (node as HTMLElement).click()).catch(() => {});
      await page.evaluate(() => {
        const text = document.querySelector<HTMLTextAreaElement>("#question-editor-text")!;
        text.value = "Use *pencil*";
        text.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await expect(page.locator("[data-editor-count]")).toHaveText("12/2000");
      await press(page, "[data-editor-back]");
      await expect(editor).toHaveCount(0);
      await expect(page.locator("[data-question-text]")).toHaveValue("Use *pencil*");
      await expect(page.locator("[data-question-submit]")).toBeEnabled();
    });

    test("an_answer_is_corrected_with_the_shown_revision", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-04");
      const details = page.locator('[data-revise-question="question:synthetic-20"]');
      await details.evaluate((node) => { (node as HTMLDetailsElement).open = true; });
      await details.locator("input[value=ink]").evaluate((node) => (node as HTMLElement).click());
      await page.evaluate(() => refreshDossier());
      await expect(details).toHaveAttribute("open", "");
      await expect(details.locator("input[value=ink]")).toBeChecked();
      await details.locator("[data-revise-submit]").evaluate((node) => (node as HTMLElement).click());
      await expect(panel(page).locator(".questioncard.answered").filter({ hasText: "Which paper?" })).toContainText("accepted option · Ink <first>");
      expect(service.sent[0]).toMatchObject({ path: "/api/questions/question:synthetic-20/revise", token: "token-1",
        body: { expectedRevision: 7, supersedes: 4, answer: { kind: "option", optionId: "ink", comment: "Not <sure>", optionComments: { ink: "Too quick" } } } });
    });

    test("questions_are_stepped_through_from_the_header", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-00");
      const position = page.locator("[data-question-nav-position]");
      await expect(position).toHaveText("1 of 6");
      await expect(page.locator("[data-question-nav-previous]")).toBeDisabled();
      const next = page.locator("[data-question-nav-next]");
      await next.focus();
      await next.press("ArrowRight");
      await expect(position).toHaveText("2 of 6");
      await expect(next).toBeFocused();
      await next.press("ArrowRight");
      await expect(position).toHaveText("3 of 6");
      await expect(page.locator("#dossieridentity h2")).toContainText("Full story 03");
      await page.locator('form[data-question-id="question:synthetic-01"] [data-question-option]').focus();
      await expect(position).toHaveText("2 of 6");
      await page.clock.runFor(100);
      await expect(page.locator("#questionnavstatus")).toHaveText("Owner question 2 of 6");
    });

    test("a_background_update_keeps_the_place_in_the_panel", async ({ page }) => {
      await openPanelPage(page, path);
      await page.setViewportSize({ width: 1200, height: 520 });
      await open(page, "story:full-03");
      const body = page.locator("#dbody");
      // In one step: what the panel still loads may move the place between two steps.
      expect(await body.evaluate((node) => {
        node.scrollTop = 300;
        refreshDossier();
        return node.scrollTop;
      })).toBe(300);
      await open(page, "story:full-04");
      expect(await body.evaluate((node) => node.scrollTop)).toBe(0);
    });

    test("planning_is_changed_weighed_and_needs_a_reason", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-04");
      const on = (plan: string) => expect(page.locator(`[data-plan="${plan}"]`));
      await press(page, '[data-plan="promote"]');
      await on("promote").toHaveClass("on");
      await press(page, '[data-plan="defer"]');
      await on("promote").not.toHaveClass("on");
      await on("defer").toHaveText("release from backlog");
      await press(page, '[data-plan="first"]');
      await on("first").toHaveClass("on");
      await page.locator("#planreason").fill("It is <first>");
      await press(page, '[data-plan="analyze"]');
      await expect(page.locator(".plancard .planresult")).toContainText("warning: Tight <fit>");
      await expect(page.locator("#planreason")).toHaveValue("It is <first>");
      expect(service.sent.at(-1)).toMatchObject({ path: "/api/plan/analyze", token: "token-1",
        body: { state: { promote: ["story:full-01", "story:full-04"], defer: [], order: ["story:full-04", "story:full-01"] } } });
      await page.locator("#planreason").fill("  ");
      const sent = service.sent.length;
      await press(page, '[data-plan="apply"]');
      await expect(page.locator("#planreason")).toBeFocused();
      expect(service.sent).toHaveLength(sent);
    });

    test("sections_open_and_the_whole_story_is_loaded_once_asked", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-01");
      const done = page.locator('[data-story-accordion="definition-of-done"]');
      await done.evaluate((node) => (node as HTMLElement).click());
      await expect(done).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator('[data-story-accordion-panel="definition-of-done"]')).toBeVisible();
      await expect(page.locator(".storyfull")).toHaveCount(0);
      await press(page, '[data-story-accordion="full-story"]');
      await expect(page.locator(".storyfull")).toContainText("All of it.");
      await press(page, '[data-story-accordion="acceptance"]');
      await expect(page.locator('[data-story-accordion-panel="acceptance"]')).toBeHidden();
    });

    test("links_in_the_panel_go_where_they_say", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-03");
      await press(page, "#deps button");
      await expect(page.locator("#dossieridentity h2")).toContainText("Full story 02");
      if (path.startsWith("/legacy/")) {
        await press(page, "[data-open-item]");
        await expect(page.locator("[data-open-item]")).toHaveText("story opened");
        expect(service.sent[0].path).toBe("/api/open/story:full-02");
      } else {
        await press(page, "[data-read-item]");
        await expect(page.locator(".storyreader")).toBeVisible();
        await page.keyboard.press("Escape");
        expect(service.sent).toEqual([]);
      }
      await press(page, "[data-crumb-group]");
      await expect(page.locator(".groupstatus")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.locator("html")).not.toHaveClass(/dossier-open/);
    });

    test("a_story_is_sent_for_discussion", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-03");
      await press(page, "[data-chat-overflow]");
      await expect(page.locator("[data-chat-menu]")).toBeVisible();
      await press(page, '[data-chat-provider="claude"]');
      await expect(page.locator("[data-discussion-status]")).toHaveText("Queued first · claude");
      await expect(page.locator("[data-chat-menu]")).toBeHidden();
      expect(service.sent[0].body).toMatchObject({ expectedRevision: 3, provider: "claude", storyId: "story:full-03" });
      expect(service.sent[0].body.questions).toHaveLength(2);
      service.refuse = "Queue is full";
      await press(page, "[data-chat-primary]");
      await expect(page.locator("[data-discussion-status]")).toHaveText("Queue is full");
      await expect(page.locator("[data-chat-primary]")).toBeFocused();
    });

    test("a_review_without_proof_asks_for_a_test", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-08");
      await press(page, "[data-create-test]");
      await expect(page.locator(".createtestcallout.queued")).toContainText("fingerprint 0123456789ab");
      expect(service.sent[0].body.request.kind).toBe("test-design");
      expect(service.sent[0].body.request.prompt).toContain("story:full-08");
    });

    test("planning_an_area_keeps_a_draft_the_server_refused", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await page.evaluate(() => openPlanningArea("paint"));
      await press(page, '[data-area-view="chat"]');
      await expect(page.locator(".areastatus")).toHaveText("1 question saved · awaiting desktop response");
      service.refuse = "Disk full";
      await page.locator("#areaquestion").fill("How <wet>?");
      await press(page, ".areachat button[type=submit]");
      await expect(page.locator(".areastatus")).toHaveText("Disk full · Your draft is retained.");
      const asked = page.waitForResponse((response) => response.url().endsWith("/api/area-chat/paint") && response.request().method() === "GET");
      await page.clock.runFor(5_100);
      await asked;
      await page.waitForTimeout(100);
      await expect(page.locator(".areastatus")).toHaveText("Disk full · Your draft is retained.");
      await open(page, "story:full-04");
      await page.evaluate(() => openPlanningArea("paint"));
      await expect(page.locator("#areaquestion")).toHaveValue("How <wet>?");
    });

    test("a_late_reply_leaves_the_panel_the_reader_moved_to", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await page.evaluate(() => openPlanningArea("paint"));
      await press(page, '[data-area-view="chat"]');
      let release = () => {};
      service.hold = new Promise((done) => { release = done; });
      service.refuse = "Disk full";
      await page.locator("#areaquestion").fill("How <wet>?");
      await press(page, ".areachat button[type=submit]");
      await expect(page.locator(".areastatus")).toHaveText("Saving…");
      await open(page, "story:full-04");
      const reply = page.waitForResponse((response) => response.request().method() === "POST");
      release();
      await reply;
      await page.waitForTimeout(100);
      await expect(page.locator("#dossieridentity h2")).toContainText("Full story 04");
      await expect(page.locator(".areachat")).toHaveCount(0);
    });

    test("a_comment_stays_open_while_it_is_emptied_and_closes_when_asked", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-03");
      const form = page.locator('form[data-question-id="question:synthetic-10"]');
      const comment = form.locator("[data-question-comment]"), button = form.locator("[data-question-feedback]");
      const click = () => button.evaluate((node) => (node as HTMLElement).click());
      await click();
      await expect(comment).toBeFocused();
      await comment.fill("Hm");
      await expect(button).toHaveClass(/has-comment/);
      await open(page, "story:full-04");
      await open(page, "story:full-03");
      await comment.fill("");
      await expect(comment).toBeVisible();
      await comment.fill("Hm again");
      await click();
      await expect(comment).toBeHidden();
      await expect(button).toHaveAttribute("aria-expanded", "false");
    });

    test("the_story_explorer_returns_to_the_row_it_left", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-03");
      const row = page.locator(".path-body [data-target]").first();
      const target = await row.getAttribute("data-target");
      await row.evaluate((node) => (node as HTMLElement).click());
      await expect(page.locator("[data-back]")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator(`.path-body [data-target="${target}"]`).first()).toBeFocused();
      await expect(page.locator("html")).toHaveClass(/dossier-open/);
      await press(page, ".path-body [data-display]");
      await expect(page.locator('[data-insight][aria-pressed="true"]')).toBeFocused();
    });

    test("a_story_that_did_not_load_can_be_asked_for_again", async ({ page }) => {
      const service = await openPanelPage(page, path);
      service.missing.add("/api/story/story:full-01/body");
      await open(page, "story:full-01");
      const button = page.locator('[data-story-accordion="full-story"]');
      const click = () => button.evaluate((node) => (node as HTMLElement).click());
      await click();
      await expect(page.locator("[data-story-body]")).toHaveText("Could not load the story body.");
      service.missing.clear();
      await click();
      await click();
      await expect(page.locator(".storyfull")).toContainText("All of it.");
    });

    test("a_correction_names_the_answer_on_screen", async ({ page }) => {
      const service = await openPanelPage(page, path);
      await open(page, "story:full-04");
      // Another window corrected the same answer; this panel has not shown that yet.
      service.decisions = await page.evaluate(() => {
        const shown = (DATA as unknown as { decisions: any[] }).decisions.find((entry) => entry.id === "question:synthetic-20");
        return [{ ...shown, question: shown, revision: 6, supersedes: 4, optionId: "ink" }];
      });
      await press(page, "[data-chat-primary]");
      await expect(page.locator("[data-discussion-status]")).toContainText("Queued first");
      const details = page.locator('[data-revise-question="question:synthetic-20"]');
      await details.locator("input[value=ink]").evaluate((node) => (node as HTMLElement).click());
      await details.locator("[data-revise-submit]").evaluate((node) => (node as HTMLElement).click());
      await expect.poll(() => service.sent.length).toBe(2);
      expect(service.sent[1].body.supersedes).toBe(4);
      await page.unrouteAll({ behavior: "wait" });  // the stand-in service is still answering
    });

    test("own_words_in_the_panel_are_shown_whole", async ({ page }) => {
      await openPanelPage(page, path);
      await open(page, "story:full-06");
      const text = page.locator("[data-question-text]");
      await press(page, "[data-question-custom]");
      await press(page, "[data-editor-back]");
      await text.evaluate((node, words) => {
        (node as HTMLTextAreaElement).focus();
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(node, words);
        node.dispatchEvent(new Event("input", { bubbles: true }));
      }, "One line\n".repeat(20));
      expect(await text.evaluate((node) => node.clientHeight >= node.scrollHeight - 2)).toBe(true);
    });
  });
}
