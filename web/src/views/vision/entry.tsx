import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./vision.css";
import { VisionView, type VisionProps } from "./vision";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");

if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("vision view requires #vizzer-root and #vizzer-props");
}

const props = JSON.parse(propsElement.textContent) as VisionProps;
const root = createRoot(rootElement);
flushSync(() => root.render(<VisionView {...props} />));
