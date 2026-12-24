import type { Region } from "./shell";
import { FilterChips, Meter, Search, ViewEmpty } from "./top-filters";
import { HistoryDock, HistoryIsolation, HistoryPanel } from "./top-history";
import { BackgroundPanel, SidebarType, ThemeMenus } from "./top-preferences";
import { RunnerCard, Runners } from "./top-runners";
import { ClusterLoad, DossierSliver, NodeMenu, QuestionAttention, TextRegion } from "./top-status";
import { WorkQueue } from "./top-work-queue";

/** The top bar and the boxes around the map. */
export const topRegions: Record<string, Region> = {
  meter: { container: "meter", Component: Meter },
  chips: { container: "chips", Component: FilterChips },
  search: { container: "search", Component: Search },
  viewempty: { container: "viewempty", Component: ViewEmpty },
  themes: { container: "themepick", Component: ThemeMenus },
  sidebartype: { container: "sidebartype", Component: SidebarType },
  background: { container: "background-panel", Component: BackgroundPanel },
  clusterload: { container: "clusterload", Component: ClusterLoad },
  runners: { container: "runners", Component: Runners },
  runnercard: { container: "runnercard", Component: RunnerCard },
  workqueue: { container: "workqueue", Component: WorkQueue },
  historydock: { container: "historydock", Component: HistoryDock },
  historyisolation: { container: "historyisolation", Component: HistoryIsolation },
  historypanel: { container: "historyreact", Component: HistoryPanel },
  questionattention: { container: "questionattention", Component: QuestionAttention },
  dossiersliver: { container: "dossiersliver", Component: DossierSliver },
  nodemenu: { container: "nodemenu", Component: NodeMenu },
  "restart-service": { container: "restart-service", Component: TextRegion },
  "restart-service-status": { container: "restart-service-status", Component: TextRegion },
  dependencyexit: { container: "dependencyexit", Component: TextRegion },
};
