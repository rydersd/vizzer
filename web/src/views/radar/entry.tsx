import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./radar.css";
import { RadarView, type RadarProps } from "./radar";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");
if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("radar view requires #vizzer-root and #vizzer-props");
}
const props = JSON.parse(propsElement.textContent) as RadarProps;
const root = createRoot(rootElement);
flushSync(() => root.render(<RadarView {...props} />));
