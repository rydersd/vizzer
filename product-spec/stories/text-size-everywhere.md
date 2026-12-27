# One text size for the whole app

> Status: building
> Release: R2
> Deps: [react-view-migration](react-view-migration.md)
> Tags: constellation, themes, accessibility

## Origin

Owner, 2026-12-24: "when i change the font size, it doesn't change the right hand
side... all of the app should respect the font size change."

Before this, the control changed the story list only.

## Intent

The reader picks a text size once and everything they read in Vizzer follows it.

## Acceptance

- The three sizes (12, 14 and 16) scale all text on the map page in proportion: the
  story panel, the list, the top bar, the views, the story reader and the map's labels.
- Every other page Vizzer writes, and the hub, follows the same choice. Pages that are
  already open follow it without a reload.
- Private themes follow it with no change to the theme.
- Boxes, gaps and map marks keep their size unless they hold a line of text that would
  not fit.
- The choice is kept in this browser. At the smallest size every page looks as it did.
- Story text that mentions CSS is never changed by the scaling.

## Named tests

- `tests/test_type_scale.py::test_text_scales_and_boxes_do_not`
- `tests/test_type_scale.py::test_story_text_that_mentions_css_is_left_alone`
- `tests/test_type_scale.py::test_every_page_follows_the_chosen_text_size`
- `web/tests/text-size.spec.ts::every_area_of_the_map_page_follows_the_size`
- `web/tests/text-size.spec.ts::the_story_reader_follows_the_size`
- `web/tests/text-size.spec.ts::the_size_is_kept_and_other_pages_follow_it`
