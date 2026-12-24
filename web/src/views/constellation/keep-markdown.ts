/**
 * A formatted editor writes the whole document back in its own style. The story is a
 * real file, so only the parts the person changed may differ from what was there.
 */
interface Unit { text: string; gap: string }

const FENCE = /^\s{0,3}(`{3,}|~{3,})/, HEADING = /^#{1,6}\s/, LIST = /^\s{0,3}(?:[-+*]|\d+[.)])\s/, QUOTE = /^\s{0,3}>/;

/** The leading `---` block, which a formatted editor would turn into a rule and a heading. */
export function splitFrontMatter(text: string): [string, string] {
  const head = text.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n)+/)?.[0] ?? "";
  return [head, text.slice(head.length)];
}

function blocks(text: string): Unit[] {
  const units: Unit[] = [];
  let lines: string[] = [], fence = "", blank = "";
  const close = (gap: string) => { if (lines.length) units.push({ text: lines.join("\n"), gap }); lines = []; };
  for (const line of text.split("\n")) {
    const mark = line.match(FENCE)?.[1];
    if (!fence && !line.trim()) { if (lines.length) close("\n"); blank += `${line}\n`; continue; }
    if (blank && units.length) units[units.length - 1].gap += blank;
    blank = "";
    const first = lines[0] ?? "";
    const starts = !fence && lines.length > 0 && (HEADING.test(line) || HEADING.test(first)
      || (LIST.test(line) && !LIST.test(first)) || (QUOTE.test(line) !== QUOTE.test(first) && !LIST.test(first)));
    if (starts) close("\n");
    if (fence) { if (mark && mark[0] === fence[0] && mark.length >= fence.length && !line.trim().slice(mark.length)) fence = ""; }
    else if (mark) fence = mark;
    lines.push(line);
  }
  close("");
  if (blank && units.length) units[units.length - 1].gap += blank.slice(0, -1);
  return units;
}

// List numbers are the editor's to renumber, so they are not words.
const words = (text: string) => text.replace(/^\s*\d+[.)]\s/gm, "").replace(/[^\p{L}\p{N}]+/gu, "");

/** For each new unit, which old unit it still is, or -1. */
function matches(before: string[], after: string[]): number[] {
  const found = new Array<number>(after.length).fill(-1);
  let start = 0, endBefore = before.length, endAfter = after.length;
  while (start < endBefore && start < endAfter && before[start] === after[start]) { found[start] = start; start++; }
  while (endBefore > start && endAfter > start && before[endBefore - 1] === after[endAfter - 1]) found[--endAfter] = --endBefore;
  const rows = endBefore - start, columns = endAfter - start;
  const length = Array.from({ length: rows + 1 }, () => new Uint32Array(columns + 1));
  for (let i = rows - 1; i >= 0; i--) for (let j = columns - 1; j >= 0; j--)
    length[i][j] = before[start + i] === after[start + j] ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
  for (let i = 0, j = 0; i < rows && j < columns;) {
    if (before[start + i] === after[start + j]) { found[start + j] = start + i; i++; j++; }
    else if (length[i + 1][j] >= length[i][j + 1]) i++; else j++;
  }
  return found;
}

/** A changed block that was reworded in place still keeps its untouched lines. */
function keepLines(original: string, normalized: string, edited: string) {
  const was = original.split("\n"), plain = normalized.split("\n"), now = edited.split("\n");
  if (was.length !== plain.length) return edited;
  const found = matches(plain, now);
  return now.map((line, index) => (found[index] < 0 ? line : was[found[index]])).join("\n");
}

/** Lines up what is new with what was there: untouched blocks, and blocks reworded in the same place. */
function origins(plain: string[], now: string[]) {
  const same = matches(plain, now), origin = [...same];
  for (let start = 0; start < now.length; start++) {
    if (same[start] >= 0) continue;
    let end = start;
    while (end < now.length && same[end] < 0) end++;
    const before = start ? same[start - 1] : -1, after = end < now.length ? same[end] : plain.length;
    if (after - before - 1 === end - start) for (let index = start; index < end; index++) origin[index] = before + 1 + index - start;
    start = end;
  }
  return { same, origin };
}

/** Returns null when the two versions cannot be lined up, so nothing may be guessed. */
export function keepUntouched(original: string, normalized: string): ((edited: string) => string) | null {
  const was = blocks(original), plain = blocks(normalized);
  if (was.length !== plain.length || was.some((unit, index) => words(unit.text) !== words(plain[index].text))) return null;
  const lead = was.length ? original.slice(0, original.indexOf(was[0].text)) : original;
  const before = plain.map((unit) => unit.text);
  return (edited) => {
    const now = blocks(edited), { same, origin } = origins(before, now.map((unit) => unit.text));
    return lead + now.map((unit, index) => {
      const old = origin[index], last = index === now.length - 1;
      const text = old < 0 ? unit.text : same[index] >= 0 ? was[old].text : keepLines(was[old].text, before[old], unit.text);
      const beside = old >= 0 && (last ? old === was.length - 1 : origin[index + 1] === old + 1);
      return text + (beside ? was[old].gap : unit.gap);
    }).join("");
  };
}
