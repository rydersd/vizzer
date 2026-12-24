import { Fragment } from "react";

import type {
  ConstellationData,
  Velocity,
  VelocityHost,
  VelocityWindow,
} from "./model";
import { Head } from "./parts";

const VELOCITY_EMPTY = "No persisted lifecycle, merge, build, or spend evidence yet.";

function rate(value: number | undefined) {
  return Number(value || 0).toFixed(2);
}

function lead(days: number | null | undefined, samples: number | undefined) {
  return days == null
    ? `— (n=${samples || 0})`
    : `${Number(days).toFixed(1)} d (n=${samples})`;
}

function count(value: number | undefined, noun: string) {
  return `${value} ${noun}${value === 1 ? "" : "s"}`;
}

function tokens(value: number | null | undefined) {
  return value == null ? "—" : String(value);
}

function VelocityStat({
  value,
  unit,
  detail,
}: {
  value: string;
  unit: string;
  detail?: string;
}) {
  return (
    <div className="velocitystat">
      <strong>{value}</strong>
      <span>{unit}</span>
      {detail ? <small>{detail}</small> : null}
    </div>
  );
}

export function VelocityStats({ velocity }: { velocity: Velocity }) {
  const window = velocity.window!;
  const recent = velocity.recent!;
  const span = `${window.days} days`;
  const stats = [
    [rate(window.shippedPerDay), "shipped / day", `${window.shipped} shipped in ${span}`],
    [rate(window.prsPerDay), "PRs merged / day", `${count(window.prs, "PR")} in ${span}`],
    [
      lead(window.leadMedianDays, window.leadSamples),
      "median lead time, in-flight → shipped",
      "items that jumped straight to shipped are not counted",
    ],
    [rate(window.buildsPerDay), "owner builds / day", `${count(window.builds, "build")} in ${span}`],
    [
      String(velocity.wip!.length),
      "in flight now",
      "currently in-flight/building; not evidence of completion",
    ],
  ] as const;

  return (
    <>
      <div className="velocitystats">
        {stats.map(([value, unit, detail]) => (
          <VelocityStat key={unit} value={value} unit={unit} detail={detail} />
        ))}
      </div>
      {recent.days ? (
        <p className="viewsubmeta">
          Last {recent.days} days: {rate(recent.shippedPerDay)} shipped/day ·{" "}
          {rate(recent.prsPerDay)} PRs/day · lead{" "}
          {lead(recent.leadMedianDays, recent.leadSamples)} ·{" "}
          {rate(recent.buildsPerDay)} builds/day
        </p>
      ) : null}
    </>
  );
}

export function VelocityStrip({ data }: { data: ConstellationData }) {
  const velocity = data.velocity;
  const window = velocity?.window;

  if (!velocity || !window || !window.days) {
    return (
      <section className="viewsection velocity velocitystrip">
        <h2>Velocity</h2>
        <p className="viewsubmeta">{VELOCITY_EMPTY}</p>
        <p className="viewsubmeta">
          <a className="velocitylink" href="#velocity">Open Velocity →</a>
        </p>
      </section>
    );
  }

  return (
    <section className="viewsection velocity velocitystrip">
      <h2>
        Velocity <span>{window.days} days</span>
      </h2>
      <VelocityStats velocity={velocity} />
      <p className="viewsubmeta">
        <a className="velocitylink" href="#velocity">Open Velocity →</a>
      </p>
    </section>
  );
}

function VelocityHostRow({ host }: { host: VelocityHost }) {
  return (
    <tr>
      <td>{host.host}</td>
      <td className="num">{host.days}</td>
      <td className="num">{host.shipped}</td>
      <td className="num">{rate(host.shippedPerDay)}</td>
      <td className="num">{host.prs}</td>
      <td className="num">{rate(host.prsPerDay)}</td>
      <td className="num">{lead(host.leadMedianDays, host.leadSamples)}</td>
      <td className="num">{tokens(host.tokensM)}</td>
    </tr>
  );
}

export function VelocityView({ data }: { data: ConstellationData }) {
  const velocity = data.velocity;
  const window: VelocityWindow | undefined = velocity?.window;

  if (!velocity || !window || !window.days) {
    return (
      <>
        <Head
          title="Velocity"
          copy="Flow metrics over persisted evidence only: lifecycle flips, merged PRs, owner builds, declared spend."
        />
        <p className="viewsubmeta">{VELOCITY_EMPTY}</p>
      </>
    );
  }

  const meta = `Window: last ${window.days} days ending ${velocity.anchor || "unrecorded"} · host ${velocity.currentHost || "unrecorded"} · merges read from ${velocity.mergeRef || "no git"}`;

  return (
    <>
      <Head
        title="Velocity"
        copy="Flow metrics over persisted evidence only: lifecycle flips, merged PRs, owner builds, declared spend."
      />
      <p className="viewsubmeta">{meta}</p>
      <VelocityStats velocity={velocity} />
      <details className="velocitydetails" open>
        <summary>Per day, newest first · {velocity.days!.length} days</summary>
        <table className="viewtable velocitytable">
          <thead>
            <tr>
              <th>Day</th>
              <th>Host</th>
              <th className="num">Shipped</th>
              <th className="num">PRs</th>
              <th className="num">Owner builds</th>
              <th className="num">→ In flight</th>
              <th className="num">Bug-gaps opened/closed</th>
              <th className="num">Tokens (M)</th>
            </tr>
          </thead>
          <tbody>
            {velocity.days!.map((day, index) => (
              <tr key={index}>
                <td>{day.day}</td>
                <td>{day.host || "—"}</td>
                <td className="num">{day.shipped}</td>
                <td className="num">{day.prs} ({day.prsVisible}/{day.prsInfra})</td>
                <td className="num">{day.builds}</td>
                <td className="num">{day.started}</td>
                <td className="num">{day.bugOpened}/{day.bugClosed}</td>
                <td className="num">{tokens(day.tokensM)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="velocitycaveat">
          Tokens show — when no spend was declared for that day; zero is not inferred.
        </p>
      </details>
      <h3>By host — baseline</h3>
      <table className="viewtable velocitytable">
        <thead>
          <tr>
            <th>Host</th>
            <th className="num">Days</th>
            <th className="num">Shipped</th>
            <th className="num">Shipped / day</th>
            <th className="num">PRs</th>
            <th className="num">PRs / day</th>
            <th className="num">Lead median</th>
            <th className="num">Tokens (M)</th>
          </tr>
        </thead>
        <tbody>
          {(velocity.hosts || []).map((host, index) => (
            <VelocityHostRow key={index} host={host} />
          ))}
        </tbody>
      </table>
      {(velocity.warnings || []).length ? (
        <p className="velocitycaveat">
          {(velocity.warnings || []).map((warning, index) => (
            <Fragment key={`${index}:${warning}`}>
              {index ? <br /> : null}
              {warning}
            </Fragment>
          ))}
        </p>
      ) : null}
    </>
  );
}
