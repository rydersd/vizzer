import { Heading } from "../../components/ui/heading";

export interface StoryMapStage {
  id: string;
  title: string;
}

interface Story {
  title: string;
  status: string;
}

interface Readiness {
  label: string;
  unmet: string[];
  waitingOn: string | null;
}

interface StoryMapRelease {
  id: string;
  added: string[];
  untouched: string[];
  target: string | null;
  cells: Record<string, Story[]>;
  readiness: Record<string, Readiness>;
}

export interface StoryMapProps {
  stages: StoryMapStage[];
  releases: StoryMapRelease[];
}

function summary(stages: string[]) {
  return stages.join(", ") || "—";
}

export function StoryMapView({ stages, releases }: StoryMapProps) {
  return (
    <main className="story-map-page">
      <Heading level={1}>Story map</Heading>
      <table className="story-map-table">
        <thead>
          <tr>
            <th>Release</th>
            {stages.map((stage) => <th key={stage.id}>{stage.title}</th>)}
          </tr>
        </thead>
        <tbody>
          {releases.map((release) => (
            <tr key={release.id}>
              <th scope="row">
                {release.id}
                <small>
                  Added: {summary(release.added)}
                  <br />
                  Untouched: {summary(release.untouched)}
                  {release.target === null ? null : <><br />{release.target}</>}
                </small>
              </th>
              {stages.map((stage) => {
                const readiness = release.readiness[stage.id];
                return (
                  <td key={stage.id}>
                    <ul>
                      {(release.cells[stage.id] ?? []).map((story) => (
                        <li key={`${story.title}:${story.status}`}>
                          {story.title} <span>{story.status}</span>
                        </li>
                      ))}
                    </ul>
                    {readiness === undefined ? null : (
                      <div className="readiness">
                        <b>{readiness.label}</b>
                        <ul>{readiness.unmet.map((unmet) => <li key={unmet}>{unmet}</li>)}</ul>
                        {readiness.waitingOn === null ? null : <p>waiting on {readiness.waitingOn}</p>}
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
