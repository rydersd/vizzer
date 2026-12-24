import { Fragment } from "react";

import type { JourneyCheck, JourneyPlan, JourneyStep, Node, Snapshot } from "./model";
import { useViewActions } from "./parts";

type JourneyMode = "user" | "task" | "gaps";

interface JourneyRoute {
  plan: string;
  step: string;
  mode: JourneyMode;
}

function journeyHref(plan: JourneyPlan, step: JourneyStep, mode: JourneyMode = "user") {
  return `#journeys?plan=${plan.id}&step=${step.id}&mode=${mode}`;
}

export function journeyRouteFromHash(hash: string): JourneyRoute {
  const params = new Map<string, string>();
  for (const pair of hash.split("?").slice(1).join("?").split("&")) {
    const [key, value = ""] = pair.split("=");
    if (key !== undefined) params.set(key, value);
  }
  const mode = params.get("mode");
  return {
    plan: params.get("plan") || "",
    step: params.get("step") || "",
    mode: mode === "task" || mode === "gaps" ? mode : "user",
  };
}

export function resolveJourneyRoute(plans: JourneyPlan[], route: JourneyRoute) {
  const plan = plans.find((item) => item.id === route.plan) || plans[0];
  const step = plan.steps.find((item) => item.id === route.step) || plan.steps[0];
  return { plan, step, mode: route.mode };
}

function gaps(step: JourneyStep) {
  return step.checks.filter((check) => check.state !== "covered");
}

function JourneyCheckRow({
  check,
  step,
  technical,
  visibleNodes,
  plans,
  nodes,
}: {
  check: JourneyCheck;
  step: JourneyStep;
  technical: boolean;
  visibleNodes: Set<number>;
  plans: JourneyPlan[];
  nodes: Node[];
}) {
  const { openNode } = useViewActions();
  const source = typeof check.node === "number" && nodes[check.node]
    ? { index: check.node, node: nodes[check.node] }
    : undefined;
  const labels: Record<JourneyCheck["state"], string> = {
    missing: "Story not found",
    unverified: "Needs proof",
    pending: "Not shipped",
    covered: "Covered",
  };
  const uses = technical && source
    ? journeyUses(source.index, step, plans)
    : [];
  const filterNote = source && !visibleNodes.has(source.index) ? " · Outside filters" : "";

  return <li className="jm-check" data-state={check.state}><div>
    <span className="jm-status">{labels[check.state]}</span><b>{check.name}</b>
    {technical && check.evidence ? <p>{check.evidence}</p> : null}
    {check.verify ? <p className="jm-test"><strong>Verify</strong> {check.verify}</p> : null}
    {uses.length ? <div className="jm-also">Also used in {uses.map((use, index) => <Fragment key={use.href}>
      {index ? " · " : null}<a href={use.href}>{use.label}</a>
    </Fragment>)}</div> : null}
  </div>{source ? <button type="button" className="jm-story" data-view-node={source.index} onClick={() => openNode(source.index)}>
    <span>{source.node.t} ↗</span><small>{source.node.st}{filterNote}</small>
  </button> : <span className="jm-unlinked">{check.story || "No linked story"}</span>}</li>;
}

function journeyUses(index: number, except: JourneyStep, plans: JourneyPlan[]) {
  const links: Array<{ href: string; label: string }> = [];
  for (const plan of plans) for (const step of plan.steps) {
    if (step === except || !step.checks.some((check) => check.node === index)) continue;
    links.push({ href: journeyHref(plan, step, "task"), label: `${plan.title} · ${step.action} ↗` });
  }
  return links;
}

function JourneyDetail({ plan, step, mode, visibleNodes, plans, nodes }: {
  plan: JourneyPlan;
  step: JourneyStep;
  mode: JourneyMode;
  visibleNodes: Set<number>;
  plans: JourneyPlan[];
  nodes: Node[];
}) {
  const technical = mode === "task";
  const checks = mode === "gaps" ? gaps(step) : step.checks;
  const number = String(plan.steps.indexOf(step) + 1).padStart(2, "0");
  return <section className="jm-detail">
    <div className="jm-outcome">
      <small>{number} / {plan.steps.length} · {technical ? "Technical task" : "User action"}</small>
      <h2>{technical ? step.task : step.action}</h2>
      {mode === "user" && step.how ? <><p className="jm-how">{step.how}</p><small>Expected result</small></> : null}
      <p>{step.outcome}</p>
      <a className="jm-other" href={journeyHref(plan, step, technical ? "user" : "task")}>
        <small>{technical ? "User action" : "Technical task"}</small>{technical ? step.action : step.task} →
      </a>
    </div>
    <div><h3>{mode === "gaps" ? "Open requirements" : technical ? "Implementation and evidence" : "What this takes"}</h3>
      <ul>{checks.map((check, index) => <JourneyCheckRow
        check={check} step={step} technical={mode !== "user"} visibleNodes={visibleNodes} plans={plans} nodes={nodes}
        key={`${check.name}:${index}`}
      />)}</ul>
    </div>
  </section>;
}

export function Journeys({ snapshot }: { snapshot: Snapshot }) {
  const { plans = [], error } = snapshot.data.journeys || {};
  if (!plans.length) return <section className="jm"><h1>Journeys</h1><p>{error ||
    "Add a workflow to vizzer/journeys.json, then refresh to map user actions to technical tasks."}</p></section>;

  const hash = typeof location === "undefined" ? "" : location.hash;
  const route = journeyRouteFromHash(hash);
  const { plan, step, mode } = resolveJourneyRoute(plans, route);
  const technical = mode === "task";
  const visibleNodes = new Set(snapshot.entries.map((entry) => entry.index));
  const incomplete = plan.steps.filter((item) => gaps(item).length);
  const first = incomplete[0];
  const count = incomplete.reduce((sum, item) => sum + gaps(item).length, 0);
  const number = (item: JourneyStep) => String(plan.steps.indexOf(item) + 1).padStart(2, "0");

  return <section className="jm" aria-label="Journey maps">
    <div className="jm-head"><h1>Journeys</h1><nav aria-label="Choose journey">{plans.map((item) => <a
      href={journeyHref(item, item.steps[0], mode)} aria-current={item === plan ? "true" : undefined} key={item.id}
    >{item.title}</a>)}</nav></div>
    <p className="jm-goal">{plan.goal}</p>
    <div className="jm-tools"><nav aria-label="Perspective">{(["user", "task", "gaps"] as const).map((item) => <a
      href={journeyHref(plan, step, item)} aria-current={mode === item ? "true" : undefined} key={item}
    >{item === "user" ? "User journey" : item === "task" ? "Technical tasks" : `Gaps · ${count}`}</a>)}</nav><div>{first
      ? <a href={journeyHref(plan, first, "task")}>First gap · {number(first)} {first.action} →</a>
      : "All linked checks covered"}</div></div>
    <nav className="jm-line" aria-label="Journey steps">{plan.steps.map((item) => {
      const missing = gaps(item).length;
      const active = item === step && mode !== "gaps";
      return <a className="jm-stop" href={journeyHref(plan, item, mode === "gaps" ? "task" : mode)}
        data-state={missing ? "open" : "covered"} aria-current={active ? "true" : undefined} key={item.id}>
        <span className="jm-dot">{number(item)}</span><b>{technical ? item.task : item.action}</b>
        <small>{missing ? `${missing} ${missing === 1 ? "gap" : "gaps"}` : "Covered"}</small>
      </a>;
    })}</nav>
    {mode === "gaps"
      ? incomplete.map((item) => <JourneyDetail plan={plan} step={item} mode={mode} visibleNodes={visibleNodes} plans={plans} nodes={snapshot.data.nodes} key={item.id} />)
      : <JourneyDetail plan={plan} step={step} mode={mode} visibleNodes={visibleNodes} plans={plans} nodes={snapshot.data.nodes} />}
    {mode === "gaps" && !incomplete.length ? <p>All listed requirements have shipped. No open checks.</p> : null}
    <p className="jm-key">Covered means the linked story has shipped. A separate verification stays open until its evidence is recorded. Filters never hide steps.</p>
  </section>;
}
