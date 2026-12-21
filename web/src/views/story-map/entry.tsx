import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./story-map.css";
import { StoryMapView, type StoryMapProps } from "./story-map";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");

if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("story-map view requires #vizzer-root and #vizzer-props");
}

const props = JSON.parse(propsElement.textContent) as StoryMapProps;
const root = createRoot(rootElement);
flushSync(() => root.render(<StoryMapView {...props} />));
