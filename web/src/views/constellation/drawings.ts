/** The ways to draw a project's stories, in the order of the menu. Each id is also its address. */
export interface Drawing {
  id: string;
  name: string;
  /** What it is good for, in one line. */
  use: string;
}

export const DRAWINGS: readonly Drawing[] = [
  { id: "constellation", name: "Map", use: "See every link, and answer questions" },
  { id: "forest", name: "Forest", use: "See which capability is held up" },
  { id: "garden", name: "Garden: sand", use: "See how far each capability is, and what leans on it" },
  { id: "peaks", name: "Peaks", use: "See how much is built and how much is left" },
];
