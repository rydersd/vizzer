import { expect, test, type Page } from "@playwright/test";
import { click, openReader, openStory, select, STORIES } from "./map-reader-helpers";
import type { StoryChange } from "../src/views/constellation/story-changes";

declare const DATA: { nodes: { id: string }[] };
declare function openNode(index: number): void;
const storyId = "story:full-03", path = "/map-panel.html";
const reader = (page: Page) => page.locator(".storyreader");
const discussion = (page: Page) => page.getByRole("complementary", { name: "Discussion" });
const field = (page: Page) => page.getByRole("textbox", { name: "Your message" });
const discuss = async (page: Page) => {
  await click(page, "[data-story-discuss]");
  await expect(discussion(page)).toBeVisible();
  await expect(field(page)).toBeVisible();
};
const send = async (page: Page, text = "Clarify this story") => {
  await field(page).fill(text);
  await discussion(page).getByRole("button", { name: "Send", exact: true }).click();
};
const proposed: StoryChange[] = [
  { id: "c1", old: "The line is drawn.", new: "The line is painted.", why: "More precise.", state: "ok" },
  { id: "c2", old: "The line is kept.", new: "The line is saved.", why: "Clarify persistence.", state: "ok" },
];
interface Message {
  id: string; author: "owner" | "claude" | "codex"; text: string; quote: string | null; project: boolean;
  createdAt: string; startedAt: string; finishedAt: string | null; state: string; error: string | null;
  changes: StoryChange[]; replyTo: string | null; elapsed?: number; droppedChanges?: number;
}
function message(id: string, text: string, extra: Partial<Message> = {}): Message {
  const now = new Date().toISOString();
  return { id, author: "owner", text, quote: null, project: false, createdAt: now, startedAt: now, finishedAt: null,
    state: "running", error: null, changes: [], replyTo: null, elapsed: 0, ...extra };
}
async function fixture(page: Page, realTime = true) {
  const stories = await openStory(page, path, storyId, realTime);
  const sent: { action: string; body: any }[] = [];
  const state = { agent: "claude" as "claude" | "codex", messages: [] as Message[], today: 0, refuse: "", disabled: false, gets: 0, failGets: false, loseSendResponse: false, sendGate: null as Promise<void> | null };
  let nextAnswer = 1;
  const agents = [{ id: "claude", label: "Claude", model: "sonnet", available: true, project: true },
    { id: "codex", label: "Codex", model: "gpt", available: true, project: false }];
  const payload = () => ({ storyId, ...state, agents, running: state.messages.some(row => row.state === "running"), csrfToken: "chat-token" });
  const finish = (changes: StoryChange[] = proposed, text = "**Here are two changes.** <script>bad()</script>") => {
    const last = state.messages.at(-1)!;
    last.state = "done"; last.finishedAt = new Date().toISOString();
    state.messages.push(message(`answer-${nextAnswer++}`, text, { author: state.agent, state: "done", replyTo: last.id, changes }));
  };
  const fail = (reason: string, status = "failed") => { const last = state.messages.at(-1)!; last.state = status; last.error = reason; };
  await page.route("**/api/story-chat/**", async route => {
    const request = route.request();
    if (request.method() === "GET") {
      state.gets++;
      if (state.failGets) return route.abort("failed");
      return state.disabled ? route.fulfill({ status: 404, json: { error: "story chat disabled" } }) : route.fulfill({ json: payload() });
    }
    const action = new URL(request.url()).pathname.split("/").at(-1)!, body = request.postDataJSON();
    sent.push({ action, body });
    expect(request.headers()["x-vizzer-csrf"]).toBe("chat-token");
    if (state.refuse) return route.fulfill({ status: 409, json: { error: state.refuse } });
    if (action === "agent") { state.agent = body.agent; return route.fulfill({ json: { agent: state.agent, agents, today: state.today, csrfToken: "chat-token" } }); }
    if (action === "send") {
      if (state.sendGate) await state.sendGate;
      if (!state.messages.some(row => row.id === body.messageId)) {
        state.agent = body.agent; state.today++;
        state.messages.push(message(body.messageId, body.text, { quote: body.quote, project: body.project }));
      }
      if (state.loseSendResponse) return route.abort("failed");
    }
    if (action === "retry") {
      const previous = state.messages.find(row => row.id === body.messageId)!;
      state.messages = [...state.messages.filter(row => row !== previous), { ...previous, state: "running", error: null, elapsed: 0 }]; state.today++;
    }
    if (action === "stop") { await new Promise(resolve => setTimeout(resolve, 150)); if (state.messages.some(row => row.state === "running")) fail("The answer was stopped by you.", "stopped"); }
    if (action === "delete") state.messages = [];
    try {
      await route.fulfill({ status: action === "send" || action === "retry" ? 202 : 200, json: payload() });
    } catch (failure) {
      // Reload can close the caller of a deliberately delayed Send.
      if (action !== "send" || !state.sendGate) throw failure;
    }
  });
  return { stories, sent, state, agents, finish, fail };
}
async function wide(page: Page) { await reader(page).getByRole("button", { name: "Widen", exact: true }).click(); }
async function reopen(page: Page) {
  await page.evaluate(id => openNode(DATA.nodes.findIndex(node => node.id === id)), storyId);
  await openReader(page);
}

test.use({ viewport: { width: 1320, height: 720 }, actionTimeout: 4000 });

test("discuss_opens_beside_the_story_and_goes_back", async ({ page }) => {
  const { sent } = await fixture(page);
  await openReader(page);
  await expect(reader(page).locator("[data-story-discuss]")).toBeVisible();
  await select(page, "drawn");
  await reader(page).locator(".storyselectionactions").getByRole("button", { name: "Discuss" }).click();
  await expect(discussion(page)).toBeVisible();
  await expect(discussion(page).locator("blockquote")).toHaveText("drawn");
  await expect(reader(page).locator(".storyreaderbody")).toBeHidden();
  await expect(reader(page).getByRole("button", { name: "Back to story" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reader(page).locator(".storyreaderbody")).toBeVisible();
  await expect(reader(page).locator("[data-story-discuss]")).toBeFocused();
  await wide(page); await discuss(page);
  expect((await discussion(page).boundingBox())!.x).toBeGreaterThan((await reader(page).locator(".storyreaderbody").boundingBox())!.x);
  await reader(page).getByRole("button", { name: "Comments", exact: true }).click();
  await expect(reader(page).locator(".storycomments")).toBeVisible();
  expect(sent).toEqual([]);
});

test("a_proposed_change_is_marked_and_accepted_into_the_draft", async ({ page }) => {
  const fake = await fixture(page);
  await openReader(page); await wide(page); await discuss(page); await send(page);
  await expect.poll(() => fake.sent.length).toBe(1);
  fake.finish();
  await expect(reader(page).locator(".storyfull del").first()).toHaveText("drawn");
  await expect(reader(page).locator(".storyfull ins").first()).toHaveText("painted");
  await expect(discussion(page).locator("strong")).toHaveText("Here are two changes.");
  await expect(discussion(page).locator("script")).toHaveCount(0);
  await expect(reader(page).locator("mark.storycommentmark")).toHaveCount(1);
  await discussion(page).getByRole("button", { name: "Show change c1 in story" }).click();
  await discussion(page).getByRole("button", { name: "Accept", exact: true }).first().click();
  await expect(reader(page)).toContainText("1 change accepted, not saved yet");
  await expect(reader(page).locator(".storyfull")).toContainText("The line is painted.");
  expect(fake.stories.files[storyId]).toBe(STORIES[storyId]);
  await page.reload(); await reopen(page); await discuss(page);
  await expect(reader(page)).toContainText("1 change accepted, not saved yet");
  await expect(discussion(page).getByText("Accepted", { exact: true })).toHaveCount(1);
  await reader(page).locator("[data-story-reader-edit]").click();
  await expect(page.locator("#story-editor-text")).toHaveValue(STORIES[storyId].replace("drawn", "painted"));
});

test("declined_changes_leave_no_trace", async ({ page }) => {
  const fake = await fixture(page);
  await openReader(page); await wide(page); await discuss(page); await send(page);
  await expect.poll(() => fake.sent.length).toBe(1); fake.finish();
  await expect(discussion(page).getByRole("button", { name: "Decline" })).toHaveCount(2);
  await discussion(page).getByRole("button", { name: "Decline" }).first().click();
  await discussion(page).getByRole("button", { name: "Decline" }).click();
  await expect(reader(page).locator(".storyfull ins,.storyfull del")).toHaveCount(0);
  expect(fake.stories.files[storyId]).toBe(STORIES[storyId]);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("vizzer-story-draft:") && !key.endsWith(":changes") && !key.endsWith(":discussion")))).toEqual([]);
  await page.reload(); await reopen(page); await discuss(page);
  await expect(discussion(page).getByRole("button", { name: "Accept", exact: true })).toHaveCount(0);
  await expect(discussion(page).getByText("Declined", { exact: true })).toHaveCount(2);
});

test("stop_ends_the_answer_and_the_page_stays_quick", async ({ page }) => {
  const fake = await fixture(page);
  const long = STORIES[storyId] + "\n## Long story\n\n" +
    "A paragraph of original story words about the plan, the details, and the consequences.\n\n".repeat(1400);
  fake.stories.files[storyId] = long;
  expect(long.length).toBeGreaterThan(115000);
  expect(long.length).toBeLessThan(130000);
  await openReader(page); await wide(page); await discuss(page); await send(page);
  await expect.poll(() => fake.sent.length).toBe(1);
  await expect(discussion(page)).toContainText(/Claude is writing, \d+ s/);
  await field(page).focus();
  await page.evaluate(() => {
    (window as any).chatKeyTiming = new Promise<number>(resolve => {
      document.addEventListener("keydown", () => {
        const start = performance.now();
        requestAnimationFrame(() => resolve(performance.now() - start));
      }, { once: true, capture: true });
    });
  });
  await page.keyboard.press("x");
  expect(await page.evaluate(() => (window as any).chatKeyTiming)).toBeLessThan(60);
  await expect(field(page)).toHaveValue("x");
  const switchTiming = await reader(page).getByRole("button", { name: "Comments", exact: true }).evaluate(async node => {
    const start = performance.now(); (node as HTMLButtonElement).click();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (node.getAttribute("aria-pressed") !== "true") throw new Error("Comments did not acknowledge the press");
    return performance.now() - start;
  });
  expect(switchTiming).toBeLessThan(60);
  await expect(reader(page).locator(".storycomments")).toBeVisible();
  await discuss(page);
  await expect(field(page)).toHaveValue("x");
  const elapsed = await discussion(page).getByRole("button", { name: "Stop" }).evaluate(async node => {
    const start = performance.now(); (node as HTMLButtonElement).click();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    if (!document.querySelector(".storychatrunning")?.textContent?.includes("Stopping")) throw new Error("Stop did not acknowledge the press");
    return performance.now() - start;
  });
  expect(elapsed).toBeLessThan(60);
  await expect(discussion(page)).toContainText("The answer was stopped by you.");
  await expect(discussion(page)).toContainText("Clarify this story");
  await expect(discussion(page).getByRole("button", { name: "Send again" })).toBeVisible();
  expect(fake.sent.map(row => row.action)).toEqual(["send", "stop"]);
});

test("opening_a_story_sends_nothing", async ({ page }) => {
  const fake = await fixture(page, false);
  const posts: string[] = [];
  page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/story-chat/")) posts.push(request.url()); });
  await openReader(page); await expect(reader(page).locator("[data-story-discuss]")).toBeVisible();
  await discuss(page); const idleGets = fake.state.gets; await page.clock.runFor(3000);
  expect(fake.state.gets).toBe(idleGets);
  expect(posts).toEqual([]);
  await page.reload(); await page.clock.runFor(50); await reopen(page); await discuss(page);
  await page.clock.runFor(3000);
  expect(posts).toEqual([]); expect(fake.sent).toEqual([]);
  fake.state.disabled = true; const before = fake.state.gets; await page.reload(); await page.clock.runFor(50); await reopen(page);
  await expect.poll(() => fake.state.gets).toBeGreaterThan(before);
  await expect(reader(page).locator("[data-story-discuss]")).toHaveCount(0);
});

test("the_project_switch_goes_off_after_each_message", async ({ page }) => {
  const fake = await fixture(page);
  await openReader(page); await discuss(page);
  const project = discussion(page).getByRole("switch", { name: "Look into the project" });
  await expect(project).not.toBeChecked(); await project.check(); await send(page);
  await expect(project).not.toBeChecked(); await expect.poll(() => fake.sent.length).toBe(1);
  expect(fake.sent[0].body.project).toBe(true); fake.finish([]);
  await expect(discussion(page).getByRole("combobox", { name: "Who answers" })).toBeEnabled();
  await expect(discussion(page)).toContainText("1 message sent today on this computer.");
  await discussion(page).getByRole("combobox", { name: "Who answers" }).selectOption("codex");
  await expect(project).toBeDisabled(); await expect(discussion(page)).toContainText("Only Claude can look into the project.");
  await send(page, "Second question"); await expect.poll(() => fake.sent.length).toBe(3);
  expect(fake.sent[2].body.project).toBe(false);
});

test("another_tabs_answer_appears_on_focus_and_reload", async ({ page }) => {
  const fake = await fixture(page);
  await openReader(page); await discuss(page);
  await field(page).fill("Unsent words");
  fake.state.messages.push(message("another-tab", "Asked elsewhere")); fake.finish([], "Answered elsewhere");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(discussion(page)).toContainText("Answered elsewhere");
  await page.reload(); await reopen(page); await discuss(page);
  await expect(field(page)).toHaveValue("Unsent words");
  await expect(discussion(page)).toContainText("Answered elsewhere");
  expect(fake.sent).toEqual([]);
  fake.agents[1].available = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(discussion(page).getByRole("option", { name: /Codex.*not installed/ })).toBeDisabled();
  const menu = discussion(page).getByRole("button", { name: "Conversation menu" });
  await menu.click(); await discussion(page).getByRole("button", { name: "Delete conversation" }).click();
  await discussion(page).getByRole("button", { name: "Keep", exact: true }).click();
  expect(fake.sent).toEqual([]);
  await menu.click(); await discussion(page).getByRole("button", { name: "Delete conversation" }).click();
  await discussion(page).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(discussion(page)).toContainText("No messages yet.");
  await expect.poll(() => fake.sent.map(row => row.action)).toEqual(["delete"]);
});

test("discussion_switches_between_widened_and_narrow", async ({ page }) => {
  await fixture(page); await openReader(page); await wide(page); await discuss(page);
  await field(page).fill("Words kept across widths");
  await page.setViewportSize({ width: 899, height: 700 });
  await expect(reader(page).locator(".storyreaderbody")).toBeHidden();
  await expect(reader(page).getByRole("button", { name: "Back to story" })).toBeVisible();
  await page.setViewportSize({ width: 1320, height: 720 });
  await expect(reader(page).locator(".storyreaderbody")).toBeVisible();
  await reader(page).getByRole("button", { name: "Narrow", exact: true }).click();
  await expect(reader(page).locator(".storyreaderbody")).toBeHidden();
  await expect(field(page)).toHaveValue("Words kept across widths");
  await reader(page).getByRole("button", { name: "Back to story" }).click();
  await expect(reader(page).locator(".storyreaderbody")).toBeVisible();
});

test("a_failed_answer_can_be_sent_again_and_a_refused_send_restores_the_field", async ({ page }) => {
  const fake = await fixture(page); await openReader(page); await discuss(page);
  fake.state.refuse = "Three answers are being written on this computer.";
  await send(page, "Keep my question");
  await expect(field(page)).toHaveValue("Keep my question");
  await expect(discussion(page).getByRole("alert")).toContainText(fake.state.refuse);
  fake.state.refuse = ""; await send(page, "Keep my question"); await expect.poll(() => fake.sent.length).toBe(2);
  fake.fail("The answer took longer than five minutes.");
  await expect(discussion(page)).toContainText("The answer took longer than five minutes.");
  await discussion(page).getByRole("button", { name: "Send again" }).click();
  await expect.poll(() => fake.sent.length).toBe(3);
  expect(fake.sent[2]).toMatchObject({ action: "retry", body: { messageId: fake.sent[1].body.messageId, storyText: STORIES[storyId] } });
  fake.finish([]); await expect(discussion(page)).toContainText("Here are two changes.");
});

test("accepted_changes_share_the_editor_draft_and_conflict_protection", async ({ page }) => {
  const fake = await fixture(page);
  const original = "# Third\n\nThe line is drawn. The line is kept.\n\n## Why\n\nExtra words.\n";
  fake.stories.files[storyId] = original;
  await openReader(page); await wide(page);
  await click(page, "[data-story-reader-edit]"); await expect(page.locator(".markdownmode button")).toBeEnabled();
  const source = page.locator("#story-editor-text");
  if (await source.isHidden()) await click(page, ".markdownmode button");
  const draft = original.replace("drawn", "sketched");
  await source.fill(draft);
  await click(page, ".markdownmode button");
  const formatted = page.locator(".ProseMirror");
  await expect(formatted).toBeVisible();
  await discuss(page); await send(page);
  await expect.poll(() => fake.sent.length).toBe(1); expect(fake.sent[0].body.storyText).toBe(draft);
  fake.finish(); await expect(discussion(page)).toContainText("No longer fits");
  await formatted.locator("p").last().evaluate(node => {
    (node.closest(".ProseMirror") as HTMLElement).focus();
    const range = document.createRange(); range.selectNodeContents(node); range.collapse(false);
    window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
  });
  await page.keyboard.insertText(" Last key.");
  await discussion(page).getByRole("button", { name: "Accept all" }).evaluate(node => (node as HTMLElement).click());
  await expect(discussion(page)).toContainText("1 change accepted, 1 skipped.");
  const accepted = draft.replace("kept", "saved").replace("Extra words.", "Extra words. Last key.");
  await expect(source).toHaveValue(accepted);
  await expect(formatted).toBeFocused();
  expect(await page.evaluate(() => window.getSelection()?.anchorNode?.textContent)).toContain("Extra words. Last key.");
  fake.stories.edits.sourceHash = "hash-2"; fake.stories.refuse = "The story changed meanwhile.";
  await click(page, "[data-edit-save]"); await expect(page.locator("[data-edit-status]")).toContainText(fake.stories.refuse);
  expect(fake.stories.sent.at(-1)?.body.expectedSourceHash).toBe("hash-1");
  expect(fake.stories.files[storyId]).toBe(original);
  await expect(source).toHaveValue(accepted);
  await click(page, "[data-edit-back]");
  await expect(reader(page)).toContainText("1 change accepted, not saved yet");
  await reader(page).locator(".storyreadernotice").getByRole("button", { name: "Save", exact: true }).click();
  await expect(reader(page)).toContainText(fake.stories.refuse);
  expect(fake.stories.sent.at(-1)?.body.expectedSourceHash).toBe("hash-1");
  expect(fake.stories.files[storyId]).toBe(original);
  await reader(page).locator(".storyreadernotice").getByRole("button", { name: "Discard" }).click();
  await expect(reader(page)).not.toContainText("not saved yet");
  await reader(page).getByRole("button", { name: "Comments", exact: true }).click();
  await expect(reader(page).locator(".storyfull")).toContainText("The line is drawn.");
});

test("a_long_answer_opens_at_its_first_line", async ({ page }) => {
  const { finish } = await fixture(page);
  await openReader(page); await discuss(page); await send(page);
  finish([], Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}.`).join("\n\n"));
  const answer = discussion(page).locator(".storychatmessage").last();
  await expect(answer).toContainText("Paragraph 60.");
  const list = (await discussion(page).locator(".storychatmessages").boundingBox())!;
  expect(Math.abs((await answer.boundingBox())!.y - list.y)).toBeLessThan(4);
});

test("discard_and_undo_reopen_accepted_changes_but_save_remembers_them", async ({ page }) => {
  const fake = await fixture(page);
  await openReader(page); await wide(page); await discuss(page); await send(page);
  await expect.poll(() => fake.sent.length).toBe(1); fake.finish();
  const first = discussion(page).locator(".storychatcard").first();
  const second = discussion(page).locator(".storychatcard").nth(1);
  await second.getByRole("button", { name: "Decline" }).click();
  await first.getByRole("button", { name: "Accept" }).click();
  await expect(first.getByText("Accepted", { exact: true })).toBeVisible();
  await reader(page).locator(".storyreadernotice").getByRole("button", { name: "Discard" }).click();
  await expect(first.getByRole("button", { name: "Accept" })).toBeEnabled();
  await expect(second.getByText("Declined", { exact: true })).toBeVisible();
  await click(page, "[data-story-reader-edit]");
  await expect(page.locator(".markdownmode button")).toBeEnabled();
  const source = page.locator("#story-editor-text");
  if (await source.isHidden()) await click(page, ".markdownmode button");
  await first.getByRole("button", { name: "Accept" }).click();
  await expect(source).toHaveValue(STORIES[storyId].replace("drawn", "painted"));
  await page.keyboard.press("ControlOrMeta+z");
  await expect(source).toHaveValue(STORIES[storyId]);
  await expect(first.getByRole("button", { name: "Accept" })).toBeEnabled();
  await first.getByRole("button", { name: "Accept" }).click();
  await click(page, "[data-edit-save]");
  await expect(reader(page)).toContainText("Saved to");
  await expect(first.getByText("Accepted", { exact: true })).toBeVisible();
  await page.reload(); await reopen(page); await discuss(page);
  await expect(first.getByText("Accepted", { exact: true })).toBeVisible();
  await expect(second.getByText("Declined", { exact: true })).toBeVisible();
});

test("reload_checks_a_pending_send_until_the_server_records_its_id", async ({ page }) => {
  const fake = await fixture(page);
  let release!: () => void;
  fake.state.sendGate = new Promise<void>(resolve => { release = resolve; });
  await openReader(page); await discuss(page); await send(page, "Still in flight");
  await expect.poll(() => fake.sent.length).toBe(1);
  const id = fake.sent[0].body.messageId;
  await page.reload(); await reopen(page); await discuss(page);
  await expect(discussion(page)).toContainText("Checking whether the message arrived…");
  await expect(field(page)).toHaveValue("");
  // Exhaust the checks while the original request is still in flight.
  await expect(field(page)).toHaveValue("Still in flight", { timeout: 15000 });
  // The server may record the request even though its original connection closed.
  fake.state.messages.push(message(id, "Still in flight"));
  release();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(discussion(page).locator(".storychatplain")).toHaveText("Still in flight");
  await expect(field(page)).toHaveValue("");
  await expect(discussion(page).getByRole("button", { name: "Stop" })).toBeEnabled();
  expect(fake.sent.map(row => row.action)).toEqual(["send"]);
});

test("a_lost_send_response_is_reconciled_and_an_unconfirmed_repeat_reuses_its_id", async ({ page }) => {
  const fake = await fixture(page);
  await openReader(page); await discuss(page);
  fake.state.loseSendResponse = true; fake.state.failGets = true;
  await send(page, "Arrived despite the lost response");
  await expect(discussion(page)).toContainText("Checking whether the message arrived…");
  await expect(field(page)).toHaveValue("");
  // A later check finds the original ID and exposes the running answer.
  fake.state.failGets = false;
  await expect(discussion(page).getByRole("button", { name: "Stop" })).toBeEnabled();
  await expect(discussion(page)).not.toContainText("Checking whether");
  await expect(field(page)).toHaveValue("");
  await discussion(page).getByRole("button", { name: "Stop" }).click();
  await expect(discussion(page)).toContainText("The answer was stopped by you.");
  fake.state.failGets = true;
  await send(page, "Keep this until confirmed");
  await expect(discussion(page)).toContainText("Checking whether the message arrived…");
  await expect(field(page)).toHaveValue("Keep this until confirmed", { timeout: 15000 });
  const first = fake.sent.at(-1)!.body.messageId;
  fake.state.loseSendResponse = false; fake.state.failGets = false;
  await discussion(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => fake.sent.filter(row => row.action === "send" && row.body.messageId === first).length).toBe(2);
  await expect(discussion(page).getByRole("button", { name: "Stop" })).toBeEnabled();
  expect(fake.sent.filter(row => row.action === "send" && row.body.messageId === first)).toHaveLength(2);
  expect(fake.state.messages.filter(row => row.id === first)).toHaveLength(1);
  await expect(field(page)).toHaveValue("");
});

test("stop_reaches_the_server_before_a_delayed_send_and_stops_it_again_if_needed", async ({ page }) => {
  const fake = await fixture(page);
  let release!: () => void;
  fake.state.sendGate = new Promise<void>(resolve => { release = resolve; });
  await openReader(page); await discuss(page); await send(page);
  await expect.poll(() => fake.sent.length).toBe(1);
  await discussion(page).getByRole("button", { name: "Stop" }).click();
  await expect.poll(() => fake.sent.map(row => row.action)).toEqual(["send", "stop"]);
  await expect(discussion(page)).toContainText("Checking whether the message arrived…");
  release();
  await expect(discussion(page)).toContainText("The answer was stopped by you.");
  expect(fake.sent.map(row => row.action)).toEqual(["send", "stop", "stop"]);
});

test("discussion_keeps_the_answer_scroll_place_when_moved_or_hidden", async ({ page }) => {
  const { finish, sent } = await fixture(page);
  await openReader(page); await discuss(page); await send(page);
  await expect.poll(() => sent.length).toBe(1);
  finish([], Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}. More words here.`).join("\n\n"));
  const answer = discussion(page).locator(".storychatmessage").last();
  const list = discussion(page).locator(".storychatmessages");
  await expect(answer).toContainText("Paragraph 60.");
  const offset = () => answer.evaluate(node => node.getBoundingClientRect().top - node.closest(".storychatmessages")!.getBoundingClientRect().top);
  await expect.poll(async () => Math.abs(await offset())).toBeLessThan(4);
  await wide(page);
  await expect.poll(async () => Math.abs(await offset())).toBeLessThan(4);
  await reader(page).getByRole("button", { name: "Narrow", exact: true }).click();
  await expect.poll(async () => Math.abs(await offset())).toBeLessThan(4);
  await wide(page);
  await list.evaluate(node => { node.scrollTop += 180; node.dispatchEvent(new Event("scroll")); });
  const before = await offset();
  expect(before).toBeLessThan(-100);
  await reader(page).getByRole("button", { name: "Comments", exact: true }).click();
  await discuss(page);
  await expect.poll(async () => Math.abs(await offset() - before)).toBeLessThan(4);
});

test("a_message_that_arrives_late_leaves_only_the_words_added_to_it", async ({ page }) => {
  test.setTimeout(60000);
  const fake = await fixture(page);
  await openReader(page); await discuss(page);
  fake.state.loseSendResponse = true; fake.state.failGets = true;
  await send(page, "First.");
  await expect(field(page)).toHaveValue("First.", { timeout: 15000 });
  await field(page).fill("First. More.");
  fake.state.failGets = false;
  await expect(field(page)).toHaveValue("More.", { timeout: 8000 });
  await expect(discussion(page).getByRole("button", { name: "Stop" })).toBeEnabled();
  expect(fake.sent.filter(row => row.action === "send")).toHaveLength(1);
});
