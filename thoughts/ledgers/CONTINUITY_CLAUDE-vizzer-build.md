# Continuity — vizzer build

## Goal
(Reset 2026-12-20; the v0.1.0 goal below shipped long ago.) Ship the specced product-loop
queue with parallel lanes, each via BPAM, each Story flipped to shipped only on named-test
evidence:
1. journey-readiness-gates (part 1 readiness/marks/threads; part 2 ordered stage layout)
2. react-view-platform (React 19 + Base UI + shadcn + Tailwind + TanStack, prebuilt bundles)
3. feedback-app-store-connect (optional ASC config, private cache, themes)
4. interface-copy-inventory (python adapter now; TanStack table after platform)
5. help-source-briefs (after 3 and 4), product-wiki (after briefs + platform)
6. react-view-migration (one view at a time, constellation last)
Done = all of the above shipped with green CI, served vizzer updated, worktrees cleaned.

## Constraints
- Spec: docs/superpowers/specs/2026-08-06-vizzer-portable-spec-views-design.md (approved)
- Plan: docs/superpowers/plans/2026-08-06-vizzer-implementation.md (tasks T1-T15, test code is the contract)
- Python ≥3.10 stdlib-only runtime; deterministic outputs; no private-project/personal content (public repo, MIT)
- Delegation: codex implements marked lanes; Claude verifies artifacts + commits; cross-vendor review before done
- Test runner: .venv/bin/python -m pytest tests/ -q (venv is py3.12 via uv; system python3 is 3.9 — too old)

## Key Decisions
- Derived-graph-file model (vizzer-graph.json committed; sources stay truth; conflicts visible, never silent)
- Distribution: vizzer.pyz installer that VENDORS engine into <project>/vizzer/engine (run: python3 vizzer/engine <verb>)
- Config: bundled TOML-subset parser (tomllib is 3.11+, floor is 3.10)
- Constellation "now" = max last_touched (deterministic, no wall clock)
- archive verb: opt-in, --yes required, default scope todos only, target gitignored
- README release URL assumes public repo github.com/rydersd/vizzer — CONFIRM actual repo name at push time

## State
- Done:
  - [x] T1 model  [x] T2 config  [x] T3 gitmeta+conftest  [x] T4 spec_tree
  - [x] T5 ledgers  [x] T6 loose_docs  [x] T7 todos  [x] T8 reconciler
  - [x] T9 registry+roadmap+feature-index  [x] T10 dashboard+completion-sheet
  - [x] T11 ledger-table+manifest  [x] T12 constellation (Claude port, zero source-project refs)
  - [x] T13 CLI+mixed fixture+goldens (goldens eyeballed)  [x] T15 pyz+CI+README
- Now: [→] T14 installer — codex RETRY in flight (first attempt died with zero artifacts;
  one-retry-then-reroute rule active: if retry fails, implement inline from plan's test contract)
- Next: full suite re-run (T14 touches cli.py → re-verify pyz test), commit T14,
  then `codex review` cross-vendor pass over whole repo, fix findings, done-report.

## Open Questions
- UNCONFIRMED: public repo name/remote (README says github.com/rydersd/vizzer)
- Cosmetic backlog: dashboard shows 0/0 bars for ledger/todo groups (noted at T13 eyeball, deferred)

## Working Set
- Branch: main (13 commits, all tasks committed individually, no attribution)
- 33 tests green pre-T14; plan checkboxes NOT ticked in plan file (state tracked here + git log)
- Codex lane pattern note: 3 lanes (T8/T10/T13) reported "killed" AFTER completing —
  always verify artifacts, not exit codes. T14 attempt 1 was a true empty death.

## 2026-12-20 parallel lanes
- [x] friction-patterns (PR #67) merged; docs/React/journey Stories promoted (PR #69)
- [x] journey-readiness-gates part 1 merged (PR #70, 24036ba)
- [x] journey-readiness-gates SHIPPED: part 2 PR #72 (6661909), status PR #74; 7 named tests pass on main
- [x] interface-copy-inventory python half merged PR #71 (a3fa227); story stays specced until the copy table lands
- [x] feedback-app-store-connect SHIPPED: PR #73 (35e2b6c), status PR #76; 13 named tests pass on main. Live ASC path for crash submissions unverified until a real capture
- [x] react-view-platform SHIPPED: PR #75 (0f5194f), status PR #77 (d019988); 3 named selectors pass on main
- [→] interface-copy-inventory: copy table PR #79 merged (454d5c1); all named selectors pass on main (py 17+1 skip, bundles 1, vitest 3); status PR #80 awaiting CI
- [→] help-source-briefs PR #78: round-2 sol review fixed 3/4 test-first (f62b98d); reverted CLI-wide stderr move (broke test_cluster_level). Review cap reached. Awaiting CI
- Deferred finding (no findings log in repo yet; noted on PR #78): help_briefs symlink-swap race between containment check and _atomic_write
- [ ] Wave 3: product-wiki, react-view-migration
- Open flake: dossier smoke test failed once under load; passes alone with and without the layout diff
- Follow-up candidate: golden embeds a source-derived hash, so every src change drifts it (papercut 7c24b946)
- Lane rule: Claude writes RED tests and verifies; Codex implements in its own worktree; T1/T2 review per tier.
