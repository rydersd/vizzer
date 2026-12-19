# Launch the project's app for review

> Status: shipped
> Deps: [illtool-intake-2026-10](illtool-intake-2026-10.md)
> Release: R1
> Tags: upstream, review, adapters

## Origin

IllTool `review_launch.py` (85b0e46f8, 56862024c, 73b0e9d5f, 94e6f7250,
9f5f370b1, 9da0524b2, 28a181a3e, a2184d1f4, e2ffc075a), `preverify.py`, `channel.py`.

## Acceptance

- One click opens the project's app on a staged copy of the review fixture with
  the brief, through adapter operations declared in project configuration
  (launch, stage, liveness, automation request/response). Originals are never opened.
- Build provenance policy (e.g. owner builds from the main branch only, lane
  builds need a reason) is configuration.
- Staged copies are named and pruned only when no holder remains; only
  self-launched processes are terminated.
- Failed verdict says not saved; a recorded verdict leaves a receipt.

## Contract decisions

- **Executor and trust.** The Vizzer process runs the programs itself, as the
  user who runs it. It is off until `reviews.run_operations` is true, and then it
  starts only programs listed in `[[review_operation]]`. A plan can name an
  operation and fill a whole argument the configuration reserved; it cannot name
  a program, and there is no shell. Turning it on means trusting the checkout's
  `vizzer.toml`.
- **Staging.** Copies live only below `reviews.staging_dir`, inside the project
  and apart from the plan, run and evidence folders. A fixture that is a link,
  contains one, leaves the project or overlaps review storage is refused.
- **Holders.** A copy is held while the process group Vizzer started is running
  or the declared `liveness` program says it is open. When neither can tell (an
  app handed to an already running instance), the copy stays until a person runs
  `review prune --release <launch id>`. Vizzer stops only check, liveness and
  build-identity programs it started that run too long; it never closes the app.
- **Never-launched oracle.** The test app records every path it is given and
  edits its document. The test asserts each path is inside staging and the
  original's bytes are unchanged.

## Not included

- Attaching screenshots from the app to an owner verdict. Check programs can
  return evidence files for the agent run.
- A verdict entered inside the app. The owner still records it in the Reviews view.
- The owner-review gate itself, which is [its own story](intake-review-gate.md).
  This story no longer depends on it: launching needs only the review contract.
- Windows. Review operations need POSIX process groups and file locks.

## Test plan (RC)

The tests run end to end against a neutral project with fixture programs. For the
release candidate, a person should also open a real app that hands documents to an
already running instance, and confirm its copy is kept until released.

## Named tests

- `tests/test_review_launch.py::test_launch_stages_a_copy_and_original_bytes_unchanged`
- `tests/test_review_launch.py::test_undeclared_operation_is_refused`
- `tests/test_review_launch.py::test_prune_skips_a_copy_with_a_live_holder`
- `tests/test_review_launch.py::test_served_launch_needs_csrf_and_the_current_plan`
- `tests/test_review_launch.py::test_preverify_never_turns_a_gap_into_a_pass`
