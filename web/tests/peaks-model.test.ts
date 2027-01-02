/** Peaks, cairns and stones. Story: product-spec/stories/peaks-map.md */
import { expect, test } from "vitest";

import { buildForest } from "../src/views/constellation/forest/model";
import type { ConstellationData, Node } from "../src/views/constellation/model";
import { buildPeaks, type Peaks } from "../src/views/constellation/peaks/model";

interface Story { id: string; cluster?: string; epic?: string; epicTitle?: string; done?: boolean; needs?: string[]; role?: string; foundation?: boolean }

function project(stories: Story[]): ConstellationData {
  const place = new Map(stories.map((story, index) => [story.id, index]));
  const nodes: Node[] = stories.map((story) => ({
    id: story.id, t: `Story ${story.id}`, g: story.done ? "shipped" : "ready", c: story.cluster ?? "a", role: story.role, foundation: story.foundation, ek: story.epic, e: story.epicTitle,
  }));
  // The page leaves out a dependency whose story is missing, as the renderer does.
  const edges = stories.flatMap((story) => (story.needs ?? []).flatMap((needed): [number, number][] => (place.has(needed) ? [[place.get(needed)!, place.get(story.id)!]] : [])));
  return { nodes, edges };
}
const names: Record<string, string> = { a: "A name", b: "B name", "": "Project" };
const nameOf = (cluster: string) => names[cluster] ?? cluster;
const peaks = (stories: Story[]) => buildPeaks(project(stories), nameOf);
const cairns = (made: Peaks) => made.peaks.flatMap((peak) => peak.cairns.map((cairn) => cairn.stones.map((stone) => stone.id)));

test("every_delivery_story_is_one_stone", () => {
  const made = peaks([{ id: "3" }, { id: "doc", role: "reference" }, { id: "1", role: "delivery", done: true }, { id: "2", cluster: "b" }, { id: "root", foundation: true }]);
  expect(cairns(made).flat().sort()).toEqual(["1", "2", "3"]);
  const one = made.peaks[0]!.cairns.flatMap((cairn) => cairn.stones).find((stone) => stone.id === "1")!;
  expect(one).toEqual({ id: "1", index: 2, title: "Story 1", done: true });
});

test("peaks_match_the_map_clusters_and_counts", () => {
  const stories: Story[] = [{ id: "1", cluster: "b" }, { id: "2", cluster: "", done: true }, { id: "3", cluster: "a", done: true }, { id: "4", cluster: "a" }];
  const made = peaks(stories);
  expect(made.peaks.map((peak) => [peak.no, peak.id, peak.title, peak.done, peak.total])).toEqual([[1, "a", "A name", 1, 2], [2, "b", "B name", 0, 1], [3, "", "Project", 1, 1]]);
  expect(buildForest(project(stories), nameOf).groves.map(({ no, title, done, total }) => [no, title, done, total])).toEqual(made.peaks.map(({ no, title, done, total }) => [no, title, done, total]));
});

test("cairns_are_epics_or_stories_joined_by_dependencies", () => {
  const made = peaks([
    { id: "1", epic: "epic:e", epicTitle: "Same" }, { id: "2", epic: "epic:e", epicTitle: "Same" }, { id: "3", epic: "epic:f", epicTitle: "Same", needs: ["1"] },
    { id: "4", needs: ["5"] }, { id: "5" }, { id: "6" }, { id: "7", cluster: "b", needs: ["6"] },
  ]);
  expect(cairns(made).map((ids) => [...ids].sort()).sort()).toEqual([["1", "2"], ["3"], ["4", "5"], ["6"], ["7"]]);
});

test("needed_stories_lie_lower_then_finished_ones", () => {
  const order = (stories: Story[]) => cairns(peaks(stories.map((story) => ({ epic: "epic:e", ...story }))))[0];
  // Nothing decides but the status, and then the id.
  expect(order([{ id: "4" }, { id: "1" }, { id: "3", done: true }, { id: "2", done: true }])).toEqual(["2", "3", "1", "4"]);
  // What a story needs lies under it, even when the story is finished and the other is not.
  expect(order([{ id: "1", done: true, needs: ["4"] }, { id: "2", done: true }, { id: "3" }, { id: "4" }])).toEqual(["2", "3", "4", "1"]);
  expect(order([{ id: "1", needs: ["2"] }, { id: "2", needs: ["3"] }, { id: "3" }])).toEqual(["3", "2", "1"]);
});

test("circles_missing_and_self_dependencies_still_draw_once", () => {
  const made = peaks([
    { id: "1", needs: ["1"] }, { id: "2", needs: ["nowhere"] }, { id: "5", needs: ["6"] }, { id: "6", needs: ["7"] }, { id: "7", needs: ["5"] },
    // Finished, and waits for the circle: the circle goes first although this one would be next by status.
    { id: "8", done: true, needs: ["7"] },
  ].map((story) => ({ epic: "epic:e", ...story })));
  expect(cairns(made)).toEqual([["1", "2", "5", "7", "8", "6"]]);
});

test("a_circle_gives_way_only_inside_itself", () => {
  // The first circle also waits for the second, so the second goes first.
  const made = peaks([{ id: "1", needs: ["2", "3"] }, { id: "2", needs: ["1"] }, { id: "3", needs: ["4"] }, { id: "4", needs: ["3"] }].map((story) => ({ epic: "epic:e", ...story })));
  expect(cairns(made)).toEqual([["3", "4", "1", "2"]]);
});

test("the_peak_with_the_most_left_is_named", () => {
  const made = peaks([{ id: "1" }, { id: "2", cluster: "b" }, { id: "3", cluster: "b", done: true }]);
  expect(made.mostLeft?.title, "equal, so the first").toBe("A name");
  expect(peaks([{ id: "1" }, { id: "2", cluster: "b" }, { id: "3", cluster: "b" }]).mostLeft?.title).toBe("B name");
  expect(peaks([{ id: "1", done: true }]).mostLeft).toBeNull();
});

test("an_epic_and_linked_stories_without_an_epic_are_told_apart", () => {
  const made = peaks([{ id: "1", epic: "epic:e" }, { id: "2", epic: "epic:e" }, { id: "3", needs: ["4"] }, { id: "4" }]);
  expect(made.peaks[0]!.cairns.map(({ id, isEpic, stones }) => ({ id, isEpic, stones: stones.map((stone) => stone.id).sort() }))).toEqual([
    { id: "epic:e", isEpic: true, stones: ["1", "2"] },
    { id: "3", isEpic: false, stones: ["3", "4"] },
  ]);
});
