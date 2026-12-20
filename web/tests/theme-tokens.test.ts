/**
 * React view platform token contract.
 *
 * Story: product-spec/stories/react-view-platform.md. Every palette token in
 * every named tokens.css theme must exist in every other theme and map into
 * the Tailwind/shadcn variable layer.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { SHADCN_TOKEN_MAP, THEME_NAMES } from "../src/theme-tokens";


const TOKENS_CSS = fileURLToPath(
  new URL("../../src/vizzer/render/constellation/tokens.css", import.meta.url),
);
const THEME_LAYER_CSS = fileURLToPath(
  new URL("../src/styles/theme.css", import.meta.url),
);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function declarations(block: string): Set<string> {
  return new Set(
    [...block.matchAll(/^\s*(--[a-z0-9-]+)\s*:/gim)].map((match) => match[1]),
  );
}

function themeTokens(css: string, theme: string): Set<string> {
  if (theme === "dark") {
    const roots = [...css.matchAll(/^:root\s*\{([^{}]*)\}/gm)];
    const palette = roots.find((match) => match[1].includes("--bg:"));
    return declarations(palette?.[1] ?? "");
  }

  const escaped = escapeRegex(theme);
  const blocks = [
    ...css.matchAll(
      new RegExp(`:root\\[data-theme=["']${escaped}["']\\]\\s*\\{([^{}]*)\\}`, "g"),
    ),
  ];
  return declarations(blocks.map((match) => match[1]).join("\n"));
}

test("every_theme_maps_every_token", () => {
  const css = readFileSync(TOKENS_CSS, "utf8");
  const themeLayer = readFileSync(THEME_LAYER_CSS, "utf8");
  const byTheme = new Map(
    THEME_NAMES.map((theme) => [theme, themeTokens(css, theme)] as const),
  );
  const everyToken = new Set([...byTheme.values()].flatMap((tokens) => [...tokens]));

  expect(THEME_NAMES).toContain("slate");
  expect(everyToken.size).toBeGreaterThan(0);

  for (const [theme, tokens] of byTheme) {
    expect(tokens.size, `${theme} has no palette block in tokens.css`).toBeGreaterThan(0);
    expect(
      [...everyToken].filter((token) => !tokens.has(token)),
      `${theme} is missing palette tokens`,
    ).toEqual([]);
  }

  expect(Object.keys(SHADCN_TOKEN_MAP).sort()).toEqual([...everyToken].sort());
  for (const [sourceToken, layerToken] of Object.entries(SHADCN_TOKEN_MAP)) {
    expect(sourceToken).toMatch(/^--/);
    expect(layerToken).toMatch(/^--/);
    expect(themeLayer).toMatch(
      new RegExp(
        `${escapeRegex(layerToken)}\\s*:\\s*var\\(\\s*${escapeRegex(sourceToken)}\\s*\\)\\s*;`,
      ),
    );
  }
});
