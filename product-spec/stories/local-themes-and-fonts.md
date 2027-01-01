# Private themes and web fonts on one machine

> Status: shipped
> Deps: [constellation-named-themes](constellation-named-themes.md)
> Release: R1
> Tags: constellation, appearance, privacy

## Origin

Ryder, 2026-12-23: "keep [the typeface] git ignored (create a web font install
option, but we'll keep our fonts local. and keep these themese local to this
machine as well." Approved the approach the same day: "yes build the themes
into vizzer that way."

## Intent

Some typefaces may be used but not republished, and some themes are personal.
Vizzer loads both from a folder on the computer, never from the project.

## Acceptance

- `vizzer fonts install FOLDER` copies a web font folder's WOFF2 files to
  `~/.vizzer/fonts/<family>/`. Weights and styles come from the folder's CSS,
  or from the file names when it has none. `vizzer fonts list` shows them.
- A theme is `~/.vizzer/themes/<id>/theme.css`, with an optional label in
  `theme.json`. After a refresh or render it is in the constellation's Theme
  menu, after the built-in themes, and the choice persists like any other.
- The themes, and only the fonts they name, are copied to `local/` beside the
  views. That folder ignores itself in Git, so a project that commits its views
  does not commit them. No generated page contains theme or font content: every
  page is identical with and without private themes.
- A computer without private themes, or a page moved without `local/`, opens
  normally. A saved private theme that is absent falls back to System.
- `local/` is only rewritten when Vizzer created it, and only files Vizzer wrote
  are ever removed. Nothing is written through a symbolic link.
- Two different font files with one name are refused, not merged.
- A theme can style the map as well as the page: region strength, area label
  font, case and strength, story names beside nodes, outline width and
  overprinted discs. Without a private theme the map is drawn as before.

## Not included

- The themes and fonts themselves. They are private and are not described here.
- Private themes on the other generated pages, which have no Theme menu.
- Fetching fonts from other computers. LocalCluster owns that; its shared
  folder can be given to `vizzer fonts install`.

## Named tests

- `tests/test_local_themes.py::test_private_themes_stay_out_of_git_and_out_of_every_page`
- `tests/test_local_themes.py::test_font_install_reads_css_or_file_names_and_refuses_unsafe_input`
- `tests/test_local_themes.py::test_theme_menu_offers_private_themes_and_survives_their_absence`

## Test plan (RC, not automated)

In Safari and Chrome, open a project with a private theme from disk and from
`vizzer serve`: check the fonts load, labels sit clear of nodes, and orbiting a
large project stays smooth with story names on.

## Owner refinement: families, light and dark (2026-12-23)

Ryder: "put all the same theme 'groups' into a sub directory. and there should be
light and dark ersions of each."

- A folder may hold a family: `~/.vizzer/themes/paper/warm/theme.css` is the theme
  `paper-warm`, listed under **Paper** in the Theme menu. The family folder may be a
  theme itself. Themes directly in `themes/` work as before.
- A theme may add `light.css` and `dark.css` beside `theme.css`, always as a pair.
  They follow the computer's setting. While such a theme is on, a second menu offers
  Auto, Light and Dark, and the choice is remembered in the browser.
- The project hub lists families too; its themes follow the computer.

Named test: `tests/test_local_themes.py::test_theme_families_and_light_and_dark_versions`

## Note 2026-12-24: browser tests on the React page

The map page is moving to React. Ryder approved naming the browser tests that take over on 2026-12-24 (`question:react-map-replacement-tests`, "Approve all 11 now"). What this Story promises does not change, and the tests above keep their names. The browser tests ran on the page from before the move and on the new one:

- `web/tests/map-top.spec.ts::themes_text_size_and_the_folded_list_are_remembered`

## Amendment, 2027-01-01: no second menu

The second menu for Auto, Light and Dark is now the header's own control for Light, Dark and System; see [named themes](constellation-named-themes.md). The hub has it too, so its themes no longer only follow the computer.
