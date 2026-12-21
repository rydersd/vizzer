import { Fragment } from "react";

import { Heading } from "../../components/ui/heading";

export interface ReleaseGuideItem {
  id: string;
  title: string;
  status: string;
  testable: boolean;
  where: string;
  reviewLink: string;
  check: string[];
  waitsOn: string;
}

export interface ReleaseGuideProps {
  releases: Array<{
    id: string;
    target: string | null;
    groups: Array<{
      stage: { id: string; title: string } | null;
      capabilities: Array<{
        id: string;
        title: string;
        status: string;
        items: ReleaseGuideItem[];
      }>;
    }>;
    readiness?: {
      stages: Array<{
        id: string;
        title: string;
        ready: boolean;
        label?: string;
        unmet: string[];
        waitingOn: string | null;
      }>;
    };
  }>;
}

export function ReleaseGuideView({ releases }: ReleaseGuideProps) {
  return (
    <main className="release-guide-page">
      <Heading level={1}>Release guide</Heading>
      {releases.map((release) => (
        <section className="release-guide-release" aria-labelledby={`release-${release.id}`} key={release.id}>
          <Heading level={2} id={`release-${release.id}`}>{release.id}</Heading>
          {release.target === null ? null : <p>{release.target}</p>}
          <Readiness readiness={release.readiness} />
          {release.groups.map((group, index) => (
            <Fragment key={group.stage?.id ?? `all-${index}`}>
              {group.stage === null ? null : <h3 className="release-guide-stage">{group.stage.title}</h3>}
              {group.capabilities.map((capability) => (
                <section className="release-guide-capability" key={capability.id}>
                  <h4>{capability.title} <span>{capability.status}</span></h4>
                  <ul>
                    {capability.items.map((item) => <Item key={item.id} item={item} />)}
                  </ul>
                </section>
              ))}
            </Fragment>
          ))}
        </section>
      ))}
    </main>
  );
}

function Item({ item }: { item: ReleaseGuideItem }) {
  return (
    <li className="release-guide-item">
      <b>{item.title}</b> <span>{item.status}</span>
      {item.testable ? (
        <p>Testable now · {item.where} · <a href={item.reviewLink}>Open in Reviews</a></p>
      ) : <p>Waits on: {item.waitsOn}</p>}
      <ul>{item.check.map((check) => <li key={check}>{check}</li>)}</ul>
    </li>
  );
}

function Readiness({ readiness }: { readiness: ReleaseGuideProps["releases"][number]["readiness"] }) {
  if (readiness === undefined) return null;
  const titles = new Map(readiness.stages.map((stage) => [stage.id, stage.title]));
  const blocked = readiness.stages.filter((stage) => !stage.ready);
  if (blocked.length === 0) return null;
  return (
    <aside className="release-guide-readiness">
      <h3>Journey readiness</h3>
      <ul>
        {blocked.map((stage) => (
          <li key={stage.id}>
            <b>{stage.title}</b> — {stage.label}
            <ul>{stage.unmet.map((unmet) => <li key={unmet}>{unmet}</li>)}</ul>
            {stage.waitingOn === null ? null : <p>waiting on {titles.get(stage.waitingOn)}</p>}
          </li>
        ))}
      </ul>
    </aside>
  );
}
