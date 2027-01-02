import type { Page } from "@playwright/test";

// Renamed on purpose since the page before: the size control covers the whole app, and
// "read story" opens the story here (story-read-and-edit, text-size-everywhere).
const RENAMED = [["Sidebar text size", "Text size"], ["pixel sidebar text", "pixel text"], ["data-open-item=", "data-read-item="]];

/** An element's children as plain text: tags, attributes and words, not how they were made. */
export const outline = (page: Page, selector = "#viewpanel") => page.locator(selector).evaluate((root, renamed) => {
  const lines: string[] = [];
  const walk = (node: Element, depth: number) => {
    // New on purpose (story-sizes): the key says whether sizes are recorded, and the size buttons announce which one is on.
    // Testing page next for you adds build and target lines to both the run and the verdict form.
    if (node.matches(".filters-reset, .size-key, .reviewbuild")) return;
    const unannounced = node.matches("#chips > .chip:not([data-group])");
    const attributes = node.getAttributeNames().filter((name) => !["style", "selected"].includes(name) && !(unannounced && name === "aria-pressed") && (name !== "class" || node.className !== "")
        && (name !== "value" || !(node instanceof HTMLInputElement))).sort()
      .map((name) => `${name}=${node.getAttribute(name)}`);
    if (node instanceof HTMLElement && node.style.cssText) attributes.push(`style=${node.style.cssText}`);
    if (node instanceof HTMLOptionElement && node.selected) attributes.push("chosen");
    if (node instanceof HTMLTextAreaElement) attributes.push(`written=${node.value}`);
    lines.push(`${"  ".repeat(depth)}<${node.tagName.toLowerCase()} ${attributes.join(" ")}>`);
    let words = "";
    const flush = () => {
      const text = words.replace(/\s+/g, " ").trim();
      if (text) lines.push(`${"  ".repeat(depth + 1)}${text}`);
      words = "";
    };
    if (!(node instanceof HTMLTextAreaElement)) for (const child of node.childNodes) {
      if (child instanceof Element) { flush(); walk(child, depth + 1); } else if (child.nodeType === 3) words += child.textContent;
    }
    flush();
  };
  for (const child of root.children) walk(child, 0);
  return renamed.reduce((text, [was, now]) => text.replaceAll(was, now), lines.join("\n"));
}, RENAMED);
