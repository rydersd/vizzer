import type { Page } from "@playwright/test";

/** An element's children as plain text: tags, attributes and words, not how they were made. */
export const outline = (page: Page, selector = "#viewpanel") => page.locator(selector).evaluate((root) => {
  const lines: string[] = [];
  const walk = (node: Element, depth: number) => {
    const attributes = node.getAttributeNames().filter((name) => !["style", "selected"].includes(name) && (name !== "class" || node.className !== "")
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
  return lines.join("\n");
});
