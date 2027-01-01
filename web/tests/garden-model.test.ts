/** A project as a garden. Story: product-spec/stories/garden-islands-and-pebbles.md */
import { expect, test } from "vitest";

import { findStories, gardenText, islandText, storyText } from "../src/views/constellation/garden/reading";
import { addressOf, readPlace } from "../src/views/constellation/garden/seeds";
import { dataOf, gardenOf } from "./garden-sample";

test("every_delivery_story_appears_once_and_references_do_not", () => {
  const data = dataOf([{ id: "a", cluster: "x", epic: "e" }, { id: "b", cluster: "x", needs: ["a"] }, { id: "c", cluster: "x" }, { id: "d", cluster: "y", needs: ["c"] }, { id: "e", cluster: "y", needs: ["d"] }]);
  data.nodes.push({ id: "doc", t: "Rules", role: "reference", c: "x" }, { id: "base", t: "Base", foundation: true, c: "x" });
  data.edges!.push([5, 0], [0, 0], [0, 99]);
  const { islands } = gardenOf(data);
  const ids = islands.map(({ formations }) => formations.map(({ title, loose, stones }) => [title, loose, stones.map(({ id }) => id).sort()]));
  // An epic, then stories joined by dependencies, then the rest as loose pebbles.
  expect(ids).toEqual([[["e", false, ["a"]], [null, true, ["b", "c"]]], [[null, false, ["d", "e"]]]]);
  expect(islands[1]!.needs).toEqual(new Map([[0, { all: 1, unfinished: 1 }]]));
});

test("words_say_what_the_marks_say", () => {
  const data = dataOf([
    { id: "base", cluster: "one", size: 5 }, { id: "ready", cluster: "one", state: "shipped" },
    { id: "next", cluster: "two", epic: "Epic", needs: ["base", "ready"] },
  ]);
  const model = gardenOf(data), stories = findStories(model), read = (index: number) => storyText(model, stories, stories.get(index)!, data.nodes[index]!, "ready");
  expect(read(0).lines[0]).toContain("1 story needs it. Size 5 of 5: it may need splitting.");
  expect(read(1).lines[0]).toMatch(/^Finished\. one\. .* Size not recorded\.$/);
  expect(read(2)).toEqual({
    title: "Title of next", first: "Needs first: Title of base (one)",
    lines: ["Not finished, and waiting for another story. two, Epic. Status: ready. Size not recorded. Sand lies over part of it for that reason."],
  });
  expect(islandText(model, 0).lines).toEqual(["1 of 2 stories finished. Nothing waits.", "Needs no other capability. 1 other capability needs it."]);
  expect(islandText(model, 1).lines).toEqual(["0 of 1 story finished. 1 story waits for another.", "Needs 1 other capability. Still unfinished there: 1 in one. No other capability needs it."]);
  expect(gardenText(model).lines[0]).toContain("roughest around two: 1 story waits");
  const plain = dataOf([{ id: "only" }]), garden = gardenOf(plain);
  expect(storyText(garden, findStories(garden), findStories(garden).get(0)!, plain.nodes[0]!, "ready").lines[0]).not.toContain("ize");
});

test("a_story_names_the_unfinished_page_it_waits_for", () => {
  const data = dataOf([{ id: "a", cluster: "x" }]);
  data.nodes.push({ id: "doc", t: "Rules", role: "reference", g: "open" }, { id: "old", t: "Old rules", role: "reference", g: "shipped" });
  data.edges!.push([1, 0], [2, 0]);
  const model = gardenOf(data), stories = findStories(model);
  expect(stories.get(0)!.story.state).toBe("waiting");
  expect(storyText(model, stories, stories.get(0)!, data.nodes[0]!, "ready").first).toBe("Needs first: Rules");
});

test("address_names_the_island_and_not_its_place_in_the_list", () => {
  const seeds = { garden: "a", formations: "b" };
  for (const island of ["lending desk & more", "", null]) {
    const place = { seeds, island, story: "story:x-1" };
    expect(readPlace("nowhere", addressOf(place))).toEqual(place);
  }
});
