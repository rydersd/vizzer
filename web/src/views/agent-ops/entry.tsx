import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./agent-ops.css";
import { AgentOpsView, type AgentOpsProps } from "./agent-ops";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");

if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("agent-ops view requires #vizzer-root and #vizzer-props");
}

const props = JSON.parse(propsElement.textContent) as AgentOpsProps;
const root = createRoot(rootElement);
flushSync(() => root.render(<AgentOpsView {...props} />));
