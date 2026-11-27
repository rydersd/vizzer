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
- [ ] Task 0 spec Stories and contract
- [ ] Story assessment of the eight Stories
- [ ] Tasks 1–12

## Open Questions

- UNCONFIRMED: disk has 13 GB free (98% full) at start.

## Working Set

- Worktree: `/Users/ryders/Developer/GitHub/vizzer-story-graph-20261127`
- Engine: `python3 vizzer/engine refresh`, `python3 vizzer/engine check`
- Tests: `python3 -m pytest tests/<file>::<test> -v`; `node tests/<file>.cjs`
