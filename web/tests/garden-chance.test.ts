/** What chance may change. Story: product-spec/stories/garden-new-arrangement.md */
import { expect, test } from "vitest";

import { finish } from "../src/views/constellation/forest/numbers";
import { FORM_NAMES, FORMS, type FormName } from "../src/views/constellation/garden/forms";
import { bestOf, setFormation } from "../src/views/constellation/garden/layout";
import { dataOf, gardenOf, LARGE, layoutOf, sampleStories } from "./garden-sample";

const data = dataOf(sampleStories([44, 25, 13, 8], (i) => (i % 6 ? (i % 5) + 1 : null)));

test("same_numbers_give_the_same_garden_in_any_window", () => {
  const seeds = { garden: "q7", formations: "x2" };
  expect(layoutOf(data, seeds)).toEqual(layoutOf(data, { ...seeds }));
  const places = (garden: string) => layoutOf(data, { ...seeds, garden }).islands.map(({ x, y }) => [x, y]);
  expect(places("q8")).not.toEqual(places("q7"));
});

test("new_formations_keep_the_islands_where_they_are", () => {
  for (const totals of [[44, 25, 13, 8], LARGE]) {
    const many = dataOf(sampleStories(totals)), shifts: number[] = [];
    for (const garden of ["q7", "3"]) {
      const [first, ...others] = ["x1", "x2", "x3", "x4"].map((formations) => layoutOf(many, { garden, formations }).islands);
      for (const islands of others) islands.forEach(({ x, y }, i) => shifts.push(Math.hypot(x - first![i]!.x, y - first![i]!.y)));
    }
    shifts.sort((a, b) => a - b);
    // On a bed of 1236 by 726. An island gives way only as far as a changed outline needs it.
    expect(shifts[shifts.length >> 1]).toBeLessThan(60);
    expect(shifts.at(-1)).toBeLessThan(200);
  }
}, 60_000);

test("meaning_is_identical_across_arrangements", () => {
  const meaning = (seed: string) => layoutOf(data, { garden: seed, formations: seed }).islands.map(({ island, rims, finished, rough, stones }) => ({
    title: island.title, total: island.total, done: island.done, rings: rims.length, finished, rough,
    stones: stones.map(({ story, covered }) => `${story.id} ${story.state} ${story.size} ${covered}`).sort(),
  }));
  for (const seed of ["b", "c", "d"]) expect(meaning(seed)).toEqual(meaning("a"));
});

test("kept_arrangement_scores_at_least_as_well_as_the_others", () => {
  const one = (score: number) => ({ places: [], score });
  expect(bestOf([null, one(0.2), one(0.9), null, one(-1)])?.score).toBe(0.9);
  expect(bestOf([null, null])).toBeNull();
});

test("shapes_do_not_repeat_while_others_fit", () => {
  const stories = Array.from({ length: 10 }, (_, epic) => Array.from({ length: 16 }, (_, k) => ({ id: `e${epic}s${k}`, epic: `e${epic}` }))).flat();
  const { formations } = gardenOf(dataOf(stories)).islands[0]!, fitting = FORM_NAMES.filter((name) => FORMS[name].fits(16));
  expect(fitting.length).toBeGreaterThanOrEqual(9);
  const used = new Set<FormName>();
  formations.slice(0, fitting.length).forEach((formation, i) => {
    finish(setFormation(formation, "scope ", () => 0, used));
    expect(used.size).toBe(i + 1);
  });
});

test("every_shape_has_a_place_for_every_stone", () => {
  for (const name of FORM_NAMES) {
    for (let count = 1; count <= 400; count += count < 100 ? 1 : 37) {
      if (!FORMS[name].fits(count)) continue;
      const places = FORMS[name].places(Array.from({ length: count }, (_, i) => 0.7 + (i % 5) * 0.3), () => 0.4);
      expect(places.length, `${name} ${count}`).toBe(count);
      expect(places.flat().every(Number.isFinite), `${name} ${count}`).toBe(true);
    }
  }
});
