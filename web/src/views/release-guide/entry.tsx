import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./release-guide.css";
import { ReleaseGuideView, type ReleaseGuideProps } from "./release-guide";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");

if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("release-guide view requires #vizzer-root and #vizzer-props");
}

const props = JSON.parse(propsElement.textContent) as ReleaseGuideProps;
const root = createRoot(rootElement);
flushSync(() => root.render(<ReleaseGuideView {...props} />));
