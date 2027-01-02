# The app strings page is called Interface text and follows the theme

> Status: shipped
> Deps: [interface-copy-review-table](interface-copy-review-table.md), [constellation-named-themes](constellation-named-themes.md)
> Release: R2
> Tags: copy, naming, themes

## Owner intent

Ryder, 28 Dec 2026, on the page's name: "strings ... no one gets taht... copy ...
is a marketing term.. . research and name the view appropriately." On illdraw
opened from the hub: "it should show all the themes as well."

## The name

**Interface text.** It says what the page holds in words that need no
explaining, and it covers everything on the page: labels, tool descriptions,
messages and errors.

- Microsoft's guidelines use "User interface text", and Drupal's use "Interface
  text" for buttons, labels, help and error messages.
- SAP and GitLab write "UI text", which is the same words with an abbreviation.
- "Copy" and "microcopy" are writers' terms. Nielsen Norman Group limits "UI copy"
  to command labels, so it would leave out errors and descriptions.
- "Strings" and "keys" are what localization tools such as Crowdin and Localazy
  call them. They are developers' terms.

## Acceptance

- The Views menu, the page's title and heading, and its messages say Interface
  text. So do the command help and the README.
- The page has the same Theme menu as the map: the built-in themes and the ones
  kept on this computer, with light or dark where a theme has both.
- The choice is shared with the map in this browser.
- While the editing tools load, the page says so. The table can already be read and
  searched.
- The address (`copy.html`), the `vizzer copy` commands and the config names stay,
  so links and projects keep working.

## Named tests

- `web/tests/copy-review.spec.ts::the_page_offers_every_theme_and_keeps_the_choice`
- `web/tests/copy-review.spec.ts::the_page_says_it_is_loading_until_it_can_be_edited`
- `tests/test_copy_view.py::test_the_page_is_called_user_interface_text_and_loads_private_themes`
