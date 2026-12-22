/** Feedback proposals acceptance: all legacy states and served capture requests survive migration. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";

import {
  FeedbackView,
  loadFeedbackSources,
  saveFeedback,
  type FeedbackProps,
} from "../src/views/feedback/feedback";

const props: FeedbackProps = {
  watcherStatus: "Drafting agent watcher last seen 2026-12-21T12:00:00Z.",
  problem: "The feedback ledger could not be read: malformed JSON",
  untriaged: [{ id: "notes:one", captured: "2026-12-21" }],
  rulings: {
    "Awaiting ruling": [{ item: "notes:two" }],
    Parked: [{ item: "notes:three" }],
    Accepted: [{ item: "notes:four", proposal: "fp-1234abcd" }],
    Declined: [{ item: "notes:five" }],
  },
  drafts: [{
    item: "notes:two",
    fields: [
      { label: "Verdict", value: "fits" },
      { label: "Clause", value: "pillar:pen-feel" },
      { label: "Capability", value: "capability:drawing" },
      { label: "Spec check", value: "defect" },
      { label: "Reason", value: "Observed twice" },
      { label: "Summary", value: "The pen lags." },
      { label: "By", value: "watcher" },
      { label: "Drafted", value: "2026-12-21T12:00:00Z" },
    ],
  }],
  messages: {
    noManualSources: "No manual feedback source is configured.",
    unavailable: "Open this page through vizzer serve to add feedback.",
    savedPrefix: "Saved as ",
    savedSuffix: ". It appears below after the next refresh.",
    notSavedPrefix: "Not saved: ",
    notSaved: "not saved",
  },
};

test("renders_sections_empty_lists_and_feedback_capture_controls", () => {
  const html = renderToStaticMarkup(<FeedbackView {...props} />);

  expect(html).toContain("Feedback proposals");
  expect(html).toContain("Drafting agent watcher last seen");
  expect(html).toContain("The feedback ledger could not be read");
  expect(html).toContain('id="feedback-paste"');
  expect(html).toContain('name="source"');
  expect(html).toContain('name="text"');
  expect(html).toContain('name="summary"');
  expect(html).toMatch(/<textarea[^>]*name="text"/);
  expect(html).toContain("1 untriaged");
  for (const heading of ["Awaiting ruling", "Parked", "Accepted", "Declined", "Drafted items"]) {
    expect(html).toContain(heading);
  }
  expect(html).toContain("Proposed");
  expect(html).toContain("pillar:pen-feel");
  expect(html).toMatch(/Awaiting ruling<\/h2><ul><li><code>notes:two<\/code>/);
  expect(html).toMatch(/Parked<\/h2><ul><li><code>notes:three<\/code>/);
  expect(html).toMatch(/Accepted<\/h2><ul><li><code>notes:four<\/code> — fp-1234abcd/);
  expect(html).toMatch(/Declined<\/h2><ul><li><code>notes:five<\/code>/);
  expect(html).toContain("<code>notes:one</code> — 2026-12-21");
  for (const field of props.drafts[0].fields) {
    expect(html).toContain(`<dt>${field.label}</dt><dd>${field.value}</dd>`);
  }
  for (const claim of ["working", "triaging now", "in progress", "drafting now", "running"]) {
    expect(html.toLowerCase()).not.toContain(claim);
  }
  expect(renderToStaticMarkup(<FeedbackView {...props} untriaged={[]} drafts={[]}
    rulings={{ "Awaiting ruling": [], Parked: [], Accepted: [], Declined: [] }} />))
    .toContain("0 untriaged");
});

test("loads_manual_sources_using_the_legacy_get_request", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
    sources: ["notes"], csrfToken: "csrf-token",
  }), { status: 200 }));

  await expect(loadFeedbackSources(fetcher)).resolves.toEqual({ sources: ["notes"], csrfToken: "csrf-token" });
  expect(fetcher).toHaveBeenCalledWith("/api/feedback");
});

test("submits_trimmed_optional_summary_with_the_legacy_post_request", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: "notes:two" }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ id: "notes:three" }), { status: 200 }));

  await expect(saveFeedback("notes", "raw feedback", " summary ", "csrf-token", "not saved", fetcher))
    .resolves.toBe("notes:two");
  expect(fetcher).toHaveBeenCalledWith("/api/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": "csrf-token" },
    body: '{"source":"notes","text":"raw feedback","summary":" summary "}',
  });
  await saveFeedback("notes", "raw feedback", "   ", "csrf-token", "not saved", fetcher);
  expect(fetcher).toHaveBeenLastCalledWith("/api/feedback", expect.objectContaining({
    body: '{"source":"notes","text":"raw feedback"}',
  }));
});
