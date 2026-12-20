# Product wiki

> Status: specced
> Deps: [help-source-briefs](help-source-briefs.md), [react-view-platform](react-view-platform.md)
> Release: R3
> Tags: product-loop, docs, wiki

## Owner intent

Ryder, 20 Dec 2026: "we'd build wiki's not faq's because the wiki's are
interlinked." And: "the wiki's are always keyword searchable."

## Acceptance

- Pages per capability, per concept (for example "wet media", "undo") and per
  task; confirmed feedback themes land as sections on the page they belong to,
  in the users' own words. No separate FAQ.
- Links come from the graph (capability, Story, copy, concept), and vizzer
  checks them: broken links and concepts without a page are listed.
- An agent drafts prose from the brief; nothing publishes until the owner
  approves it. A user-facing wiki and an internal one build from the same
  briefs; only the user-facing one is published.
- Keyword search works offline: a deterministic index at render time covers
  titles, headings, body, interface copy, theme phrasing and concept aliases.
  Every page is found by its title and concepts, every confirmed theme's
  phrasing finds its section, every message finds the page that explains it,
  and a search with no match says so and suggests near terms.

## Named tests

- (planned) `tests/test_product_wiki.py::test_links_come_from_the_graph_and_are_checked`
- (planned) `tests/test_product_wiki.py::test_unapproved_drafts_never_publish`
- (planned) `tests/test_product_wiki.py::test_search_index_is_deterministic`
- (planned) `web/tests/wiki-search.test.tsx::theme_phrasing_finds_its_section`
- (planned) `web/tests/wiki-search.test.tsx::no_match_suggests_near_terms`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).
