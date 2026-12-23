import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "@xyflow/react/dist/style.css";
import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./app.css";
import { DeveloperFlow, ReactFlowProvider } from "./main.jsx";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");

if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("developer-flow view requires #vizzer-root and #vizzer-props");
}

const props: unknown = JSON.parse(propsElement.textContent);
const root = createRoot(rootElement);
flushSync(() => root.render(
  <ReactFlowProvider><DeveloperFlow initialData={props} /></ReactFlowProvider>,
));
