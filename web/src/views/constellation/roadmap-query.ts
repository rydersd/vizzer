import type { Group, Node, ViewEntry } from "./model";

export interface RoadmapQuery {
  release: string;
  capability: string;
  order: "default" | "dependency" | "modified";
}

type Listener = () => void;

export function roadmapQueryFromHash(hash: string): RoadmapQuery {
  const raw = hash.replace(/^#/, "");
  const search = raw.includes("?") ? raw.slice(raw.indexOf("?") + 1) : "";
  const values: Record<string, string> = {};

  for (const pair of search.split("&")) {
    if (!pair) continue;
    const [key, value = ""] = pair.split("=", 2);
    try {
      values[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, " "));
    } catch {
      // A malformed query is ignored, as it was in the legacy page.
    }
  }

  return {
    release: values.column || "",
    capability: values.capability || "",
    order: values.order === "dependency" || values.order === "modified"
      ? values.order
      : "default",
  };
}

const initialHash = typeof location === "undefined" ? "" : location.hash;
// Read once, then kept while other views are open.
let storedQuery = roadmapQueryFromHash(initialHash);
const listeners = new Set<Listener>();

export function roadmapQuery() {
  return storedQuery;
}

export function subscribeRoadmapQuery(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish() {
  for (const listener of listeners) listener();
}

function writeRoadmapQuery(query: RoadmapQuery) {
  const pairs: string[] = [];
  if (query.release) pairs.push(`column=${encodeURIComponent(query.release)}`);
  if (query.capability) pairs.push(`capability=${encodeURIComponent(query.capability)}`);
  if (query.order !== "default") pairs.push(`order=${encodeURIComponent(query.order)}`);

  if (typeof history !== "undefined" && typeof history.replaceState === "function") {
    history.replaceState(null, "", `#roadmap${pairs.length ? `?${pairs.join("&")}` : ""}`);
  }
}

export function setRoadmapQuery(query: RoadmapQuery) {
  storedQuery = query;
  writeRoadmapQuery(query);
  publish();
}

export function rootGroupId(groupId: string | undefined, groups: Group[]) {
  const byId = new Map(groups.map((group) => [group.id, group]));
  let current = groupId || "";
  let last = "";
  let guard = 0;

  while (current && byId.has(current) && guard++ < 100) {
    last = current;
    const group = byId.get(current);
    current = group?.parent || group?.parentId || "";
  }

  return last;
}

export function dependencyOrder(
  indexes: number[],
  nodes: Node[],
  edges: [number, number][] = [],
) {
  const visible = new Set(indexes);
  const outgoing = new Map<number, number[]>();
  const indegree = new Map(indexes.map((index) => [index, 0]));

  for (const [prerequisite, dependent] of edges) {
    if (!visible.has(prerequisite) || !visible.has(dependent)) continue;
    const targets = outgoing.get(prerequisite) || [];
    targets.push(dependent);
    outgoing.set(prerequisite, targets);
    indegree.set(dependent, (indegree.get(dependent) || 0) + 1);
  }

  const byId = (left: number, right: number) =>
    String(nodes[left]?.id || left).localeCompare(String(nodes[right]?.id || right));
  const ready = indexes.filter((index) => indegree.get(index) === 0).sort(byId);
  const ordered: number[] = [];

  while (ready.length) {
    const index = ready.shift()!;
    ordered.push(index);

    for (const dependent of (outgoing.get(index) || []).sort(byId)) {
      indegree.set(dependent, indegree.get(dependent)! - 1);
      if (indegree.get(dependent) === 0) {
        ready.push(dependent);
        ready.sort(byId);
      }
    }
  }

  const emitted = new Set(ordered);
  return ordered.concat(indexes.filter((index) => !emitted.has(index)).sort(byId));
}

export function compareModified(left: ViewEntry, right: ViewEntry) {
  return (right.node.ts || 0) - (left.node.ts || 0)
    || String(left.node.id).localeCompare(String(right.node.id));
}
