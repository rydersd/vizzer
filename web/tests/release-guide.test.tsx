/** Release-guide React behavior: stable read-only release state and review actions. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { ReleaseGuideView, type ReleaseGuideProps } from "../src/views/release-guide/release-guide";

const props: ReleaseGuideProps = {
  releases: [{
    id: "R1",
    target: "Target 2027-02-01 (proposed)",
    readiness: {
      stages: [
        { id: "sketch", title: "Sketch", ready: true, unmet: [], waitingOn: null },
        {
          id: "ink", title: "Ink", ready: false, label: "not ready yet",
          unmet: ["A user can ink over a sketch"], waitingOn: "sketch",
        },
      ],
    },
    groups: [{
      stage: { id: "ink", title: "Ink" },
      capabilities: [{
        id: "capability:drawing", title: "Drawing", status: "1 of 2 shipped",
        items: [
          {
            id: "story:ink-pass", title: "Ink pass", status: "building", testable: true,
            where: "Reviews › ink-review › ink-row · build b-42",
            reviewLink: "constellation.html#reviews?plan=ink-review&row=ink-row",
            check: ["The ink line follows the pen without lag."], waitsOn: "",
          },
          {
            id: "story:ink-smoothing", title: "Ink smoothing", status: "specced", testable: false,
            where: "", reviewLink: "", check: [], waitsOn: "story:ink-pass (building)",
          },
        ],
      }],
    }],
  }],
};

function page(value: ReleaseGuideProps = props) {
  return renderToStaticMarkup(<ReleaseGuideView {...value} />);
}

test("sections_show_release_stage_capability_checks_and_readiness", () => {
  const html = page();
  expect(html).toContain('<section class="release-guide-release" aria-labelledby="release-R1">');
  expect(html).toContain('<h2 id="release-R1">R1</h2>');
  expect(html).toContain("Target 2027-02-01 (proposed)");
  expect(html).toContain('<h3 class="release-guide-stage">Ink</h3>');
  expect(html).toContain("Drawing <span>1 of 2 shipped</span>");
  expect(html).toContain("The ink line follows the pen without lag.");
  expect(html).toContain("Journey readiness");
  expect(html).toContain("A user can ink over a sketch");
  expect(html).toContain("waiting on Sketch");
  expect(html).not.toContain("<b>Sketch</b> — not ready yet");
});

test("waiting_items_name_their_dependency", () => {
  const html = page();
  expect(html).toContain("<b>Ink smoothing</b> <span>specced</span>");
  expect(html).toContain("Waits on: story:ink-pass (building)");
  expect(html).not.toContain("Testable now · Reviews › ink-review › ink-row · build b-42</p><ul></ul>");
});

test("testable_item_links_to_the_review_launch_action", () => {
  const html = page();
  expect(html).toContain('href="constellation.html#reviews?plan=ink-review&amp;row=ink-row"');
  expect(html).toContain("Testable now");
  expect(html).toContain("b-42");
});

test("empty_release_keeps_its_heading_without_an_invented_empty_state", () => {
  const html = page({ releases: [{ id: "R2", target: null, groups: [] }] });
  expect(html).toContain('<h2 id="release-R2">R2</h2>');
  expect(html).not.toContain("No release items");
});
