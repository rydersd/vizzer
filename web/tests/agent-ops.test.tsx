/** Agent-operations telemetry acceptance: all legacy-visible states survive migration. */
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import { AgentOpsView, type AgentOpsProps } from "../src/views/agent-ops/agent-ops";

const populated: AgentOpsProps = {
  markdown: "# Agent operations telemetry\n\n## Lanes now\n\n| Lane | State |\n|---|---|\n| `alpha` | `running` |\n\n## Model scoreboard\n\n| Model | Lanes |\n|---|---:|\n| `model-x` | 1 |\n\n## Sizing calibration\n\n| Authored estimate | Count |\n|---|---:|\n| T-shirt | 1 |\n",
};

test("shows_each_telemetry_section_and_recorded_values", () => {
  const html = renderToStaticMarkup(<AgentOpsView {...populated} />);

  expect(html).toContain("<pre");
  expect(html).toContain("## Lanes now");
  expect(html).toContain("`alpha` | `running`");
  expect(html).toContain("## Model scoreboard");
  expect(html).toContain("`model-x` | 1");
  expect(html).toContain("## Sizing calibration");
  expect(html).toContain("T-shirt | 1");
});

test("shows_legacy_empty_states_instead_of_blank_sections", () => {
  const markdown = [
    "# Agent operations telemetry",
    "",
    "## Lanes now",
    "",
    "| — | No undischarged lanes recorded | — | — |",
    "",
    "## Model scoreboard",
    "",
    "| — | 0 | 0 | 0 | 0 | 0 | — | — |",
    "",
    "## Sizing calibration",
    "",
    "| — | 0 | — | — | — |",
  ].join("\n");

  const html = renderToStaticMarkup(<AgentOpsView markdown={markdown} />);

  expect(html).toContain("No undischarged lanes recorded");
  expect(html).toContain("| — | 0 | 0 | 0 | 0 | 0 | — | — |");
  expect(html).toContain("| — | 0 | — | — | — |");
});

test("shows_ledger_unavailable_error", () => {
  const html = renderToStaticMarkup(
    <AgentOpsView markdown={"# Agent operations telemetry\n\n**Ledger unavailable:** ledger is unreadable\n"} />,
  );

  expect(html).toContain("Ledger unavailable:");
  expect(html).toContain("ledger is unreadable");
});
