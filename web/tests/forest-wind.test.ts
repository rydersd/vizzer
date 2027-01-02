import { expect, test } from "vitest";
import { gust, sway } from "../src/views/constellation/forest/wind";

test("groves_stir_one_after_another_willow_more_than_valley_oak_and_nothing_at_zero_wind", () => {
  const land = { width: 1000 }, west = { x: -250, y: 0 }, east = { x: 250, y: 0 };
  const gusts = (place: typeof west) => Array.from({ length: 60 }, (_, i) => gust(place, land, i / 4));
  const western = gusts(west), eastern = gusts(east);
  expect(western.indexOf(Math.max(...western))).not.toBe(eastern.indexOf(Math.max(...eastern)));
  const willow = sway("willow", 4, false, 3, 1), oak = sway("valley", 4, false, 3, 1);
  expect(Math.abs(willow.angle)).toBeGreaterThan(Math.abs(oak.angle));
  expect(willow.width).toBeLessThan(oak.width);
  expect(sway("willow", 4, true, 3, 1).angle).toBeCloseTo(willow.angle / 2);
  expect(sway("willow", 4, true, 3, 0)).toEqual({ angle: 0, width: 1 });
});
