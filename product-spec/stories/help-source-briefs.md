# Help source briefs and drift

> Status: specced
> Deps: [interface-copy-inventory](interface-copy-inventory.md), [feedback-app-store-connect](feedback-app-store-connect.md)
> Release: R3
> Tags: product-loop, docs

## Owner intent

Ryder, 20 Dec 2026: "draft help from the capabilities, as well as scaffold and
create faq's / wiki's for the products. as well as tips and tricks."

## Acceptance

- Per capability, vizzer writes a deterministic source brief: its shipped
  Stories and acceptance, owned copy and stated rules, open questions and
  confirmed feedback themes. Planned Stories are excluded.
- Each wiki page records the Story revisions and copy it was drafted from. A
  later change to any of them marks the page stale, and vizzer lists stale
  pages.

## Named tests

- `tests/test_help_briefs.py::test_brief_includes_only_shipped_behavior`
- `tests/test_help_briefs.py::test_source_change_marks_page_stale`
- `tests/test_help_briefs_review.py::test_crlf_front_matter_is_replaced_not_stacked`
- `tests/test_help_briefs_review.py::test_page_is_stale_when_shipped_sources_change_membership`
- `tests/test_help_briefs_review.py::test_output_and_wiki_dirs_must_not_escape_through_symlinks`
- `tests/test_help_briefs_review.py::test_help_stale_reports_config_errors_with_exit_2`
- `tests/test_help_briefs_review.py::test_empty_front_matter_is_replaced_not_stacked`
- `tests/test_help_briefs_review.py::test_help_stale_reports_symlinked_wiki_escape_with_exit_2`
- `tests/test_help_briefs_review.py::test_symlink_loop_in_help_dir_is_refused_not_crashed`

## Test contract (proposed)

- `src/vizzer/help_briefs.py` exports `write_briefs(root: Path) -> list[Path]`,
  `record_page_sources(root: Path, page: Path, capability: str) -> Path`, and
  `stale_pages(root: Path) -> list[Path]`. They use the configured spec-tree,
  interface-copy, feedback, and active-work sources; they do not read a prior
  generated graph as authority.
- `[help_briefs] output_dir` defaults to the tracked
  `vizzer/help-briefs`; `wiki_dir` defaults to tracked `wiki`. `write_briefs`
  creates one UTF-8 Markdown file per capability, at
  `<output_dir>/<capability-slug>.md`, sorted by capability. Its fixed-order
  sections are shipped Stories and their Acceptance bullets, owned interface
  copy (text plus stated rule), open owner questions, and confirmed feedback
  theme labels. Only configured done statuses are shipped. Draft, building,
  planned, and specced Stories (and their copy) are omitted. Raw feedback text
  and timestamps are never emitted.
- `record_page_sources` preserves the page body and prepends an exact,
  single-line front-matter metadata value:
  `vizzer-help-sources: {"capability":"...","copy":{...},"schema":1,"stories":{...}}`.
  `stories` maps each included shipped Story id to the SHA-256 of its source
  bytes; `copy` maps each included owned copy key to the SHA-256 of its
  canonical inventory record. Keys and JSON encoding are sorted and compact.
- A page is stale when any recorded Story source or owned copy record no longer
  has its recorded hash, or no longer belongs to the capability's shipped
  brief. Changes outside those recorded sources do not stale it. `stale_pages`
  returns paths sorted relative to the project root. `vizzer help stale
  --root <root>` prints those project-relative paths, one per line, and exits
  zero when none are stale. A shipped Story or owned copy record that joins the
  capability's brief after the page was recorded also stales it.

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).
