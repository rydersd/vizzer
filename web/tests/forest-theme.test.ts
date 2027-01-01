/** Colours of the forest from the page's theme. Story: product-spec/stories/forest-themes.md */
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { KIND_ORDER } from "../src/views/constellation/forest/kinds";
import { contrast, fade, forestTheme, type ForestTheme, type Rgb } from "../src/views/constellation/forest/theme";

const styles = (name: string) => readFileSync(new URL(`../../src/vizzer/render/constellation/${name}.css`, import.meta.url), "utf8");
/** Every value the built-in themes set, each theme on top of the first block, as the page reads them. */
const builtIn = (() => {
  const themes = new Map<string, Map<string, string>>([["dark", new Map()]]);
  for (const [, name = "dark", rules] of (styles("tokens") + styles("forest")).matchAll(/^:root(?:\[data-theme="(\w+)"\])?\{([^}]*)\}/gm)) {
    const values = themes.get(name) ?? new Map(themes.get("dark"));
    for (const [, key, value] of rules!.matchAll(/(--[\w-]+):([^;]+)/g)) values.set(key!, value!.trim());
    themes.set(name, values);
  }
  return themes;
})();
const themeOf = (values: Map<string, string>) => forestTheme((name) => values.get(name) ?? "");
const withValues = (name: string, values: Record<string, string>) => themeOf(new Map([...builtIn.get(name)!, ...Object.entries(values)]));
const hex = (value: string): Rgb => [1, 3, 5].map((at) => parseInt(value.slice(at, at + 2), 16)) as Rgb;
const apart = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function hue([r, g, b]: Rgb): number {
  const high = Math.max(r, g, b), size = high - Math.min(r, g, b) || 1;
  return 60 * (high === r ? ((g - b) / size + 6) % 6 : high === g ? (b - r) / size + 2 : (r - g) / size + 4);
}
const each = (check: (theme: ForestTheme, name: string, values: Map<string, string>) => void) => builtIn.forEach((values, name) => check(themeOf(values), name, values));

test("every_built_in_theme_has_readable_ink_water_and_selection", () => {
  expect([...builtIn.keys()].sort()).toEqual(["cyber", "dark", "light", "orange", "rez", "slate"]);
  each((theme, name, values) => {
    for (const [text, behind] of [["--ink", "--bg"], ["--mut", "--bg"], ["--ink", "--panel"]] as const) {
      expect(contrast(hex(values.get(text)!), hex(values.get(behind)!)), `${name}: ${text} on ${behind}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const mark of ["ink", "water", "attention"] as const) expect(contrast(theme[mark], theme.paper), `${name}: ${mark}`).toBeGreaterThanOrEqual(3);
    // At the far end of the land too, where lines are drawn weaker.
    for (const mark of ["ink", "water"] as const) expect(contrast(fade(theme, mark, 0.1), theme.paper), `${name}: far ${mark}`).toBeGreaterThanOrEqual(3);
  });
});

test("water_is_blue_or_the_strongest_color", () => {
  each((theme, name) => {
    expect(apart(theme.water, theme.attention), `${name}: water is not the attention colour`).toBeGreaterThan(70);
    expect(apart(theme.water, theme.ink), `${name}: water is not ink`).toBeGreaterThan(60);
    if (name !== "orange") expect(Math.abs(hue(theme.water) - 205), `${name}: water is blue`).toBeLessThanOrEqual(60);
  });
  // Orange has no blue: its most saturated colour.
  expect(themeOf(builtIn.get("orange")!).water).toEqual(hex("#ff7a00"));
  // The only blue is nearly the attention colour: water takes another. With another attention colour it takes the blue.
  const blue = { "--active": "#2f8fff", "--agent-trail-1": "#3a94fa" };
  expect(withValues("orange", { ...blue, "--owner-override": "#2f8fff" }).water).toEqual(hex("#ff7a00"));
  expect(withValues("orange", blue).water).toEqual(hex("#3a94fa"));
});

test("water_too_pale_for_the_paper_is_darkened", () => {
  const pale = { "--active": "#9cc4e6", "--foundation": "#9cc4e6", "--specced": "#9cc4e6", "--ready": "#9cc4e6", "--agent-trail-1": "#9cc4e6", "--agent-trail-5": "#9cc4e6" };
  const { water, paper } = withValues("light", pale);
  expect(contrast(water, paper)).toBeGreaterThanOrEqual(3);
  expect(Math.abs(hue(water) - 205)).toBeLessThan(30);
});

test("leaves_keep_their_kind_and_lean_to_the_theme", () => {
  const own = withValues("light", { "--map-leaf-share": "0" }), full = withValues("light", { "--map-leaf-share": "1" });
  const used = [...builtIn.get("light")!].filter(([key]) => /^--(ready|foundation|parked|shipped|specced|active|conflict|agent-trail-\d)$/.test(key)).map(([, value]) => value);
  expect(own.leaves.ginkgo[0]).toEqual(hex("#d9a900"));
  for (const kind of new Set(KIND_ORDER)) {
    expect(used.map(hex), `${kind} at full share is a theme colour`).toContainEqual(full.leaves[kind][0]);
    expect(new Set(own.leaves[kind].map(String)).size, `${kind} has three shades`).toBe(3);
  }
  expect(new Set(Object.values(own.leaves).map(([first]) => String(first))).size).toBe(7);
  // Kinds avoid a colour another one took. Without that only four would differ here.
  expect(new Set(Object.values(full.leaves).map(([first]) => String(first))).size).toBeGreaterThanOrEqual(6);
});

test("a_theme_without_usable_colors_falls_back_to_ink", () => {
  const grey = Object.fromEntries([...builtIn.get("light")!.keys()].filter((key) => /^--(ready|foundation|parked|shipped|specced|active|conflict|agent-trail-\d)$/.test(key)).map((key, i) => [key, ["#777777", "#333333", "#872c7c", "oops"][i % 4]!]));
  const theme = withValues("light", grey);
  expect(theme.water).toEqual(theme.ink);
  for (const shades of Object.values(theme.leaves)) expect(shades).toEqual([theme.ink, theme.ink, theme.ink]);
});

test("private_values_override_and_missing_ones_use_the_built_in", () => {
  expect(withValues("light", {})).toMatchObject({ roughness: 0.5, leafShare: 0.7 });
  expect(withValues("light", { "--map-line-roughness": "0.9", "--map-leaf-share": ".2" })).toMatchObject({ roughness: 0.9, leafShare: 0.2 });
  expect(withValues("light", { "--map-line-roughness": "7", "--map-leaf-share": "-1" })).toMatchObject({ roughness: 1, leafShare: 0 });
  expect(withValues("light", { "--map-line-roughness": "rough", "--map-leaf-share": "" })).toMatchObject({ roughness: 0.5, leafShare: 0.7 });
  expect(themeOf(builtIn.get("cyber")!)).toMatchObject({ roughness: 0, leafShare: 1 });
});
