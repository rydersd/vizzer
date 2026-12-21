/**
 * Radar React-view behaviour acceptance.
 *
 * The legacy view is a read-only inbox: it exposes proposal provenance and
 * downloads while search and state selection only hide non-matching cards.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { filterProposals, type RadarProposal } from "../src/views/radar/radar-model";
import { RadarView, type RadarProps } from "../src/views/radar/radar";

const proposals: RadarProposal[] = [
  {
    id: "change-one",
    title: "Keep trails visible",
    state: "discovered",
    path: "canvas.js",
    summary: "Preserve the selected trail.",
    observations: [{ project: "fixture", state: "Missing · baseline unchanged" }],
    origins: "fixture (working copy, HEAD abc; comparison HEAD; source change-one)",
    beforeHash: "before",
    afterHash: "after",
    patchPath: "radar-patches/change-one.patch",
    patchPreview: "--- a/canvas.js\n+++ b/canvas.js\n",
    patchTruncated: false,
    evidence: [{ path: "evidence.txt", sha256: "deadbeef" }],
    review: "Reviewed by a maintainer.",
    history: [{ at: "2026-12-21", state: "discovered" }],
    searchText: "keep trails visible selected fixture canvas.js discovered",
  },
  {
    id: "change-two",
    title: "Archive the old map",
    state: "adopted",
    path: "map.js",
    summary: "No longer needed.",
    observations: [],
    origins: "",
    beforeHash: "before-two",
    afterHash: "after-two",
    patchPath: "radar-patches/change-two.patch",
    patchPreview: "patch",
    patchTruncated: true,
    evidence: [],
    review: null,
    history: [],
    searchText: "archive old map adopted",
    brief: {
      path: "idea.md",
      at: "2026-12-21",
      revisionCount: 2,
      body: "## Intent\nKeep the durable context.",
      downloadPath: "radar-briefs/change-two.md",
    },
  },
];

const props: RadarProps = {
  proposals,
  projectCount: 1,
  errors: { fixture: "offline" },
  scannedAt: "2026-12-21T12:00:00Z",
};

test("sections_links_and_provenance_are_rendered", () => {
  const html = renderToStaticMarkup(<RadarView {...props} />);

  expect(html).toContain('href="constellation.html#dashboard"');
  expect(html).toContain("Cross-project change radar");
  expect(html).toContain("2 proposals");
  expect(html).toContain("1 readable engines");
  expect(html).toContain("Snapshot view. Scanning does not modify registered projects.");
  expect(html).toContain("fixture: offline");
  expect(html).toContain("Observed installations");
  expect(html).toContain("Diff and provenance");
  expect(html).toContain("Linked evidence");
  expect(html).toContain("History");
  expect(html).toContain('href="radar-patches/change-one.patch"');
  expect(html).toContain('href="radar-briefs/change-two.md"');
  expect(html).toContain("Preview truncated; download contains the full patch.");
});

test("empty_proposals_explain_how_to_populate_the_radar", () => {
  const html = renderToStaticMarkup(<RadarView {...props} proposals={[]} />);
  expect(html).toContain("No proposals yet. Register a project and run radar scan.");
});

test("search_and_state_filters_hide_only_nonmatching_cards", () => {
  expect(filterProposals(proposals, "TRAIL", "").map((proposal) => proposal.id))
    .toEqual(["change-one"]);
  expect(filterProposals(proposals, "", "adopted").map((proposal) => proposal.id))
    .toEqual(["change-two"]);
  expect(filterProposals(proposals, "missing", "adopted")).toEqual([]);
});
