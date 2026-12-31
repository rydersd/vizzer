import type { Drawing } from "./drawings";

export interface DrawingsModel { drawings: readonly Drawing[]; current: string }

/** Constellation in the Views menu: one plain link, or a heading with a link for each drawing. */
export function DrawingsMenu({ model: { drawings, current } }: { model: DrawingsModel }) {
  const link = ({ id }: Drawing) => ({ href: `#${id}`, "data-view": id, "aria-current": id === current ? "page" as const : undefined });
  if (drawings.length < 2) return drawings.map((drawing) => <a key={drawing.id} {...link(drawing)}>Constellation</a>);
  return <div role="group" aria-labelledby="drawings-name">
    <b id="drawings-name">Constellation</b>
    {drawings.map((drawing) => <a key={drawing.id} {...link(drawing)}><span>{drawing.name}</span><small>{drawing.use}</small></a>)}
  </div>;
}

/** The menu's button. It names the drawing in use; on a narrow screen the name stands alone. */
export function ViewsButton({ model: { drawings, current } }: { model: DrawingsModel }) {
  const drawing = drawings.length < 2 ? undefined : drawings.find(({ id }) => id === current);
  return drawing ? <><span className="views-word">Views: </span>{drawing.name}</> : <>Views</>;
}
