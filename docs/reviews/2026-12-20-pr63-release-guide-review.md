# PR #63 release guide: review record

Reviewer: Codex gpt-5.6-sol (high), read-only, did not write the change. Round 1, 2026-12-20.

## Fixed in the PR (test-first)

| Finding | Severity | Test |
|---|---|---|
| Staged log followed a symlinked parent folder out of the project | security | `test_staged_log_never_writes_through_a_symlinked_parent` |
| Staged log could sit inside plans, runs or evidence and corrupt their JSON | data-loss | `test_staged_log_may_not_overlap_review_storage` |
| A short `os.write` reported the record as saved | data-loss | `test_a_short_write_is_completed` |
| A build staged for another release made the Story testable | correctness | `test_a_build_staged_for_another_release_does_not_count` |
| Same-second launches picked by random launch id, not log order | correctness | `test_the_later_of_two_same_second_launches_wins` |
| Review plans reloaded once per Story during render | correctness (perf) | covered by existing check tests; plans now load once per render |
| Reviews row id `review-<plan>-<row>` ambiguous across ids with hyphens | correctness | rows matched by data attributes; no test (browser-only) |
| Browser said "Opened" when the staged record was not saved | correctness | message now names the failure; no test (browser-only) |

## Logged, not fixed

- **Testable without a build id.** A project that declares no `build_identity` still gets "Testable now · build not recorded". It has no build concept to name, and staging did happen. Revisit if an owner reads "build not recorded" as a defect.
- **Record for a deleted or renamed review row.** The guide still marks the Story testable and links to a row that no longer exists. The link lands on the Reviews view without scrolling. The fix would check records against the loaded plans, which needs a review plan in the guide test fixture.

## Round 2 (Codex gpt-5.6-sol, high): the fixes

| Finding | Severity | Fix |
|---|---|---|
| A parent folder swapped for a symlink between the containment check and the open could redirect the write (TOCTOU) | high | the log folder is now opened one component at a time with `O_NOFOLLOW`, relative to the previous descriptor; the lock and log open relative to that descriptor. Covered by `test_staged_log_never_writes_through_a_symlinked_parent`; the race itself has no test |
| A write that failed midway left a line without an end, which swallowed the next record | medium | each append first ends a dangling line. `test_a_record_after_a_torn_line_still_counts` |

Two rounds is the cap. These fixes were not reviewed a third time.
