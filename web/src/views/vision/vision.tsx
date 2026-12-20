import { Fragment } from "react";

import { Heading } from "../../components/ui/heading";

export interface VisionClause {
  id: string;
  text: string;
}

export interface VisionProps {
  intent: string;
  users: string[];
  sections: Array<{
    key: "pillars" | "anti-patterns" | "non-goals";
    heading: string;
    clauses: VisionClause[];
  }>;
}

export function VisionView({ intent, users, sections }: VisionProps) {
  return (
    <>
      <Heading level={1}>Project vision</Heading>
      <Heading level={2}>Intent</Heading>
      <p>{intent}</p>
      <Heading level={2}>Users and workflows</Heading>
      <ul>
        {users.map((user, index) => <li key={`${index}:${user}`}>{user}</li>)}
      </ul>
      {sections.map((section) => (
        <Fragment key={section.key}>
          <Heading level={2}>{section.heading}</Heading>
          <ul>
            {section.clauses.map((clause) => (
              <li key={clause.id}>
                <code>{clause.id}</code>{" "}{clause.text}
              </li>
            ))}
          </ul>
        </Fragment>
      ))}
    </>
  );
}
