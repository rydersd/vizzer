/** The lines of a chosen story. Story: product-spec/stories/garden-reading.md */
import { expect, test } from "vitest";

import { fit, toScreen } from "../src/views/constellation/garden/camera";
import { linksOf, signsOf } from "../src/views/constellation/garden/links";
import type { Camera } from "../src/views/constellation/garden/types";
import { dataOf, gardenOf, layoutOf, type SampleStory } from "./garden-sample";

const SIZE = { width: 800, height: 520 }, measure = (text: string) => text.length * 7;
const stories: SampleStory[] = [
  { id: "asked", cluster: "one", needs: ["done", "open", "far-1", "far-2", "other-1"] }, { id: "done", cluster: "one", state: "shipped" }, { id: "open", cluster: "one" },
  { id: "after", cluster: "one", needs: ["asked"] },
  ...Array.from({ length: 6 }, (_, i): SampleStory => ({ id: `far-${i}`, cluster: "two" })), ...Array.from({ length: 5 }, (_, i): SampleStory => ({ id: `other-${i}`, cluster: "three" })),
];
const data = dataOf(stories), model = gardenOf(data), layout = layoutOf(data), asked = layout.stones.get(0)!;
const linksAt = (camera: Camera) => linksOf(layout, model.neededBy, asked, camera, SIZE);

test("links_tell_what_is_needed_what_needs_it_and_what_is_unfinished", () => {
  const links = new Map(linksAt(fit(layout, SIZE)).map((link) => [link.to.story.id, link]));
  expect([...links.keys()].sort()).toEqual(["after", "done", "far-1", "far-2", "open", "other-1"]);
  expect(links.get("done")).toMatchObject({ needed: true, dashed: false, leaves: false });
  expect(links.get("open")).toMatchObject({ needed: true, dashed: true });
  // The needed one is the chosen story itself, which is unfinished.
  expect(links.get("after")).toMatchObject({ needed: false, dashed: true });
});

test("a_link_out_of_sight_names_its_other_end_inside_the_view", () => {
  for (let turn = 0; turn < 6.2; turn += 0.5) {
    const camera = { x: asked.x, y: asked.y, zoom: 7, turn }, links = linksAt(camera), signs = signsOf(links, layout, SIZE, measure);
    const gone = links.filter(({ leaves }) => leaves);
    expect(links.length).toBe(6);
    expect(gone.length).toBeGreaterThanOrEqual(3);
    for (const { line } of gone) for (const [x, y] of line) expect(x >= 0 && y >= 0 && x <= SIZE.width && y <= SIZE.height).toBe(true);
    // Two needed stories on one island share a sign, and one alone is named.
    expect(signs.map(({ text }) => text)).toContain("2 in two");
    expect(signs.map(({ text }) => text)).toContain("Title of other-1 (2)");
    signs.forEach((a, i) => {
      expect(a.x >= 0 && a.y >= 0 && a.x + a.width <= SIZE.width && a.y + a.height <= SIZE.height).toBe(true);
      for (const b of signs.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
    });
  }
});

test("a_line_still_comes_in_when_only_its_other_end_is_in_sight", () => {
  const other = layout.stones.get(model.islands.flatMap(({ formations }) => formations.flatMap(({ stones }) => stones)).find(({ id }) => id === "far-1")!.index)!;
  const camera = { x: other.x, y: other.y, zoom: 8, turn: 0 }, link = linksAt(camera).find(({ line }) => Math.hypot(line[0]![0] - 400, line[0]![1] - 260) < 120)!;
  expect(link).toMatchObject({ leaves: true, needed: true });
  expect(link.to.story.id).toBe("asked");
  expect(toScreen(camera, SIZE, asked.x, asked.y).some((value) => value < 0 || value > 800)).toBe(true);
});
