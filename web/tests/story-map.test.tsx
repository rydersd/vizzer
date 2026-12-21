/** Story-map view behavior contract, derived from the legacy renderer. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { StoryMapView, type StoryMapProps } from "../src/views/story-map/story-map";

const props: StoryMapProps = {
  stages: [
    { id: "sketch", title: "Sketch" },
    { id: "ink", title: "Ink" },
    { id: "colour", title: "Colour" },
  ],
  releases: [
    {
      id: "R1",
      added: ["ink"],
      untouched: ["sketch", "colour"],
      target: "Target 2027-02-01 (committed) · Forecast 2027-02-15 (from 1.0 Stories/week over 4 weeks) · past the committed target",
      cells: {
        sketch: [],
        ink: [{ title: "Ink Pass", status: "building" }],
        colour: [],
      },
      readiness: {
        ink: {
          label: "not ready yet",
          unmet: ["A user can ink over a sketch"],
          waitingOn: null,
        },
        colour: {
          label: "not ready yet",
          unmet: ["A user can fill colour"],
          waitingOn: "Ink",
        },
      },
    },
  ],
};

function view(overrides: Partial<StoryMapProps> = {}) {
  return renderToStaticMarkup(<StoryMapView {...props} {...overrides} />);
}

test("renders_stage_and_release_sections_with_story_statuses", () => {
  const html = view();
  expect(html).toContain("<h1>Story map</h1>");
  expect(html).toContain("<th>Sketch</th>");
  expect(html).toContain("<th>Ink</th>");
  expect(html).toContain("<th>Colour</th>");
  expect(html).toContain("<th scope=\"row\">R1");
  expect(html).toContain("Added: ink");
  expect(html).toContain("Untouched: sketch, colour");
  expect(html).toContain("Ink Pass <span>building</span>");
  expect(html).toContain(props.releases[0].target!);
});

test("renders_empty_cells_without_inventing_an_empty_state", () => {
  const html = view({ releases: [{ ...props.releases[0], cells: { sketch: [], ink: [], colour: [] } }] });
  expect(html).toContain("<td><ul></ul></td>");
  expect(html).not.toContain("No stories");
});

test("renders_unmet_readiness_and_waiting_stage", () => {
  const html = view();
  expect(html).toContain("not ready yet");
  expect(html).toContain("A user can ink over a sketch");
  expect(html).toContain("A user can fill colour");
  expect(html).toContain("waiting on Ink");
});
