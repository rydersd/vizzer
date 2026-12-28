import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import "../../../../src/vizzer/render/constellation/tokens.css";
import "../../styles/theme.css";
import "./copy.css";
import { startAppearance } from "../constellation/engine/appearance.js";
import { CopyView, type CopyProps } from "./copy";
import { receiveThemes } from "./themes";

const rootElement = document.getElementById("vizzer-root");
const propsElement = document.getElementById("vizzer-props");

if (rootElement === null || propsElement?.textContent == null) {
  throw new Error("copy view requires #vizzer-root and #vizzer-props");
}

const props = JSON.parse(propsElement.textContent) as CopyProps;
receiveThemes();
startAppearance(() => {});
const root = createRoot(rootElement);
flushSync(() => root.render(<CopyView {...props} />));
