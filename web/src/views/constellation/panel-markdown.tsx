import type { MarkdownModel } from "./panel-model";
export function Markdown({ html, className, as = "div" }: MarkdownModel) {
  const raw = { dangerouslySetInnerHTML: { __html: html } };
  if (as === "section") return <section className={className} {...raw} />;
  if (as === "dd") return <dd className={className} {...raw} />;
  return <div className={className} {...raw} />;
}
