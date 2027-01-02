import type { ConstellationData, Node } from "../model";

/** A project as a forest: clusters are groves, epics are trees, stories are leaves. */

export type LeafState = "done" | "open" | "waiting";

export interface Leaf {
  /** The story's place in the page's node list. */
  index: number;
  id: string;
  title: string;
  state: LeafState;
  /** How big the story is, from 1 to 5, or null where the project has sizes and this one is missing. */
  size?: number | null;
  /** The story in the same tree that needs this one, and whose twig carries it. */
  parent: string | null;
}

export interface Tree {
  id: string;
  title: string;
  leaves: Leaf[];
}

export interface Grove {
  no: number;
  id: string;
  title: string;
  trees: Tree[];
  total: number;
  done: number;
  waiting: number;
  /** The other groves its stories need directly, by their place in the list. */
  needs: GroveNeed[];
  /** Names of clusters it needs that have no grove, because they hold no delivery story. */
  needsElsewhere: string[];
}
/** `done` when every story that is needed there is finished. */
export interface GroveNeed { grove: number; done: boolean }

export interface Forest {
  groves: Grove[];
  /** The grove with the largest share of waiting stories, or null when nothing waits. */
  barest: Grove | null;
  /** What each story needs directly, also where that has no leaf. By place in the page's node list. */
  needs: ReadonlyMap<number, readonly number[]>;
  /** The same the other way round: the stories that need it. */
  neededBy: ReadonlyMap<number, readonly number[]>;
}

const byText = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0);
const finished = (node: Node) => node.g === "shipped";
const isLeaf = (node: Node) => !node.foundation && (node.role ?? "delivery") === "delivery";

function pushTo<Key, Value>(lists: Map<Key, Value[]>, key: Key, value: Value): void {
  const list = lists.get(key);
  if (list) list.push(value);
  else lists.set(key, [value]);
}

/** The epic of a story by id, so two epics with one title stay two trees. */
function epicFinder(data: ConstellationData): (node: Node) => { id: string; title: string } | null {
  const groups = new Map((data.groups ?? []).map((group) => [group.id, group]));
  return (node) => {
    // Without an epic level the page puts a story's own group here, which is no epic.
    if (node.ek && (groups.get(node.ek)?.kind ?? "epic") === "epic") return { id: node.ek, title: node.e || groups.get(node.ek)?.title || node.ek };
    const seen = new Set<string>();
    let group = groups.get(node.group ?? "");
    while (group && !seen.has(group.id)) {
      if (group.kind === "epic") return { id: group.id, title: group.title };
      seen.add(group.id);
      group = groups.get(group.parent ?? "");
    }
    return null;
  };
}

/** Sets of stories joined by dependencies, each named after its first story. */
function joined(indexes: number[], nodes: Node[], needs: Map<number, number[]>): Map<number, string> {
  const inside = new Set(indexes);
  const head = new Map(indexes.map((index) => [index, index]));
  const find = (index: number) => {
    let top = index;
    while (head.get(top) !== top) top = head.get(top)!;
    for (let at = index; at !== top;) {
      const next = head.get(at)!;
      head.set(at, top);
      at = next;
    }
    return top;
  };
  for (const index of indexes) {
    for (const needed of needs.get(index) ?? []) {
      if (!inside.has(needed)) continue;
      const [one, two] = [find(index), find(needed)];
      if (byText(nodes[one]!.id, nodes[two]!.id) <= 0) head.set(two, one);
      else head.set(one, two);
    }
  }
  return new Map(indexes.map((index) => [index, nodes[find(index)]!.id]));
}

/**
 * Hangs each story from the first story, by id, that needs it in the same tree.
 * A dependency that would close a circle is left out here and nowhere else.
 */
function setParents(leaves: Leaf[], neededBy: Map<number, number[]>): void {
  const here = new Map(leaves.map((leaf) => [leaf.index, leaf]));
  const byId = new Map(leaves.map((leaf) => [leaf.id, leaf]));
  for (const leaf of leaves) {
    const above = (neededBy.get(leaf.index) ?? []).flatMap((index) => here.get(index) ?? []).sort((a, b) => byText(a.id, b.id));
    const closes = (candidate: Leaf) => {
      for (let at: Leaf | undefined = candidate; at; at = at.parent === null ? undefined : byId.get(at.parent)) {
        if (at === leaf) return true;
      }
      return false;
    };
    leaf.parent = above.find((candidate) => !closes(candidate))?.id ?? null;
  }
}

export function buildForest(data: ConstellationData, groveName: (cluster: string) => string): Forest {
  const { nodes } = data;
  const needs = new Map<number, number[]>();
  const neededBy = new Map<number, number[]>();
  for (const [needed, dependent] of data.edges ?? []) {
    if (needed === dependent || !nodes[needed] || !nodes[dependent]) continue;
    if (needs.get(dependent)?.includes(needed)) continue;
    pushTo(needs, dependent, needed);
    pushTo(neededBy, needed, dependent);
  }
  const state = (index: number): LeafState => {
    if (finished(nodes[index]!)) return "done";
    return (needs.get(index) ?? []).some((needed) => !finished(nodes[needed]!)) ? "waiting" : "open";
  };

  /** Finished stories are never estimated, so nothing is missing there. */
  const sizeOf = (node: Node): Pick<Leaf, "size"> => {
    if (!data.hasSizes) return {};
    const size = node.size?.state === "known" ? node.size.size : null;
    return size === null && finished(node) ? {} : { size };
  };

  const clusters = new Map<string, number[]>();
  nodes.forEach((node, index) => { if (isLeaf(node)) pushTo(clusters, node.c ?? "", index); });
  const epicOf = epicFinder(data);

  // The order of groves never depends on a status, so finishing a story moves nothing.
  const ordered = [...clusters.keys()].map((id) => ({ id, title: groveName(id) }))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || a.title.localeCompare(b.title) || byText(a.id, b.id));

  const groves = ordered.map(({ id, title }, place): Grove => {
    const members = clusters.get(id)!.sort((a, b) => byText(nodes[a]!.id, nodes[b]!.id));
    const epics = new Map(members.map((index) => [index, epicOf(nodes[index]!)]));
    const sets = joined(members.filter((index) => !epics.get(index)), nodes, needs);
    const trees = new Map<string, Tree>();
    for (const index of members) {
      const node = nodes[index]!;
      const epic = epics.get(index);
      const key = epic ? `epic ${epic.id}` : `set ${sets.get(index)}`;
      const tree = trees.get(key) ?? { id: epic?.id ?? sets.get(index)!, title: epic?.title ?? node.t, leaves: [] };
      tree.leaves.push({ index, id: node.id, title: node.t, state: state(index), ...sizeOf(node), parent: null });
      trees.set(key, tree);
    }
    for (const tree of trees.values()) setParents(tree.leaves, neededBy);
    const all = [...trees.values()].flatMap((tree) => tree.leaves);
    const count = (wanted: LeafState) => all.filter((leaf) => leaf.state === wanted).length;
    return { no: place + 1, id, title, trees: [...trees.values()], total: all.length, done: count("done"), waiting: count("waiting"), needs: [], needsElsewhere: [] };
  });
  // Work without a leaf, such as foundation work, needs things as well.
  const members = new Map<string, number[]>();
  nodes.forEach((node, index) => pushTo(members, node.c ?? "", index));
  const placeOf = new Map(groves.map(({ id }, place) => [id, place]));
  for (const grove of groves) {
    const found = new Map<string, boolean>();
    for (const needed of members.get(grove.id)!.flatMap((index) => needs.get(index) ?? [])) {
      const cluster = nodes[needed]!.c ?? "";
      if (cluster !== grove.id) found.set(cluster, (found.get(cluster) ?? true) && finished(nodes[needed]!));
    }
    grove.needs = [...found].flatMap(([cluster, done]) => (placeOf.has(cluster) ? [{ grove: placeOf.get(cluster)!, done }] : [])).sort((a, b) => a.grove - b.grove);
    grove.needsElsewhere = [...found.keys()].filter((cluster) => !placeOf.has(cluster)).map(groveName).sort(byText);
  }

  let barest: Grove | null = null;
  for (const grove of groves) {
    if (grove.waiting && (!barest || grove.waiting * barest.total > barest.waiting * grove.total)) barest = grove;
  }
  return { groves, barest, needs, neededBy };
}

const built = new WeakMap<Parameters<typeof buildForest>[0], Forest>();
/** The same forest each time the view is opened in one visit, so that its drawing can be kept. */
export function forestOf(...from: Parameters<typeof buildForest>): Forest {
  const forest = built.get(from[0]) ?? buildForest(...from);
  built.set(from[0], forest);
  return forest;
}
