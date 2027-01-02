export type ChangeFit = "ok" | "gone" | "refused";
export interface StoryChange { id: string; old: string; new: string; why: string; state: ChangeFit }
export interface OpenStoryChange extends StoryChange { messageId: string }
type Span = [number, number];
export const lf = (text: string) => text.replace(/\r\n?/g, "\n");

// All spans are in the local string's UTF-16 units. The API's offsets are never needed.
export function protectedRanges(text: string): Span[] {
  const lines = [...text.matchAll(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+/g)];
  const headRanges: Span[] = [], sections: Span[] = [];
  let first = 0;
  const raw = (line: RegExpMatchArray) => line[0].replace(/[\r\n]+$/, "");
  const span = (line: RegExpMatchArray): Span => [line.index!, line.index! + line[0].length];
  if (lines.length && raw(lines[0]) === "---") {
    const end = lines.findIndex((line, i) => i > 0 && ["---", "..."].includes(raw(line)));
    first = end < 0 ? lines.length : end + 1;
    headRanges.push([0, span(lines[first - 1])[1]]);
  }
  let fence = "", section: number | null = null, head = true;
  for (const line of lines.slice(first)) {
    const value = raw(line), marker = value.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = "";
      continue;
    }
    if (marker) { fence = marker[1]; continue; }
    const heading = value.match(/^ {0,3}(#{1,2})[ \t]+(.*)$/);
    if (heading) {
      if (section !== null) { sections.push([section, line.index!]); section = null; }
      if (heading[1] === "##") {
        head = false;
        if (/^(?:origin|approval)(?![a-z0-9_])/i.test(heading[2])) section = line.index!;
      } else if (head) headRanges.push(span(line));
    }
    if (head && value.startsWith(">")) headRanges.push(span(line));
  }
  if (section !== null) sections.push([section, text.length]);
  const merged: Span[] = [];
  for (const [start, end] of headRanges) {
    const previous = merged.at(-1);
    if (previous && (start <= previous[1] || !text.slice(previous[1], start).trim())) previous[1] = Math.max(end, previous[1]);
    else merged.push([start, end]);
  }
  return [...merged, ...sections].sort((a, b) => a[0] - b[0]);
}

export function uniqueSpan(text: string, old: string): Span | null {
  const start = text.indexOf(old);
  return old && start >= 0 && text.indexOf(old, start + 1) < 0 ? [start, start + old.length] : null;
}

export function checkChange(text: string, old: string, replacement: string): ChangeFit {
  [text, old, replacement] = [text, old, replacement].map(lf);
  const span = uniqueSpan(text, old);
  if (!span || old === replacement) return "gone";
  const before = protectedRanges(text);
  if (before.some(([start, end]) => span[0] < end && start < span[1])) return "refused";
  const changed = text.slice(0, span[0]) + replacement + text.slice(span[1]);
  const protectedText = (value: string, ranges: Span[]) => ranges.map(([start, end]) => value.slice(start, end));
  return JSON.stringify(protectedText(text, before)) === JSON.stringify(protectedText(changed, protectedRanges(changed))) ? "ok" : "refused";
}

export function changeFit(text: string, change: StoryChange): ChangeFit {
  // The server also refuses overlapping proposals and changes outside the text it sent.
  return change.state === "ok" ? checkChange(text, change.old, change.new) : change.state;
}

export function applyChanges(text: string, changes: OpenStoryChange[]) {
  const accepted: OpenStoryChange[] = [];
  for (const change of changes) {
    if (changeFit(text, change) !== "ok") continue;
    const span = uniqueSpan(lf(text), lf(change.old))!;
    if (text.includes("\r")) {
      const positions = [0];
      for (let i = 0; i < text.length; i++) {
        if (text[i] === "\r" && text[i + 1] === "\n") i++;
        positions.push(i + 1);
      }
      const newline = text.match(/\r\n|\r|\n/)?.[0] || "\n";
      text = text.slice(0, positions[span[0]]) + lf(change.new).replace(/\n/g, newline) + text.slice(positions[span[1]]);
    } else text = text.slice(0, span[0]) + lf(change.new) + text.slice(span[1]);
    accepted.push(change);
  }
  return { text, accepted };
}

/** A paragraph broken over several lines of the file reads as one; lists, headings and blank lines keep their lines. */
export const unwrapped = (text: string) => /```|~~~/.test(text) ? lf(text) : lf(text).replace(/([^\n])\n(?!\n|[ \t]*(?:[-*+>|#]|\d+[.)]))[ \t]*/g, "$1 ");

const words = (text: string) => [...text.matchAll(/\p{Lu}+\p{Ll}*|\p{Ll}+|\p{N}+|\s+|./gsu)];
export function changedWords(old: string, replacement: string) {
  const a = words(old), b = words(replacement);
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && a[start][0] === b[start][0]) start++;
  while (endA > start && endB > start && a[endA - 1][0] === b[endB - 1][0]) { endA--; endB--; }
  const from = a[start]?.index ?? old.length, to = a[endA]?.index ?? old.length;
  const newFrom = b[start]?.index ?? replacement.length, newTo = b[endB]?.index ?? replacement.length;
  return { before: old.slice(0, from), removed: old.slice(from, to), added: replacement.slice(newFrom, newTo), after: old.slice(to) };
}

export interface StoryMark { key: string; start: number; end: number; added: string }
export const changeKey = (change: OpenStoryChange) => `${change.messageId}/${change.id}`;

// Align the words of the actual rendered body with those of its Markdown. This
// lets repeated words keep their own place even when list markers aren't visible.
export function storyMarks(source: string, displayed: string, changes: OpenStoryChange[], keptWords: (a: string[], b: string[]) => number[]): StoryMark[] {
  source = lf(source);
  const a = words(source), b = words(displayed);
  const kept = keptWords(a.map(word => word[0]), b.map(word => word[0]));
  const marks: StoryMark[] = [];
  for (const change of changes) {
    const span = uniqueSpan(source, lf(change.old));
    if (!span) continue;
    const diff = changedWords(lf(change.old), lf(change.new));
    const start = span[0] + diff.before.length, end = start + diff.removed.length;
    const hits = a.flatMap((word, i) => kept[i] >= 0 && word.index! < end && word.index! + word[0].length > start ? [i] : []);
    let at: number, until: number;
    if (hits.length) {
      const first = a[hits[0]], last = a[hits[hits.length - 1]];
      const shownFirst = b[kept[hits[0]]], shownLast = b[kept[hits[hits.length - 1]]];
      at = shownFirst.index! + Math.min(shownFirst[0].length, Math.max(0, start - first.index!));
      until = shownLast.index! + Math.min(shownLast[0].length, end - last.index!);
    } else {
      const next = a.findIndex((word, i) => word.index! + word[0].length > start && kept[i] >= 0);
      at = until = next < 0 ? displayed.length : b[kept[next]].index! + Math.max(0, start - a[next].index!);
      if (end > start && diff.removed.trim()) continue;
    }
    marks.push({ key: changeKey(change), start: at, end: until, added: diff.added.replace(/^([ \t]*)[-*+][ \t]+/gm, "$1• ") });
  }
  return marks;
}
