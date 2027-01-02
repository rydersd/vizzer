import { afterEach, describe, expect, it, vi } from "vitest";
import { loadReviewContext, refreshReviewContext, reviewAwaitsOwner, reviewState, type ReviewEvent, type ReviewRow } from "../src/views/constellation/review-store";

const event = (revision: number): ReviewEvent => ({ eventId: String(revision), revision, verdict: "pass", actor: { kind: "agent", id: "a" }, recordedAt: "", stepResults: [] });
const row = (agent?: ReviewEvent, owner?: ReviewEvent): ReviewRow => ({ id: "r", title: "R", source: { itemId: "story:a" }, runCount: 0, definitionOfDone: [], steps: [], latest: { agent, owner } });

describe("owner review waiting state", () => {
  it("requires a newer owner verdict after an agent run", () => {
    expect(reviewAwaitsOwner(row())).toBe(false);
    expect(reviewAwaitsOwner(row(undefined, event(2)))).toBe(false);
    expect(reviewAwaitsOwner(row(event(3)))).toBe(true);
    expect(reviewAwaitsOwner(row(event(3), event(2)))).toBe(true);
    expect(reviewAwaitsOwner(row(event(3), event(4)))).toBe(false);
  });
});

describe("reviews recorded elsewhere", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("reach the counter, and a silent service changes nothing", async () => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", { hidden: false });
    const seen: string[][] = [];
    window.addEventListener("vizzer-review-stories", (event) => seen.push((event as CustomEvent<string[]>).detail));
    let rows = [row()], down = false;
    const fetched = vi.fn(async () => {
      if (down) throw new Error("away");
      return { status: 200, ok: true, json: async () => ({ renderId: "now", csrfToken: "t", plans: [{ id: "p", title: "P", revision: 1, fingerprint: "f", rows }] }) };
    });
    vi.stubGlobal("fetch", fetched);
    vi.stubGlobal("DATA", { renderId: "now" });
    await refreshReviewContext();
    expect(fetched).not.toHaveBeenCalled(); // nothing was loaded, so reviews may be off here
    await loadReviewContext();
    rows = [row(event(3))];
    await refreshReviewContext();
    await refreshReviewContext();
    expect(seen).toEqual([["story:a"]]);
    down = true;
    await refreshReviewContext();
    expect(reviewState().context?.plans?.[0].rows).toHaveLength(1);
    await loadReviewContext(); // asked for, so its failure is shown
    expect(reviewState().error).not.toBe("");
    down = false;
    await refreshReviewContext(); // and a later refresh recovers
    expect(reviewState().context?.plans?.[0].rows).toHaveLength(1);
    expect(reviewState().error).toBe("");
  });
  it("never replace the reply after a submission", async () => {
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("document", { hidden: false });
    vi.stubGlobal("DATA", { renderId: "now" });
    let answer = (_: unknown) => {};
    const fetched = vi.fn(() => new Promise((resolve) => { answer = resolve; }));
    vi.stubGlobal("fetch", fetched);
    const submitted = loadReviewContext();
    await refreshReviewContext();
    expect(fetched).toHaveBeenCalledTimes(1);
    answer({ status: 200, ok: true, json: async () => ({ renderId: "now", csrfToken: "after", plans: [] }) });
    await submitted;
    expect(reviewState().context?.csrfToken).toBe("after");
  });
});
