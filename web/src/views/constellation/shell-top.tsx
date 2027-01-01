import { DrawingsMenu, ViewsButton } from "./drawings-menu";
import type { Region } from "./shell";
import { Counters, FilterChips, Meter, Search, ViewEmpty } from "./top-filters";
import { HistoryDock, HistoryIsolation } from "./top-history";
import { BackgroundPanel, LookButton, SchemeChoice, SidebarType, ThemeMenus } from "./top-preferences";
import { RunnerCard, Runners } from "./top-runners";
import { ClusterLoad, DossierSliver, NodeMenu, QuestionAttention, TextRegion } from "./top-status";
import { WorkQueue } from "./top-work-queue";
import { ChecksChip } from "./checks";

/** The top bar and the boxes around the map. */
export const topRegions: Record<string, Region> = {
  meter: { container: "meter", Component: Meter },
  counters: { container: "counters", Component: Counters },
  checks: { container: "checks", Component: ChecksChip },
  drawings: { container: "drawings", Component: DrawingsMenu },
  viewsbutton: { container: "viewsbutton", Component: ViewsButton },
  chips: { container: "chips", Component: FilterChips },
  search: { container: "search", Component: Search },
  viewempty: { container: "viewempty", Component: ViewEmpty },
  lookbutton: { container: "lookbutton", Component: LookButton },
  themes: { container: "themepick", Component: ThemeMenus },
  scheme: { container: "schemechoice", Component: SchemeChoice },
  sidebartype: { container: "sidebartype", Component: SidebarType },
  background: { container: "background-panel", Component: BackgroundPanel },
  clusterload: { container: "clusterload", Component: ClusterLoad },
  runners: { container: "runners", Component: Runners },
  runnercard: { container: "runnercard", Component: RunnerCard },
  workqueue: { container: "workqueue", Component: WorkQueue },
  historydock: { container: "historydock", Component: HistoryDock },
  historyisolation: { container: "historyisolation", Component: HistoryIsolation },
  questionattention: { container: "questionattention", Component: QuestionAttention },
  dossiersliver: { container: "dossiersliver", Component: DossierSliver },
  nodemenu: { container: "nodemenu", Component: NodeMenu },
  "restart-service": { container: "restart-service", Component: TextRegion },
  "restart-service-status": { container: "restart-service-status", Component: TextRegion },
  dependencyexit: { container: "dependencyexit", Component: TextRegion },
};
