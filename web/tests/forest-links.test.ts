/** Where the links of a selected story run and what stands at the edge. Story: product-spec/stories/forest-select-a-story.md */
import { expect, test } from "vitest";

import { layLinks, type End, type Mark } from "../src/views/constellation/forest/links";

const SIZE = { width: 800, height: 600 }, measure = (text: string) => text.length * 7;
const end = (x: number, y: number, more: Partial<End> = {}): End => ({ at: [x, y], bend: [x, y - 50], grove: 0, title: `Story at ${x}`, needed: true, broken: false, ...more });
const lay = (own: [number, number], ends: End[], size = SIZE) => layLinks({ at: own, title: "The open one" }, ends, size, (grove) => `Grove ${grove}`, measure);
const boxes = (marks: Mark[]) => marks.map(({ left, top, width, height }) => ({ left, top, right: left + width, bottom: top + height }));

test("lines_in_sight_join_the_leaves", () => {
  const { lines, marks } = lay([400, 300], [end(200, 200), end(600, 100, { needed: false, broken: true })]);
  expect(marks).toEqual([]);
  expect(lines).toEqual([
    { from: [400, 300], bend: [200, 150], to: [200, 200], needed: true, broken: false, dot: true },
    { from: [400, 300], bend: [600, 50], to: [600, 100], needed: false, broken: true, dot: false },
  ]);
});

test("an_end_out_of_sight_is_named_where_the_line_leaves_the_map", () => {
  const { lines, marks: [mark, ...none] } = lay([400, 300], [end(2000, 300)]);
  expect(none).toEqual([]);
  expect(mark).toMatchObject({ at: [788, 300], toward: [1, 0], text: "Story at 2000" });
  expect(lines[0]).toMatchObject({ from: [400, 300], to: [788, 300], dot: false });
});

test("names_at_the_edge_stay_on_the_map_and_apart", () => {
  const places: [number, number][] = [[2000, 300], [2000, 305], [2000, 310], [-900, 300], [-900, 320], [400, -900], [410, -900], [420, -900], [400, 3000], [2000, 1500], [-900, -700]];
  const { marks } = lay([400, 300], places.map(([x, y], grove) => end(x, y, { grove })));
  expect(marks).toHaveLength(places.length);
  const all = boxes(marks);
  all.forEach((one, i) => {
    expect(one.left >= 0 && one.top >= 0 && one.right <= SIZE.width && one.bottom <= SIZE.height).toBe(true);
    for (const other of all.slice(i + 1)) expect(one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom).toBe(false);
  });
});

test("ends_in_one_grove_share_a_mark_and_keep_their_kinds_of_line", () => {
  const { lines, marks } = lay([400, 300], [end(2000, 300), end(2000, 340, { broken: true }), end(2000, 320, { needed: false }), end(2000, 330)]);
  expect(marks.map(({ text, needed }) => ({ text, needed }))).toEqual([{ text: "4 in Grove 0", needed: true }]);
  expect(lines.map(({ needed, broken }) => [needed, broken])).toEqual([[true, false], [true, true], [false, false]]);
  expect(new Set(lines.map(({ bend }) => bend.join())).size, "none covers another").toBe(3);
});

test("an_open_story_out_of_sight_is_named_and_its_far_links_stay_at_the_edge", () => {
  const { lines, marks } = lay([-500, 300], [end(300, 300), end(3000, 300, { grove: 2 })]);
  expect(marks.map(({ text }) => text)).toEqual(["The open one", "Story at 3000"]);
  expect(lines[0], "the one in sight is joined to the edge").toMatchObject({ from: [12, 300], to: [300, 300], dot: true });
  const [, far] = lines;
  expect(Math.hypot(far!.to[0] - far!.from[0], far!.to[1] - far!.from[1]), "no line across the whole map").toBeLessThan(40);
});

test("a_long_title_is_cut_to_fit", () => {
  const { marks: [mark] } = lay([400, 300], [end(2000, 300, { title: "A story with a very long title that would cover a good part of the map" })]);
  expect(mark!.text).toMatch(/^A story with .*…$/);
  expect(mark!.width).toBeLessThanOrEqual(220);
});

test("ends_of_one_grove_on_two_sides_get_a_mark_each", () => {
  const { marks } = lay([400, 300], [end(2000, 300), end(-900, 300), end(2100, 330)]);
  expect(marks.map(({ text, toward: [u] }) => [text, Math.sign(u)])).toEqual([["2 in Grove 0", 1], ["Story at -900", -1]]);
});

test("ends_of_one_grove_far_apart_get_a_mark_each_from_a_leaf_at_the_edge", () => {
  const { marks } = lay([13, 300], [end(-1, 500), end(900, 500)]);
  expect(marks.map(({ text }) => text)).toEqual(["Story at -1", "Story at 900"]);
});

test("a_map_without_room_keeps_its_arrowheads_and_leaves_out_names", () => {
  const size = { width: 130, height: 90 };
  const { marks } = lay([65, 45], Array.from({ length: 14 }, (_, grove) => end(65 + 900 * Math.cos(grove), 45 + 900 * Math.sin(grove), { grove })), size);
  expect(marks).toHaveLength(14);
  const named = marks.filter(({ text }) => text), all = boxes(named);
  expect(named.length).toBeLessThan(14);
  all.forEach((one, i) => {
    expect(one.left >= 0 && one.top >= 0 && one.right <= size.width && one.bottom <= size.height).toBe(true);
    for (const other of all.slice(i + 1)) expect(one.left < other.right && other.left < one.right && one.top < other.bottom && other.top < one.bottom).toBe(false);
  });
  for (const { at: [x, y] } of marks) expect(x >= 0 && x <= size.width && y >= 0 && y <= size.height).toBe(true);
});

test("a_map_too_small_for_an_arrowhead_has_nothing", () => {
  expect(lay([10, 10], [end(500, 10)], { width: 20, height: 20 })).toEqual({ lines: [], marks: [] });
});
