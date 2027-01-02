/** The forest's groves, trees and leaves. Story: product-spec/stories/forest-map.md */
import { expect, test } from "vitest";

import { buildForest, type Forest, type Leaf } from "../src/views/constellation/forest/model";
import type { ConstellationData, Group, Node } from "../src/views/constellation/model";

interface Story { id: string; cluster?: string; epic?: string; epicTitle?: string; g?: string; needs?: string[]; role?: string; group?: string; foundation?: boolean }

function project(stories: Story[], groups: Group[] = []): ConstellationData {
  const place = new Map(stories.map((story, index) => [story.id, index]));
  const nodes: Node[] = stories.map((story) => ({
    id: story.id, t: `Story ${story.id}`, g: story.g ?? "ready", c: story.cluster ?? "a", role: story.role,
    group: story.group, foundation: story.foundation, ek: story.epic, e: story.epicTitle,
  }));
  const edges = stories.flatMap((story) => (story.needs ?? []).flatMap((needed): [number, number][] =>
    // The page leaves out a dependency whose story is missing, as the renderer does.
    place.has(needed) ? [[place.get(needed)!, place.get(story.id)!]] : []));
  return { nodes, groups, edges };
}

const names: Record<string, string> = { a: "A name", b: "B name", "": "Project" };
const forest = (stories: Story[], groups?: Group[]) => buildForest(project(stories, groups), (cluster) => names[cluster] ?? cluster);
const leaves = (made: Forest): Leaf[] => made.groves.flatMap((grove) => grove.trees.flatMap((tree) => tree.leaves));
const leaf = (made: Forest, id: string) => leaves(made).find((item) => item.id === id)!;
const treeIds = (made: Forest) => made.groves.flatMap((grove) => grove.trees.map((tree) => tree.leaves.map((item) => item.id)));

test("every_delivery_story_is_one_leaf", () => {
  const made = forest([
    { id: "3" }, { id: "doc", role: "reference" }, { id: "1", role: "delivery" }, { id: "2", cluster: "b" }, { id: "root", foundation: true },
  ]);
  expect(leaves(made).map((item) => item.id).sort()).toEqual(["1", "2", "3"]);
  expect(leaf(made, "1").index).toBe(2);
});

test("groves_match_the_map_clusters", () => {
  const made = forest([{ id: "1", cluster: "b" }, { id: "2", cluster: "" }, { id: "3", cluster: "a" }]);
  expect(made.groves.map((grove) => [grove.no, grove.id, grove.title])).toEqual([[1, "a", "A name"], [2, "b", "B name"], [3, "", "Project"]]);
});

test("trees_are_epics_or_stories_joined_by_dependencies", () => {
  const made = forest([{ id: "1", epic: "epic:e" }, { id: "2", epic: "epic:e" }, { id: "3", needs: ["4"] }, { id: "4" }, { id: "5" }]);
  expect(treeIds(made).sort()).toEqual([["1", "2"], ["3", "4"], ["5"]]);

  // Projects without a cluster level give a story's group only; its epic is the nearest one above it.
  const groups: Group[] = [
    { id: "cap:x", kind: "capability", title: "X" }, { id: "epic:x", kind: "epic", title: "Epic X", parent: "cap:x" },
    { id: "tool:x", kind: "tool", title: "Tool", parent: "epic:x" },
  ];
  const flat = forest([{ id: "1", group: "tool:x" }, { id: "2", group: "epic:x" }, { id: "3", group: "cap:x" }], groups);
  expect(treeIds(flat).sort()).toEqual([["1", "2"], ["3"]]);
  expect(flat.groves[0]!.trees.find((tree) => tree.leaves.length === 2)!.title).toBe("Epic X");
});

test("a_group_that_is_no_epic_makes_no_tree", () => {
  // Without an epic level the page names a story's own group in the place of its epic.
  const groups: Group[] = [{ id: "area:x", kind: "area", title: "X" }, { id: "tool:x", kind: "tool", title: "Tool", parent: "area:x" }];
  const made = forest([{ id: "1", epic: "tool:x", group: "tool:x", needs: ["2"] }, { id: "2", epic: "tool:x", group: "tool:x" }, { id: "3", epic: "tool:x", group: "tool:x" }], groups);
  expect(treeIds(made).sort()).toEqual([["1", "2"], ["3"]]);
});

test("a_dependency_joins_no_trees_across_epics_or_groves", () => {
  const made = forest([{ id: "1", epic: "epic:e", needs: ["2"] }, { id: "2" }, { id: "3", cluster: "b", needs: ["2"] }]);
  expect(treeIds(made).sort()).toEqual([["1"], ["2"], ["3"]]);
});

test("epics_with_the_same_title_stay_apart", () => {
  const made = forest([{ id: "1", epic: "epic:x/capture", epicTitle: "Capture" }, { id: "2", epic: "epic:y/capture", epicTitle: "Capture" }]);
  expect(made.groves[0]!.trees.map((tree) => tree.title)).toEqual(["Capture", "Capture"]);
});

test("a_needed_story_sits_further_out_on_the_same_twig", () => {
  const made = forest([{ id: "a" }, { id: "b", needs: ["a"] }]);
  expect(leaf(made, "a").parent).toBe("b");
  expect(leaf(made, "b").parent).toBeNull();
});

test("a_story_needed_by_several_has_one_place", () => {
  const made = forest([{ id: "a" }, { id: "c", needs: ["a"] }, { id: "b", needs: ["a"] }]);
  expect(leaves(made).filter((item) => item.id === "a")).toHaveLength(1);
  expect(leaf(made, "a").parent).toBe("b");
});

test("circles_missing_and_self_dependencies_still_draw_once", () => {
  const made = forest([
    { id: "a", needs: ["b"] }, { id: "b", needs: ["a"] }, { id: "c", needs: ["c"] }, { id: "d", needs: ["gone"] },
    { id: "x", needs: ["y"] }, { id: "y", needs: ["z"] }, { id: "z", needs: ["x"] },
  ]);
  expect(leaves(made)).toHaveLength(7);
  expect(leaf(made, "c").parent).toBeNull();
  for (const start of leaves(made)) {
    const path = [start.id];
    for (let up = start.parent; up; up = leaf(made, up).parent) {
      expect(path).not.toContain(up);
      path.push(up);
    }
  }
});

test("a_story_is_waiting_only_while_a_dependency_is_unfinished", () => {
  const made = forest([
    { id: "open" }, { id: "done", g: "shipped" }, { id: "doc", role: "reference" },
    { id: "waits", needs: ["open", "done"] }, { id: "ready", needs: ["done"] }, { id: "self", needs: ["self"] },
    { id: "missing", needs: ["gone"] }, { id: "reads", needs: ["doc"] },
  ]);
  expect(Object.fromEntries(leaves(made).map((item) => [item.id, item.state]))).toEqual({
    open: "open", done: "done", waits: "waiting", ready: "open", self: "open", missing: "open", reads: "waiting",
  });
});

test("finished_wins_over_waiting", () => {
  expect(leaf(forest([{ id: "a" }, { id: "b", g: "shipped", needs: ["a"] }]), "b").state).toBe("done");
});

test("the_barest_grove_has_the_largest_waiting_share", () => {
  const many = Array.from({ length: 6 }, (_, n) => ({ id: `a${n}` }));
  const made = forest([
    ...many, ...["x", "y", "z"].map((id) => ({ id, needs: ["a0"] })), // 3 of 9
    { id: "p", cluster: "b" }, { id: "q", cluster: "b", needs: ["p"] }, // 1 of 2
  ]);
  expect(made.barest?.id).toBe("b");
});

test("counts_come_from_all_stories_and_ties_go_to_the_first_grove", () => {
  const made = forest([
    { id: "1" }, { id: "2", needs: ["1"] }, { id: "3", g: "shipped" }, { id: "4" },
    { id: "5", cluster: "b" }, { id: "6", cluster: "b", needs: ["5"] }, { id: "7", cluster: "b" }, { id: "8", cluster: "b" },
  ]);
  expect(made.groves.map(({ done, waiting, total }) => [done, waiting, total])).toEqual([[1, 1, 4], [0, 1, 4]]);
  expect(made.barest?.id).toBe("a");
  expect(forest([{ id: "1" }]).barest).toBeNull();
  expect(forest([])).toEqual({ groves: [], barest: null, needs: new Map(), neededBy: new Map() });
});

test("a_changed_status_keeps_the_order_and_the_parents", () => {
  const stories: Story[] = [{ id: "a" }, { id: "b", needs: ["a"] }, { id: "c", cluster: "b", needs: ["a"] }, { id: "d", epic: "epic:e" }];
  const shape = (made: Forest) => made.groves.map((grove) => [grove.no, grove.id, grove.trees.map((tree) =>
    [tree.id, tree.leaves.map((item) => [item.id, item.parent])])]);
  const after = stories.map((story) => (story.id === "a" ? { ...story, g: "shipped" } : story));
  expect(shape(forest(after))).toEqual(shape(forest(stories)));
});

// Story: product-spec/stories/forest-what-a-grove-needs.md
test("a_grove_needs_what_any_of_its_stories_needs", () => {
  const made = forest([
    { id: "1", cluster: "a", needs: ["2", "3"] }, { id: "4", cluster: "a", needs: ["1", "3"] },
    { id: "ground", cluster: "a", foundation: true, needs: ["5", "6"] },
    { id: "2", cluster: "b", g: "shipped" }, { id: "3", cluster: "b" }, { id: "5", cluster: "c", g: "shipped" }, { id: "6", cluster: "only ground", foundation: true },
  ]);
  const [a, b, c] = made.groves;
  expect(a!.needs, "one entry for each grove, without its own").toEqual([{ grove: 1, done: false }, { grove: 2, done: true }]);
  expect(a!.needsElsewhere).toEqual(["only ground"]);
  expect([b!.needs, c!.needs]).toEqual([[], []]);
});

// Story: product-spec/stories/forest-leaf-sizes.md
test("sizes_come_from_the_shared_value", () => {
  const data = project([{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4", g: "shipped" }, { id: "5", g: "shipped" }]);
  data.nodes[0]!.size = { state: "known", size: 4 };
  data.nodes[1]!.size = { state: "cannot-tell", size: null };
  data.nodes[3]!.size = { state: "known", size: 2 };
  const sizes = (hasSizes: boolean) => leaves(buildForest({ ...data, hasSizes }, (cluster) => cluster)).map(({ id, size }) => [id, size]);
  // A finished story is never estimated, so nothing is missing there.
  expect(sizes(true)).toEqual([["1", 4], ["2", null], ["3", null], ["4", 2], ["5", undefined]]);
  expect(sizes(false).every(([, size]) => size === undefined), "a project without any size").toBe(true);
});
