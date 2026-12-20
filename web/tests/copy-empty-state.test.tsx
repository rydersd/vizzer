/** Interface-copy table: an empty catalog or an empty filter result says so. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { CopyView } from "../src/views/copy/copy";

test("empty_catalog_shows_a_message_instead_of_a_blank_table", () => {
  const html = renderToStaticMarkup(<CopyView available entries={[]} stories={{}} reason="" />);
  expect(html).toContain("No interface copy in this catalog");
});
