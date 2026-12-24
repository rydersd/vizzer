import type { MarkdownModel } from "./panel-model";

export function Markdown({ html, className, as = "div" }: MarkdownModel) {
  const raw = { dangerouslySetInnerHTML: { __html: html } };
  return as === "section" ? <section className={className} {...raw} /> : <div className={className} {...raw} />;
}
