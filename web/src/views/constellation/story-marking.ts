import { storyMarks, type OpenStoryChange } from "./story-changes";

export function clearStoryMarks(root: HTMLElement) {
  root.querySelectorAll("ins[data-story-change]").forEach(mark => mark.remove());
  root.querySelectorAll("del[data-story-change]").forEach(mark => mark.replaceWith(...mark.childNodes));
  root.normalize();
}

export function markStory(root: HTMLElement, source: string, changes: OpenStoryChange[], align: (a: string[], b: string[]) => number[]) {
  if (!changes.length) return;
  const nodes: { node: Text; start: number; end: number }[] = [];
  let displayed = "", block: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const next = node.parentElement?.closest("p,li,.mdh,pre,td,th,blockquote") || null;
    if (nodes.length && next !== block) displayed += "\n";
    block = next;
    const start = displayed.length;
    displayed += node.data;
    nodes.push({ node, start, end: displayed.length });
  }
  const marks = storyMarks(source, displayed, changes, align).sort((a, b) => b.start - a.start);
  for (const mark of marks) {
    const touched = nodes.filter(node => node.start < mark.end && mark.start < node.end);
    const last = touched.at(-1) || nodes.find(node => node.start <= mark.end && mark.end <= node.end) || nodes.find(node => node.start > mark.end);
    if (mark.added && last) {
      const ins = document.createElement("ins");
      ins.dataset.storyChange = mark.key; ins.textContent = mark.added; ins.setAttribute("aria-label", `Added text: ${mark.added}`);
      const range = document.createRange(); range.setStart(last.node, Math.max(0, Math.min(last.node.length, mark.end - last.start))); range.collapse(true); range.insertNode(ins);
    }
    for (const node of touched.reverse()) {
      const from = Math.max(0, mark.start - node.start), to = Math.min(node.node.length, mark.end - node.start);
      if (from >= to) continue;
      const range = document.createRange(); range.setStart(node.node, from); range.setEnd(node.node, to);
      const del = document.createElement("del"); del.dataset.storyChange = mark.key; del.setAttribute("aria-label", `Removed text: ${range.toString()}`);
      range.surroundContents(del);
    }
  }
}
