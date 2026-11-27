# Continuity: Vizzer story graph build

## Goal

Tasks 0–12 of [the plan](../../docs/superpowers/plans/2026-11-27-story-graph.md) committed on
`claude/story-graph-20261127`, each with named tests green, a review verdict and a commit; Spurious Interrupt
installed and seeded; final report to the owner. No push, PR or merge until the owner says.

## Constraints

- Design: [story graph design](../../docs/superpowers/specs/2026-11-26-story-graph-design.md). Plan Global
  Constraints and Review Focus apply to every task.
- Models: Opus orchestrates; Sonnet implements and reviews; Haiku read-only.
- Scoped tests only; at most two runs per side; log every run.
- Writes in `/Users/ryders/Documents/Spurious Interrupt` only under `vizzer/` and `Spurious Interrupt - viz/`.

## Key Decisions

- 2026-11-27: Codex review tier replaced by Sonnet high-effort review on Tasks 1, 2, 4, 7 (owner asked for
  Opus/Sonnet/Haiku only). Report it.
- 2026-11-27: Branch upstream unset so nothing pushes by accident.

## State

- [x] Worktree `~/Developer/GitHub/vizzer-story-graph-20261127` from `origin/main` c71f242; design and plan
  committed a54f948.
- [x] Task 0 spec Stories and contract — a13adcb; refresh/check exit 0.
- [x] Story assessment (b) — 6 Stories high surprise (store, seed, view, editing, alternates, node folders), 2 med.
  Guard tests from it added to the plan (marked "(assessment)"). Per the build prompt, high-surprise Stories are
  held for the owner's ruling: AWAITING OWNER since 2026-11-27.
- [x] Owner ruled 2026-11-27 "start with your recs": 1 yes, 2b, 3b, 4c, 5a, all of 6. Plan 7324122, spec 01b2e00.
- [x] Task 1 model — 876a8d7, 8e24f0e, c36451f. 34/34 on 3.12 and 3.9 (orchestrator rerun); two Sonnet-high
  review rounds (cap reached); final edge fixes verified by rerunning reviewer's 2032-doc fuzz.
- [~] Task 2 store — 6e8138f + fix 16efea4; 86/86 (store+model) 3.12, 50+36 on 3.9 (orchestrator rerun). Review r1
  found 10 (id overwrite, stuck user, agent undo of owner values, undo resurrection, symlink restore…), fixed.
  Review r2 running (required: locking/undo).
- [x] Task 3 CLI — 065403e; 7/7 3.12+3.9 (orchestrator rerun); Sonnet review: no blocking findings.
  Carry to Task 5 lane (same file): `_story_check` must also catch OSError (read-only store) → message, exit 2.
- [~] Task 4 seed — checkpoint 23dd17a; 17/17 3.12+3.9; seed+cli 24/24 (orchestrator rerun). Uses store privates
  for origins. NEXT after store r2: store lane adds agent ops `add_origin`, `set_wiki_state` and batch-local `ref`
  (`@ref`) so seed is ONE apply (one undo reverts a seed); seed lane then drops privates, adds transitive
  placement (a page/package not linked by an outline row takes the movement of the first placed page linking
  it); contract: Origin.file is a path inside the node folder. Then the high-effort seed review.
  Designer calls to report: wiki_state ignores prompt text (prompts say "open" constantly).
- [x] Task 2 store round 3 — e89d9c5: hidden cycles, int caps, undo depth 100, undo keeps top-level fields,
  shared-folder delete refused, .lock 0644, add_origin/set_wiki_state/batch refs. 115/115 3.12 and 3.9
  (orchestrator rerun, incl. seed). New ops get their review with the seed (store review cap reached).
- [~] Task 4 seed round 2 — ade82b7: one apply via refs, no store privates (grep clean), transitive placement,
  copy_errors in SeedReport. 28 on 3.12, 20+8 on 3.9 (orchestrator rerun). No true red-first run (author said
  so). High-effort review of store ops + seed running. TODO after the Task 5 lane frees cli.py: CLI must print
  SeedReport.copy_errors (needed before the real seed in Task 12).
- [x] Task 5 summaries — 1ebfdb1 + review fixes b81899f; 33 (summaries+cli+4 install) on 3.12, 21 on 3.9
  (orchestrator rerun). Review: no blocking; fixes 1,2,3,5 done (red 5 → green). Dotted-key
  `story_graph.store` isn't read by the bundled TOML parser at all (consistent: no note, no story mode).
  Finding kept as designed: stale summary on a node later cut short stays stale until pinned.
- [x] Task 6 thumbnails — d97295e; 7/7 3.12 and 3.9 (orchestrator rerun; 3.9 runner gained mark.skipif and
  monkeypatch). Review folded into Task 7's (T2) review.
- [→] Task 7 served routes — Sonnet lane running.
- [x] Task 8 steps 1–3 layout.js — d49d600 + fix bd756f1; 27/27; reverse-chain 7.7–10.8 ms (orchestrator rerun).
  Mutation review: 11/26 survived → tests added; author reran mutants (only equivalent m5, m8 survive).
- [ ] Tasks 4–7, 8 (steps 4–6), 9–12

## Spurious Interrupt inventory (Haiku, 3 claims spot-checked true 2026-11-27)

- 9 outline rows; 10 scene READMEs; 53 prompt files (00–27 + lettered variants are the LA opening, movement 8).
- Beat lists: `opening-scene.md` "## Beats" (14 numbered items 0–13) and
  `sections/hacker-campaign/beats-wealth-arms-and-oddities.md` "## The beats" (10 `###` headings, plus
  `beats/01–10` files). Task 4 lane must accept `###` headings under a beats anchor, not only list items.
- Multi-prompt `.md` packages (`tokyo-tsunami-rebuild-pairs`, `prototype-emergency-launch-sequence`,
  `kai-years-beats`, `la-grav-failure-chase-pairs`, …) hold several numbered sections: one shot per `## N —`
  section, not one per file.
- Nothing maps a shot file to a beat explicitly, so most shots land under placeholders; the inventory's guesses go
  to the owner as suggestions in the Task 12 report, not into the graph.
- Duplicates: `opening-midjourney.md` embeds prompts 00–27 verbatim except 10 and 26a (different text).
- Stated alternatives: la-grav-failure A/B; 24 vs 24a; 12a's six versions.

## Findings list (for final report)

- Task 2 fix lane saw 3 tests in test_story_graph_cli.py fail in `_synced` (render exit 2) during the concurrent
  Task 4 cli edit; re-run after Task 4 lands.

- Out of diff: tests/test_cli.py::test_sync_render_check_archive line 36 "drift in constellation.html" at 065403e; not diagnosed (rule).
- Task 3 review: `check` hides story lines when the core check already fails (exit still non-zero); `check` recreates missing empty node folders under the lock (by design).

## Open Questions

- Resolved 2026-11-27 by owner (all recommendations). Still owed to him: the real-seed dry-run before writing.

- UNCONFIRMED: disk has 13 GB free (98% full) at start.

## Working Set

- Worktree: `/Users/ryders/Developer/GitHub/vizzer-story-graph-20261127`
- Engine: `python3 vizzer/engine refresh`, `python3 vizzer/engine check`
- Tests: pytest is NOT installed for system Python; use `/Users/ryders/Developer/GitHub/project_vizzer/.venv/bin/python -m pytest -p no:cacheprovider` (3.12). Python 3.9 check: `/usr/bin/python3 -I <scratchpad>/py39/run39.py "$PWD" <test module>` (tmp_path-only tests). `node tests/<file>.cjs`.
