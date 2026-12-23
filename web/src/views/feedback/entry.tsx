import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./feedback.css";
import { FeedbackView, type FeedbackProps } from "./feedback";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");

if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("feedback view requires #vizzer-root and #vizzer-props");
}

const props = JSON.parse(propsElement.textContent) as FeedbackProps;
const root = createRoot(rootElement);
flushSync(() => root.render(<FeedbackView {...props} />));
