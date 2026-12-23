/** Developer Flow migration behaviour acceptance. */
import { statSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import ELK from "elkjs/lib/elk.bundled.js";
// @ts-expect-error: ELK publishes no types for its in-page worker.
import { Worker as PageWorker } from "elkjs/lib/elk-worker.min.js";
import { expect, test } from "vitest";

import {
  AnnotationPanel,
  Dossier,
} from "../src/views/developer-flow/main.jsx";
import {
  annotationHistory,
  annotationHistoryReducer,
} from "../src/views/developer-flow/annotation_history.mjs";
import { developerFlowSvg } from "../src/views/developer-flow/export_svg.mjs";
import {
  buildElkGraph,
  createProjectionCache,
  projectVisible,
} from "../src/views/developer-flow/graph_projection.mjs";
import { createLayoutCache, createLayoutEpoch } from "../src/views/developer-flow/layout_cache.mjs";
import { createLayoutEngine } from "../src/views/developer-flow/layout_engine.mjs";
import {
  developerQueryUrl,
  latestOnly,
  shareGuardStatus,
  viewMutationRequest,
} from "../src/views/developer-flow/request_contract.mjs";
import { normalizeViewDocuments } from "../src/views/developer-flow/view_document.mjs";
import {
  decodeViewState,
  encodeViewState,
  normalizeViewState,
} from "../src/views/developer-flow/view_state.mjs";

const provenance = { kind: "authored", source: "fixture" };
const detail = {
  schema: "vizzer-object-detail/v1",
  sections: {},
  relationships: { dependsOn: [], typed: [] },
};

test("sections_empty_states_and_links_are_visible", () => {
  const started = performance.now();
  const entity = {
    id: "service:query",
    entityType: "object",
    kind: "service",
    title: "Query service",
    status: "ready",
    summary: "Answers bounded searches.",
    details: { owner: "Search team" },
    provenance,
    detail,
  };
  const dossier = renderToStaticMarkup(
    <Dossier entity={entity} onClose={() => {}} onFocusEntity={() => {}} focused={false} annotations={[]} />,
  );
  const annotations = renderToStaticMarkup(
    <AnnotationPanel
      open
      notes=""
      onNotes={() => {}}
      annotations={[]}
      selectedId=""
      onSelect={() => {}}
      onUpdate={() => {}}
      onDelete={() => {}}
      onClear={() => {}}
      onClose={() => {}}
    />,
  );
  const populated = renderToStaticMarkup(
    <AnnotationPanel
      open
      notes="Review the query route"
      onNotes={() => {}}
      annotations={[{ id: "note-1", kind: "note", color: "yellow", x: 2, y: 4, text: "Check query", objectId: "service:query" }]}
      selectedId="note-1"
      onSelect={() => {}}
      onUpdate={() => {}}
      onDelete={() => {}}
      onClear={() => {}}
      onClose={() => {}}
    />,
  );

  expect(dossier).toContain("Review steps");
  expect(dossier).toContain("No review steps available for this object.");
  expect(dossier).toContain("Acceptance");
  expect(dossier).toContain("No acceptance criteria available for this object.");
  expect(dossier).toContain("Definition of done");
  expect(dossier).toContain("No Definition of Done available for this object.");
  expect(dossier).toContain("Core details");
  expect(dossier).toContain("Relationships");
  expect(dossier).toContain("No saved-view notes are attached to this object.");
  expect(dossier).toContain('href="constellation.html#story/service%3Aquery"');
  expect(annotations).toContain("Notes &amp; annotations");
  expect(annotations).toContain("No notes or sketches on this view.");
  expect(populated).toContain("Review the query route");
  expect(populated).toContain("Check query");
  expect(populated).toContain("Delete note");
  expect(populated).toContain("Clear all");
  expect(performance.now() - started).toBeLessThan(60);
});

test("filters_scope_toggles_and_annotations_drive_visible_state", () => {
  const started = performance.now();
  const data = {
    groups: [
      { id: "group:search", title: "Search", kind: "capability", parentId: null, provenance },
      { id: "group:export", title: "Export", kind: "capability", parentId: null, provenance },
    ],
    objects: [
      { id: "service:query", kind: "service", title: "Query service", summary: "Searches", status: "ready", statusRole: "ready", groupId: "group:search", provenance, detail },
      { id: "task:index", kind: "task", title: "Build index", summary: "Indexes", status: "building", statusRole: "active", groupId: "group:search", provenance, detail },
      { id: "service:export", kind: "service", title: "Export service", summary: "Exports", status: "shipped", statusRole: "shipped", groupId: "group:export", provenance, detail },
    ],
    relations: [
      { id: "query-needs-index", source: "service:query", target: "task:index", kind: "depends-on" },
      { id: "export-needs-query", source: "service:export", target: "service:query", kind: "depends-on" },
    ],
    summaries: [],
    limits: { materializationCap: 100, boundaryMaterializationCap: 100, sourceObjectCount: 3 },
  };
  const visible = projectVisible(data, {
    query: "query",
    kind: "service",
    status: "ready",
    group: "group:search",
    relationKinds: ["depends-on"],
    focusGroupId: null,
    focusObjectId: null,
  }, new Set(), null);
  expect(visible.objects.map((object: { id: string }) => object.id)).toEqual(["service:query"]);

  const defaults = { query: "", kind: "", status: "", group: "", relationKinds: [], focusGroupId: null, focusObjectId: null };
  expect(projectVisible(data, { ...defaults, kind: "task" }, new Set(), null).objects.map((object: { id: string }) => object.id)).toEqual(["task:index"]);
  expect(projectVisible(data, { ...defaults, status: "shipped" }, new Set(), null).objects.map((object: { id: string }) => object.id)).toEqual(["service:export"]);
  expect(projectVisible(data, { ...defaults, group: "group:export" }, new Set(), null).objects.map((object: { id: string }) => object.id)).toEqual(["service:export"]);
  expect(projectVisible(data, { ...defaults, focusObjectId: "service:query" }, new Set(), null).objects.map((object: { id: string }) => object.id).sort()).toEqual(["service:export", "service:query", "task:index"]);
  expect(projectVisible(data, defaults, new Set(["group:search"]), null).objects.map((object: { id: string }) => object.id)).toEqual(["service:export"]);

  const projected = projectVisible(data, defaults, new Set(), null);
  expect(buildElkGraph(projected, new Set(), new Set(), "RIGHT").layoutOptions["elk.direction"]).toBe("RIGHT");
  expect(buildElkGraph(projected, new Set(), new Set(), "DOWN").layoutOptions["elk.direction"]).toBe("DOWN");

  const normalized = normalizeViewState({
    scope: "group",
    id: "group:search",
    direction: "DOWN",
    selectedId: "service:query",
    filters: { query: "query", kind: "service", status: "ready", group: "group:search", relationKinds: ["depends-on"] },
  });
  expect(decodeViewState(encodeViewState(normalized))).toEqual(normalized);

  let history = annotationHistory([]);
  history = annotationHistoryReducer(history, { type: "commit", value: [{ id: "note-1", kind: "note", text: "Check query" }] });
  history = annotationHistoryReducer(history, { type: "commit", value: [...history.present, { id: "stroke-1", kind: "stroke", points: [[0, 0], [4, 4]] }] });
  const undone = annotationHistoryReducer(history, { type: "undo" });
  expect(undone.present.map((item: { id: string }) => item.id)).toEqual(["note-1"]);
  expect(annotationHistoryReducer(undone, { type: "redo" }).present).toHaveLength(2);
  expect(annotationHistoryReducer(undone, { type: "reset", value: [] }).present).toEqual([]);
  expect(performance.now() - started).toBeLessThan(60);
});

test("filter_query_runs_projection_once_when_the_deferred_value_settles", () => {
  const data = { id: "graph" };
  const collapsed = new Set<string>();
  const filters = {
    query: "",
    kind: "",
    status: "",
    group: "",
    relationKinds: [],
  };
  let projectionCount = 0;
  const project = createProjectionCache((...args: unknown[]) => ({
    args,
    projection: ++projectionCount,
  }));

  const initial = project(data, filters, "", null, null, collapsed, null);
  const urgentRender = project(
    data,
    { ...filters, query: "query" },
    "",
    null,
    null,
    collapsed,
    null,
  );
  const settledRender = project(
    data,
    { ...filters, query: "query" },
    "query",
    null,
    null,
    collapsed,
    null,
  );

  expect(urgentRender).toBe(initial);
  expect(settledRender).not.toBe(initial);
  expect(projectionCount).toBe(2);
});

test("a_stale_layout_never_replaces_a_newer_one", () => {
  const epoch = createLayoutEpoch();
  const older = epoch.next();
  const newer = epoch.next();
  const committed: string[] = [];
  const commit = (request: number, result: string) => {
    if (epoch.isCurrent(request)) committed.push(result);
  };

  commit(newer, "query");
  commit(older, "all objects");

  expect(committed).toEqual(["query"]);
});

test("clearing_the_filter_restores_the_original_layout", () => {
  const graphFor = (ids: string[]) => ({
    id: "developer-root",
    children: ids.map((id) => ({ id, width: 320, height: 138 })),
    edges: [],
    layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT" },
  });
  const cache = createLayoutCache(2);
  let layoutRuns = 0;
  const layoutFor = (graph: ReturnType<typeof graphFor>) => {
    const cached = cache.get(graph);
    if (cached) return cached;
    layoutRuns += 1;
    const layout = { positions: graph.children.map((node, index) => ({
      id: node.id, x: layoutRuns * 100 + index, y: index,
    })) };
    return cache.set(graph, layout);
  };

  const original = layoutFor(graphFor(["service:query", "service:export"]));
  const filtered = layoutFor(graphFor(["service:query"]));
  const restored = layoutFor(graphFor(["service:query", "service:export"]));

  expect(filtered).not.toBe(original);
  expect(restored).toBe(original);
  expect(restored.positions).toEqual(original.positions);
  expect(layoutRuns).toBe(2);
});

test("a superseded request never reports its failure over a newer result", async () => {
  const sequence = { current: 0 };
  let failOlder!: (error: Error) => void;
  const older = latestOnly(sequence, () => new Promise((_, reject) => { failOlder = reject; }));
  const newer = latestOnly(sequence, async () => "newer");
  expect(await newer).toBe("newer");
  failOlder(new Error("too late"));
  expect(await older).toBeNull();
  await expect(latestOnly(sequence, async () => { throw new Error("current"); })).rejects.toThrow("current");
});

test.each([
  ["throws", () => { throw new Error("SecurityError"); }],
  ["fails later", () => {
    const worker = Object.assign(new EventTarget(), { postMessage: () => {}, terminate: () => {} });
    setTimeout(() => worker.dispatchEvent(new Event("error")), 5);
    return worker;
  }],
])("layout still runs on the page when the worker %s", async (_, background) => {
  let started = 0;
  const onPage = () => { started += 1; return new PageWorker(); };
  const engine = createLayoutEngine({ background, onPage });
  const graph = { id: "root", children: [{ id: "a", width: 10, height: 10 }], edges: [] };
  const [first, second] = await Promise.all([engine.layout(graph), engine.layout(graph)]);
  expect(first.children[0].x).toBeTypeOf("number");
  expect(second.children[0].id).toBe("a");
  expect(started).toBe(1);
});

test("the layout cache keeps recent results and drops the oldest", () => {
  const cache = createLayoutCache(2);
  const graph = (id: string) => ({ id: "developer-root", children: [{ id, width: 1, height: 1 }], edges: [] });
  cache.set(graph("one"), { name: "one" });
  cache.set(graph("two"), { name: "two" });
  cache.get(graph("one"));
  cache.set(graph("three"), { name: "three" });
  expect(cache.get(graph("two"))).toBeNull();
  expect(cache.get(graph("one"))).toEqual({ name: "one" });
});

test("filtered_groups_never_overlap", async () => {
  const data = {
    groups: [
      { id: "group:search", title: "Search", kind: "capability", parentId: null, provenance },
      { id: "group:export", title: "Export", kind: "capability", parentId: null, provenance },
    ],
    objects: [
      { id: "service:query", kind: "service", title: "Query service", summary: "Searches", status: "ready", statusRole: "ready", groupId: "group:search", provenance, detail },
      { id: "service:export", kind: "service", title: "Export service", summary: "Exports", status: "shipped", statusRole: "shipped", groupId: "group:export", provenance, detail },
    ],
    relations: [{ id: "export-needs-query", source: "service:export", target: "service:query", kind: "depends-on" }],
    summaries: [],
    limits: { materializationCap: 100, boundaryMaterializationCap: 100, sourceObjectCount: 2 },
  };
  const filtered = projectVisible(data, {
    query: "service", kind: "", status: "", group: "", relationKinds: [], focusGroupId: null, focusObjectId: null,
  }, new Set(), null);
  const layout = await new ELK().layout(buildElkGraph(filtered, new Set(), new Set(), "RIGHT"));
  const groups = (layout.children || []).filter((entry) => entry.vizzerType === "group");

  for (let index = 0; index < groups.length; index += 1) {
    for (let other = index + 1; other < groups.length; other += 1) {
      const left = groups[index], right = groups[other];
      const overlaps = left.x < right.x + right.width && right.x < left.x + left.width
        && left.y < right.y + right.height && right.y < left.y + left.height;
      expect(overlaps).toBe(false);
    }
  }
});

test("saved_views_live_requests_and_share_guards_preserve_legacy_contract", () => {
  const started = performance.now();
  const view = { schema: 1, id: "view-1", name: "Review", view: normalizeViewState({}), notes: "", annotations: [], annotationsVisible: true };
  expect(viewMutationRequest("upsert", 7, view, "csrf-token")).toEqual({
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": "csrf-token" },
    body: JSON.stringify({ action: "upsert", expectedRevision: 7, view }),
  });
  expect(viewMutationRequest("delete", 8, "view-1", "csrf-token")).toEqual({
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Vizzer-CSRF": "csrf-token" },
    body: JSON.stringify({ action: "delete", expectedRevision: 8, id: "view-1" }),
  });
  expect(developerQueryUrl("/api/developer-flow", { kind: "group", id: "group:search" }, {
    query: "query", kind: "service", status: "ready", relationKinds: ["depends-on", "consumes"],
  }, 300)).toBe("/api/developer-flow?scope=group&limit=300&id=group%3Asearch&q=query&kind=service&status=ready&relation=depends-on&relation=consumes");

  expect(shareGuardStatus({ notes: "note", annotations: [], viewService: false, activeViewId: "", viewIsDirty: false }))
    .toBe("Serve Vizzer and save this view before sharing its notes or sketches");
  expect(shareGuardStatus({ notes: "note", annotations: [], viewService: true, activeViewId: "", viewIsDirty: false }))
    .toBe("Save the view before sharing its notes or sketches");
  expect(shareGuardStatus({ notes: "", annotations: [], viewService: true, activeViewId: "view-1", viewIsDirty: true }))
    .toBe("Save the latest view changes before sharing");
  expect(shareGuardStatus({ notes: "", annotations: [], viewService: true, activeViewId: "view-1", viewIsDirty: false })).toBe("");

  const documents = normalizeViewDocuments([{ ...view, notes: "Decision", annotations: [
    { id: "note-1", kind: "note", color: "yellow", x: 2, y: 4, text: "Check query" },
    { id: "stroke-1", kind: "stroke", color: "pink", width: 4, points: [[0, 0], [4, 4]] },
  ] }]);
  expect(documents[0]).toMatchObject({ id: "view-1", notes: "Decision", annotationsVisible: true });
  expect(documents[0].annotations).toHaveLength(2);

  const svg = developerFlowSvg({
    title: "Review",
    nodes: [{ id: "service:query", type: "objectCard", position: { x: 0, y: 0 }, style: { width: 180, height: 120 }, data: { title: "Query service", kind: "service", status: "ready", statusRole: "ready" } }],
    annotations: documents[0].annotations,
    includeAnnotations: true,
    exportedAt: "2026-12-21T00:00:00Z",
  });
  expect(svg).toContain("vizzer-developer-flow-svg/v1");
  expect(svg).toContain("Check query");
  expect(developerFlowSvg({ nodes: [], annotations: documents[0].annotations, includeAnnotations: false })).not.toContain("Check query");
  expect(performance.now() - started).toBeLessThan(60);
});

test("the page stays within a tenth of the one it replaced", () => {
  const replaced = 1_884_032 + 39_721; // app.js and app.css on main, 2026-12-23
  const size = ["js", "css"].reduce((total, kind) => total + statSync(
    new URL(`../../src/vizzer/render/web/developer-flow.${kind}`, import.meta.url)).size, 0);
  expect(size).toBeLessThanOrEqual(replaced * 1.1);
});
