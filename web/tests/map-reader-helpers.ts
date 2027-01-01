import { expect, type Page } from "@playwright/test";
import { openDeterministicConstellation } from "./constellation-states";

declare const DATA: { root: string; nodes: { id: string }[] };
declare const RENDER_ID: string;
declare function openNode(index: number): void;

export const STORIES: Record<string, string> = {
  "story:full-03": "---\nstatus: ready\nowner: A & B\n---\n# Third <story>\n\nThe line is drawn. The line is kept.\n\n## Why\n\nSee [the next one](full-06.md) or [the web](https://example.com/a.md).\n",
  "story:full-06": "# Sixth\n\nIts own words.\n",
};
export const saved = (id: string, extra = {}) => ({ id, status: "open", quote: "The line", heading: "Third <story>", comment: "Which <one>?", ...extra });
export const click = (page: Page, selector: string) => page.locator(selector).first().evaluate((node) => (node as HTMLElement).click());

interface Sent { path: string; method: string; body: any }

export async function openStory(page: Page, path: string, story = "story:full-03", realTime = false) {
  if (realTime) {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
    await page.goto(path);
  } else await openDeterministicConstellation(page, path, "light");
  const state = { sent: [] as Sent[], refuse: "", files: { ...STORIES } as Record<string, string>, edits: { revision: 4, sourceHash: "hash-1", latest: null as object | null }, comments: [saved("c1", { occurrence: 1 }), saved("c2", { status: "answered", quote: "words that left" })] as object[] };
  await page.route("**/api/**", async (route) => {
    const request = route.request(), at = decodeURIComponent(new URL(request.url()).pathname);
    if (request.method() !== "GET") {
      const body = request.postDataJSON();
      state.sent.push({ path: at, method: request.method(), body });
      if (state.refuse) return route.fulfill({ status: 409, json: { error: state.refuse } });
      if (at === "/api/story-comments") return route.fulfill({ json: { comment: { ...body, id: `c${state.sent.length+2}`, status: "open" } } });
      if (at === "/api/story-edits") {
        state.files[body.storyId] = body.text;
        return route.fulfill({ json: { revision: 5, status: "saved", sourcePath: `docs/${body.storyId.slice(6)}.md` } });
      }
      return route.fulfill({ json: {} });
    }
    if (at.startsWith("/api/question-story/")) {
      const id = at.slice("/api/question-story/".length);
      return state.files[id] ? route.fulfill({ json: { path: `docs/${id.slice(6)}.md`, markdown: state.files[id] } })
        : route.fulfill({ status: 404, json: { error: "No <file>." } });
    }
    if (at === "/api/story-comments") return route.fulfill({ json: { comments: state.comments, csrfToken: "token-2" } });
    if (at.startsWith("/api/story-edits/")) {
      const id = at.slice("/api/story-edits/".length);
      return route.fulfill({ json: { source: state.files[id], sourcePath: `docs/${id.slice(6)}.md`, csrfToken: "token-3", ...state.edits } });
    }
    if (at === "/api/story/capability:colour/body") return route.fulfill({ contentType: "text/markdown", body: "# Colour contract\n\nIts rules.\n" });
    const renderId = await page.evaluate(() => RENDER_ID);
    if (at === "/api/questions") return route.fulfill({ json: { renderId, csrfToken: "token-1", revision: 7, questions: [], decisions: [] } });
    return route.fulfill({ status: 404, json: { error: "off" } });
  });
  await page.reload();
  if (!realTime) await page.clock.runFor(50);
  await page.waitForLoadState("networkidle");
  await page.evaluate((id) => openNode(DATA.nodes.findIndex((node) => node.id === id)), story);
  return state;
}

export async function openReader(page: Page) {
  await page.locator("[data-open-question-story]").first().focus();
  await click(page, "[data-open-question-story]");
  await expect(page.locator(".storyreaderbody h2").first()).toContainText("Third");
  await expect(page.locator(".storycommentitem")).toHaveCount(2);
}

/** Selects the nth copy of some words in the story and lets the page notice. */
export const select = (page: Page, words: string, copy = 0) => page.evaluate(([text, nth]) => {
  const body = document.querySelector(".storyreaderbody")!;
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let seen = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let at = node.textContent!.indexOf(text as string); at >= 0; at = node.textContent!.indexOf(text as string, at + 1)) {
      if (seen++ !== nth) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + (text as string).length);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      body.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      return;
    }
  }
  throw new Error(`no copy ${nth} of ${text}`);
}, [words, copy] as const);

