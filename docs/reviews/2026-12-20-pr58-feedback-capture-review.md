# PR #58 review: feedback capture

Reviewer: Codex gpt-5.6-sol, high effort, two rounds (round two because the
fixes added a lock). Story: [Feedback capture](../../product-spec/stories/feedback-capture.md).

## Fixed, each with a test in `tests/test_feedback_capture.py`

Round 1: a cache directory holding git-tracked files is refused; configured
paths resolve symlinks; ledger writes are locked; identical manual notes stay
distinct; reaching `gh`'s issue limit is reported. The missing served paste box
moved to the triage-drafts PR, and the story stays `specced` until it lands.

Round 2: the cache path is a literal git pathspec; a git error inside a
repository refuses the write (fails closed); a symlink inside the cache cannot
redirect writes; manual ids are 64-bit and a collision is retried.

## Logged, not fixed

- The ledger lock file lives in the cache directory. Deleting the cache or
  changing `feedback.cache_dir` while a capture runs could let two writers hold
  different locks. Both need an operator action mid-run.
- `capture()` holds the lock while it runs the `gh` runner. A runner that itself
  called `add_manual()` would deadlock; the only runners are `gh` and tests.
