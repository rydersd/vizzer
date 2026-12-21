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

<!-- vizzer:evolution-answer:84296e23af1ab53836fc8725275b4b63f693ddb68c73e2111447943136a28b6e:begin -->
## Evolution event — owner decision 2026-12-21

- **Question ID:** `question:wiki-concepts-source`
- **Answer ledger revision:** `1`
- **Question fingerprint:** `84296e23af1ab53836fc8725275b4b63f693ddb68c73e2111447943136a28b6e`
- **Accepted by:** owner at `2026-12-21T14:09:50Z`
- **Application state:** accepted; normative story/test integration pending

### Question

Product wiki: where do concepts like "wet media" and "undo" (with their search aliases) come from? Nothing in vizzer models concepts today.

### Options considered

- **One markdown file per concept in the wiki folder** (`concept-files`) — Front matter holds title, aliases and the capabilities it links to; reviewable in git, and the page body is the concept page. Needs someone to write each file.
- **A [wiki.concepts] table in vizzer.toml** (`config-table`) — One place to list concepts and aliases; fast to add, but config grows with prose-adjacent data and the page still lives elsewhere.
- **Derive concepts from Story tags** (`story-tags`) — Zero authoring, but tags are coarse (product-loop, docs) and carry no user-facing aliases, so search quality suffers.

### Recommendation at decision time

**concept-files** — Concepts need aliases and prose anyway; a file per concept is the page and its metadata in one reviewable place. Drafting assumption: an agent session writes drafts into an internal drafts folder from the help brief, and only an owner approval in vizzer moves a page to the user-facing wiki. Default if no answer: concept files.

### Owner answer

**One markdown file per concept in the wiki folder (`concept-files`)** — Front matter holds title, aliases and the capabilities it links to; reviewable in git, and the page body is the concept page. Needs someone to write each file.

### Deviation from recommendation

None at decision capture; owner accepted the recorded recommendation.

### Falsifier retained for later review

If most concepts turn out to need no page of their own (aliases only), a config table would be lighter.

### Evidence available when asked

- `product-spec/stories/product-wiki.md:16`
- `src/vizzer/help_briefs.py:169`

This event records why the task evolved. It does not silently rewrite earlier requirements; the implementation pass must append how scope, acceptance, dependencies, or follow-up stories changed.
<!-- vizzer:evolution-answer:84296e23af1ab53836fc8725275b4b63f693ddb68c73e2111447943136a28b6e:end -->
