/**
 * The map's drawing layers. React owns the elements; the engine (engine/canvas.js,
 * engine/attention.js) draws on them itself, because the map redraws every frame.
 * Rendered once: nothing here changes, so React never touches what was drawn.
 */
export function MapStage() {
  return (
    <>
      <canvas id="bgcv" aria-hidden="true" />
      <div id="attention" aria-hidden="true" />
      <canvas id="cv" role="application" tabIndex={0} aria-label="Interactive Vizzer story constellation" />
    </>
  );
}
