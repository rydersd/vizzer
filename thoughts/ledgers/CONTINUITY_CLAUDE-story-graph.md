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
- [ ] Tasks 1–12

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

## Open Questions

- AWAITING OWNER: proceed past high-surprise holds; seed shot packaging (Q3); audience intercutting (Q4);
  seeded state (Q2); Vizzer note in Spurious Interrupt AGENTS.md (Q6); splits (Q8–Q11); rename UI (Q12);
  roll-ups (Q13); product identity (Q1). Defaults taken without asking: Q5 lanes always, Q7 multi-step undo.

- UNCONFIRMED: disk has 13 GB free (98% full) at start.

## Working Set

- Worktree: `/Users/ryders/Developer/GitHub/vizzer-story-graph-20261127`
- Engine: `python3 vizzer/engine refresh`, `python3 vizzer/engine check`
- Tests: `python3 -m pytest tests/<file>::<test> -v`; `node tests/<file>.cjs`
