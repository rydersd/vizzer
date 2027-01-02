# The hub shows progress for every project

> Status: shipped
> Deps: [project-hub](project-hub.md)
> Release: R1
> Tags: hub, dashboard, progress

## Origin

Ryder, 2026-12-23: "the hub should have a master dashboard showing progress for
each registered project, open question count and other key metrics".

## Intent

The owner can see how every project is doing without opening each one. This adds
to [project-hub](project-hub.md); everything that story accepts still holds.

## Acceptance

- A summary line counts open questions, items in progress and items shipped in the
  last 7 days across the projects whose data is current, says how many projects
  each figure covers when not all of them, and counts the projects with old or no
  data.
- One row per project shows, in this order of importance: name and running state;
  shipped out of the total with a bar and a percentage; open questions, strongest
  when above zero; in progress, blocked and open bugs; shipped in the last 7 days;
  and the age of the data. Engine version and folder are secondary.
- A project that names a release target shows progress toward it as the main bar
  and the overall figure second.
- A progress bar's track stays close to the page background and its filled part
  is clearly the stronger one, in every theme.
- While a project runs, its question count links to the first open question's
  story, if that project's built pages have an address for a story.
- A graph older than 7 days dims the row's figures and says how many days old it
  is. No graph, or one that cannot be read, is said in words with no figures. When
  automatic refresh is off the row says so beside the age, and the command that
  turns it on is shown once below the list, with the project name to fill in.
  Commands the page shows run as pasted, without `vizzer` on PATH.
  The dashboard refreshes nothing itself.
- A figure that cannot be worked out reads as unknown, never as 0. A malformed
  file affects only the figures that come from it, and only its own project.

## Themes

Ryder, 2026-12-23: "don't see the updated themes there."

- The page has a Theme menu with the same built-in and private themes as a
  project's constellation, and remembers the choice for the hub.
- The figures stay readable in every theme. A colour a private theme leaves out
  falls back to that theme's own text colour.
- Only the themes, and the fonts they name, are served, from memory, by known
  name. An edited theme appears after a reload.

## How each figure is decided

Each follows the rule of the project's own views, using the status list stored in
its graph.

| Figure | Rule |
| --- | --- |
| Total (M) | Graph items with the `delivery` role (or no role). The dashboard's `phase:` and `todo:` entries are left out, as are reference, decision, coverage and foundation items. Parked items, ideas and unknown statuses stay in: the dashboard's release totals count them. |
| Shipped (N) | Those whose status is marked `done`. |
| Release | As the dashboard's Progress section: every item in the release except `phase:` and `todo:`. The target is the first unfinished `[[release]]` that has a target date. Otherwise the engine's order of priority targets applies: `priority.target_manifest` (even one that cannot be read), then `target_items`, then `target_milestones`, then `target_releases`. Only `target_releases`, together, gets a bar, and only when none of the other three is set (empty text and lists are not set). |
| In progress | Status role `active`, as the dashboard's In progress list. |
| Blocked | The dashboard's "Blocked on decisions": items named by `[[gates]]` and not done. |
| Open bugs | Status `bug-gap`; unknown where the project has no such status. |
| Open questions | The graph's `owner_questions`. |
| Shipped in 7 days | Items whose first recorded move to `shipped`, in the progress-history ledger, is within 7 days (the velocity view's rule). Unknown without a ledger updated within 7 days. |
| Age | The graph file's age, or the last refresh the hub ran if later. |

Ryder, 2026-12-26: the open-question count is the number actually listed from each project's source question and answer files, across every registered project whose files can be read; graph freshness does not hide a question from the total.

## Not included

- Refreshing, sorting or filtering from the dashboard.
- History charts and forecasts.
- Progress toward a target manifest. A project's own views use a manifest to rank
  recommended work; none of them reports how much of it is shipped (checked in
  IllTool's dashboard, roadmap, completion sheet and constellation, 2026-12-23), so
  the hub has no figure to agree with. Such a row's main bar is "All items".

## Named tests

- `tests/test_hub.py::test_hub_figures_match_the_project_dashboard`
- `tests/test_hub.py::test_old_or_missing_data_is_marked_and_never_zero`
- `tests/test_hub.py::test_a_malformed_project_leaves_the_others_correct`
- `tests/test_hub.py::test_the_page_shows_the_figures_as_text`
- `tests/test_hub.py::test_the_hub_offers_built_in_and_private_themes`

## Test plan (RC, not automated)

Open the hub on the registered projects in light, dark and a narrow window, and
compare each row with that project's dashboard. Follow one question link in a
running project. Tab through the page while it polls.

## Closed 2027-01-01

Every named test ran and passed on 2027-01-01, none skipped. Later Stories changed the layout to cards on one screen; the figures and their rules are the ones above.
