/** React-owned constellation view contracts: ordering, escaping, and empty evidence. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import type { Node, Snapshot, ViewActions } from "../src/views/constellation/model";
import { journeyRouteFromHash, resolveJourneyRoute } from "../src/views/constellation/journeys";
import { ConstellationActions } from "../src/views/constellation/parts";
import {
  compareModified,
  dependencyOrder,
  roadmapQueryFromHash,
  setRoadmapQuery,
} from "../src/views/constellation/roadmap-query";
import { reviewVerdict } from "../src/views/constellation/review-store";
import { ConstellationView } from "../src/views/constellation/views";

const actions: ViewActions = {
  openNode() {},
  filterLifecycle() {},
  filterQuestions() {},
  async openGroup() { return false; },
};
const nodes: Node[] = [
  { id: "a", t: "Alpha", g: "building", r: "R1", role: "delivery", pr: 2, ts: 10 },
  { id: "b", t: "Beta", g: "shipped", r: "R1", role: "delivery", pr: 1, ts: 20 },
  { id: "c", t: "Gamma", g: "specced", r: "R2", role: "delivery", pr: 3, ts: 5 },
];

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
  return {
    entries: nodes.map((node, index) => ({ node, index })),
    data: { nodes, groups: [{ id: "cap", title: "Capability", kind: "capability" }], edges: [] },
    rels: ["R1", "R2"],
    relLabels: { R1: "v1", R2: "v2" },
    glab: { specced: "Specced", building: "Building", shipped: "Shipped" },
    roleLabels: { delivery: "Delivery" },
    searchActive: false,
    allFiltered: false,
    served: false,
    isFoundational: () => false,
    ...overrides,
  };
}

function page(name: string, value = snapshot()) {
  return renderToStaticMarkup(
    <ConstellationActions actions={actions}>
      <ConstellationView name={name} snapshot={value} />
    </ConstellationActions>,
  );
}

test("dependency ordering puts foundation before middle before consumer", () => {
  const chain: Node[] = [
    { id: "consumer", t: "Consumer" },
    { id: "foundation", t: "Foundation" },
    { id: "middle", t: "Middle" },
  ];
  expect(dependencyOrder([0, 1, 2], chain, [[1, 2], [2, 0]])).toEqual([1, 2, 0]);
});

test("dependency cycles retain a deterministic fallback order", () => {
  expect(dependencyOrder([0, 1, 2], nodes, [[0, 1], [1, 0]])).toEqual([2, 0, 1]);
});

test("modified ordering uses evidence timestamps then stable IDs", () => {
  expect(compareModified({ node: nodes[0], index: 0 }, { node: nodes[1], index: 1 })).toBeGreaterThan(0);
  expect(compareModified(
    { node: { ...nodes[0], ts: 10, id: "a" }, index: 0 },
    { node: { ...nodes[2], ts: 10, id: "c" }, index: 2 },
  )).toBeLessThan(0);
});

test("hostile titles are text, never executable markup", () => {
  const hostile = { ...nodes[0], t: '<img src=x onerror="boom">' };
  const html = page("features", snapshot({ entries: [{ node: hostile, index: 0 }], data: { nodes: [hostile] } }));
  expect(html).toContain("&lt;img src=x onerror=&quot;boom&quot;&gt;");
  expect(html).not.toContain("<img src=x");
});

test("journey addresses fall back for unknown plan, step, and mode", () => {
  const plans = [{
    id: "first", title: "First", goal: "Finish", steps: [{
      id: "start", action: "Start", task: "Build", outcome: "Done", checks: [],
    }],
  }];
  const route = journeyRouteFromHash("#journeys?plan=missing&step=else&mode=surprise");
  expect(resolveJourneyRoute(plans, route)).toMatchObject({ plan: plans[0], step: plans[0].steps[0], mode: "user" });
});

test("review verdict gives failure, block, and skip their established priority", () => {
  expect(reviewVerdict(["pass", "skipped", "blocked", "fail"])).toBe("fail");
  expect(reviewVerdict(["pass", "skipped", "blocked"])).toBe("blocked");
  expect(reviewVerdict(["pass", "skipped"])).toBe("skipped");
  expect(reviewVerdict(["pass"])).toBe("pass");
});

test("hostile journey text is text, never executable markup", () => {
  const hostile = '<img src=x onerror="boom">';
  const html = page("journeys", snapshot({ data: { nodes, journeys: { plans: [{
    id: "route", title: hostile, goal: hostile, steps: [{
      id: "step", action: hostile, task: hostile, outcome: hostile,
      checks: [{ name: hostile, state: "missing", story: hostile }],
    }],
  }] } } }));
  expect(html).toContain("&lt;img src=x onerror=&quot;boom&quot;&gt;");
  expect(html).not.toContain("<img src=x");
});

test("an empty feature slice explains the absence", () => {
  expect(page("features", snapshot({ entries: [] }))).toContain("No features match the current filters.");
});

test("structure uses singular and plural item labels correctly", () => {
  const grouped = nodes.map((node) => ({ ...node, group: "cap" }));
  const data = { nodes: grouped, groups: [{ id: "cap", title: "Capability", kind: "capability" }] };
  expect(page("structure", snapshot({ entries: [{ node: grouped[0], index: 0 }], data }))).toContain("1 item");
  const html = page("structure", snapshot({ entries: grouped.map((node, index) => ({ node, index })), data }));
  expect(html).toContain("3 items");
  expect(html).toContain("1/3 delivery shipped");
});

test("velocity names missing persisted evidence instead of inventing metrics", () => {
  const html = page("velocity", snapshot({ data: { nodes, velocity: { window: {} } } }));
  expect(html).toContain("No persisted lifecycle, merge, build, or spend evidence yet.");
});

test("velocity presents persisted work-in-progress evidence", () => {
  const html = page("velocity", snapshot({ data: {
    nodes,
    velocity: {
      window: { days: 7, shipped: 2, prs: 1 },
      recent: {},
      wip: ["story:wip"],
      days: [],
      hosts: [],
    },
  } }));
  expect(html).toContain("<h1>Velocity</h1>");
  expect(html).toContain("1</strong><span>in flight now</span>");
  expect(html).toContain("not evidence of completion");
  expect(html).not.toContain("finished-but-uncredited");
});

test("roadmap queries accept filters but safely fall back for unknown values", () => {
  expect(roadmapQueryFromHash("#roadmap?column=R9&capability=missing&order=surprise")).toEqual({
    release: "R9", capability: "missing", order: "default",
  });
  setRoadmapQuery({ release: "R9", capability: "missing", order: "default" });
  const html = page("roadmap");
  expect(html).toContain('data-roadmap-column="R1"');
  expect(html).toContain('data-roadmap-column="R2"');
});

test("roadmap keeps its stored choice across a view render", () => {
  setRoadmapQuery({ release: "R1", capability: "", order: "default" });
  page("features");
  const html = page("roadmap");
  expect(html).toContain('data-roadmap-column="R1"');
  expect(html).not.toContain('data-roadmap-column="R2"');
});

test("roadmap lanes keep the project's own release names", () => {
  setRoadmapQuery({ release: "", capability: "", order: "default" });
  const html = page("roadmap", snapshot({ rels: ["Release 1", "R?"], relLabels: { "Release 1": "Release 1", "R?": "v?" } }));
  expect(html).toContain("<h2>Release 1 · 0</h2>");
  expect(html).toContain('<option value="Release 1">Release 1</option>');
  expect(html).toContain("<h2>v? · 3</h2>");
});

test("an empty release is displayed as unversioned", () => {
  setRoadmapQuery({ release: "", capability: "", order: "default" });
  const unversioned = { ...nodes[0], r: "" };
  const html = page("roadmap", snapshot({
    entries: [{ node: unversioned, index: 0 }],
    data: { nodes: [unversioned], groups: [], edges: [] },
    rels: ["R?"],
    relLabels: { "R?": "v?" },
  }));
  expect(html).toContain("unversioned");
});

test("a ledger row names its story and empty checkpoint", () => {
  const html = page("ledgers", snapshot({ data: {
    nodes,
    work: [{ n: 0, agent: "Ada", state: "active", checkpoint: "", updatedAt: "2026-12-24" }],
  } }));
  expect(html).toContain('data-view-node="0"');
  expect(html).toContain("Alpha");
  expect(html).toContain("—");
});
