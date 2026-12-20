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

- (planned) `tests/test_help_briefs.py::test_brief_includes_only_shipped_behavior`
- (planned) `tests/test_help_briefs.py::test_source_change_marks_page_stale`

## Approval

- 2026-12-20: promoted to specced by Ryder ("promote all 6", answering question:docs-and-react-drafts).
