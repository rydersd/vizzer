import { describe, expect, it } from "vitest";
import { reviewAwaitsOwner, type ReviewEvent, type ReviewRow } from "../src/views/constellation/review-store";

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
