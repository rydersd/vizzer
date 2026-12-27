# Project chooses its cluster level

> Status: shipped
> Deps: []
> Release: R1
> Tags: constellation, configuration, layout

## Owner intent

The map groups Stories into one cluster per top-level spec group. That works when
the top level is the capability (illtool: 25 clusters). It fails when a project
puts another level above capability: illdraw's spec is
`prod_spec/<platform>/capabilities/<capability>/…`, so its map shows `shared`
(236 Stories), `ipad` (15) and `mac` (5), and `shared` renders as one evenly
filled sphere of 60-odd epics.

Ryder, 19 Dec 2026: "let the project choose the clustering." Capabilities that
share a name across platforms are one cluster, and platform becomes a filter
(owner answer, same day).

## Acceptance

- A project can name which spec level forms the map's clusters (for example
  `cluster_level = "capability"`). Without the setting, the map clusters by the
  top level exactly as today; illtool's map is unchanged.
- With illdraw set to `capability`, the map shows 12 clusters: the 11 shared
  capabilities plus `mac-app`. `ipad/painting` and `shared/painting` are one
  `painting` cluster. Capability progress counts match the clusters.
- Each Story keeps the levels above the cluster level (illdraw: its platform) as
  a facet that the map can filter on.
- A setting that names a level the project does not declare is refused by
  `refresh` with a message naming the level and the declared ones.
- Epics stay inside their capability's cluster; an epic name repeated under two
  platforms of one capability stays two epics.

## Not included

Ordered (storyboard) layouts and gates between clusters: these are part of the
release-expectations concept still being shaped.

## Named tests

- `tests/test_cluster_level.py::test_default_clusters_by_top_level_unchanged`
- `tests/test_cluster_level.py::test_capability_level_merges_same_name_across_platforms`
- `tests/test_cluster_level.py::test_levels_above_cluster_become_a_filterable_facet`
- `tests/test_cluster_level.py::test_undeclared_cluster_level_is_refused_with_named_level`
- `tests/test_cluster_level.py::test_merged_cluster_layout_keeps_same_named_epics_apart`
- `tests/test_cluster_level.py::test_merged_cluster_rail_lists_each_platform_and_its_stories`

## Validation — 2026-12-19

All six pass; the first four were committed first and three failed against
main (the unchanged-default one passes there by design). The layout and rail
tests run the rendered page in Node and each failed on a real defect before
its fix. illdraw's spec rendered with `cluster_level = "capability"` gives 12
clusters and a Platform area. To use it, illdraw needs this engine version
plus `cluster_level = "capability"` under `[sources.spec_tree]`.

## Note 2026-12-24: browser tests on the React page

The map page is moving to React. Ryder approved naming the browser tests that take over on 2026-12-24 (`question:react-map-replacement-tests`, "Approve all 11 now"). What this Story promises does not change, and the tests above keep their names. The browser tests ran on the page from before the move and on the new one:

- `web/tests/map-rail.spec.ts::the_list_looks_the_same_after_every_step`
