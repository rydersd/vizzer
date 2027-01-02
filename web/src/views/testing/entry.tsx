import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./testing.css";
import { TestingView, type TestingProps } from "./testing";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");
if (!rootElement || propsElement?.textContent == null) {
  throw new Error("testing view requires #vizzer-root and #vizzer-props");
}
const props = JSON.parse(propsElement.textContent) as TestingProps;
const root = createRoot(rootElement);
flushSync(() => root.render(<TestingView {...props} />));
