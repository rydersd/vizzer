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

- [x] 2026-11-30 SI moved out of iCloud: working copy is now `~/Documents/Projects.nosync/Spurious Interrupt`
  (1480 files, sha256 identical before/after/copy). The old `~/Documents/Spurious Interrupt` is left in place until
  the owner rules on deleting it (deleting removes it from iCloud on every device). Server runs from
  `~/vizzer-server/serve.sh <root> 59605` (copies the project's engine first, skips iCloud ` 2` duplicates); deploys
  now target the new root: stop server → install.update(new root) → refresh → check → serve.sh. Cause of the
  11-30 outage: iCloud duplicate `layout 2.css` in the engine (409). Cold-load stall gone (0.13 s first load).
- [ ] LocalCluster story `share-a-project-folder.md` proposed on branch `story/share-project-folder` (737efff,
  worktree `~/Developer/GitHub/localCluster-project-share`); awaits owner approval + assessment before build.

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
- Seed+store-ops review r1 (Sonnet high): NOT READY — blocking: non-UTF-8 file crashes planning; re-seed
  duplicates (script-only page; duplicate `## N —` headings). Fix round sent to seed lane covering 1,2a,2b,3,5–11.
  A second review round is allowed (correctness findings). Owner questions for the final report: re-seed
  brings back a node the owner deleted (no tombstone); editing a beat's title creates a second beat.
- [x] CLI prints copy_errors — 0009575.
- [~] Task 7 served routes — 5661793; 29 on 3.12, 3.9 import check (runner lacks fixtures). Upload hack replaced
  by ServeRequestContext.read_body. Review (with Task 6) running, Sonnet high.
  Note for Task 10: page must encode `vo+sounds` as `vo%2Bsounds`.
- [x] Task 6+7 review fixes — 7e16130; 48 on 3.12, thumbs 11 on 3.9 (orchestrator rerun).
- [~] Task 8 steps 4–6 view — 39ad7e9; 9 render+smoke, 27 layout (orchestrator rerun). Smoke timing on 1450 nodes:
  max 7.2 ms sync / 17.2 ms frame (author, two runs agree). Smoke uses a Node mock of the routes, not the real
  server: the real server gets exercised in Task 12. Review (T1 Sonnet) running.
- [~] Task 9 editing/alternates/rename + Task 8 review fixes — fd9ad7c (1731+ lines); orchestrator rerun: 10
  render+smokes (incl. live edit smoke vs real server), 27 layout, 29 edit, 17 canvas. Interactions ≤47 ms total
  (author, 2 runs). CSRF token now from GET /api/story-graph (area-chat fallback removed). Review (Sonnet high,
  T2 >400 lines) running.
- [→] Task 10 sidebar panels + wiki-says — given to the Task 9 lane (owns the assets); review fixes fold in.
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
- Out of diff: src/vizzer/cli.py `_read_json_body` doesn't catch RecursionError (POST `[`×100000 with CSRF → dropped connection), pre-existing at 5661793; not fixed (rule).
- 2026-11-27 Task 8 review: 1 blocking (thumb queue stalls after transient errors) + 9 non-blocking; fixes folded
  into the Task 9 lane (it owns canvas.js); /node mtime + text=0 to the http lane. Pull route unchanged fix 37d3aeb.
  Designer note for report: thumbs cached at 256 px are drawn up to 2x thumb_px (192 CSS px, 384 device px on
  retina), so picked thumbs are slightly soft on retina; kept per the approved design's single 256 px cache.
- Open flake: tests/test_story_graph_http.py setup `main(["refresh"])` returned 2 (32 failed) once while another lane was mid-edit on render assets; did not recur in 2 runs. Commit 37d3aeb..HEAD.
- [x] Task 4 seed — final commit 20a0560 (after 382dd87): reviewer r2 "ready for dry-run"; rounds 3+4 verified by
  rerunning reviewer probes q1–q5 (cap reached). Heal only empty nodes or with --heal; atomic writes.
- Open flake: tests/test_story_graph_seed.py+cli 4 failed once on 3.12 while the Task 9 lane edited render
  assets; second run 51/51. Not diagnosed (rule).
- Taste pass (Opus, 2026-11-27, screenshots in scratchpad/taste/): to send with the Task 10 review fixes —
  T1 summaries truncated to ~1.5 lines on cards (the core value): show the full ≤320-char summary at each band's
  readable zoom, trim the meta line; T2 fit content to view on load and band change (movement band shows 2 tiny
  cards in a corner); T3 the 2× chosen alternate scales its text too — enlarge the image only; T4 toolbar hint text
  truncated — move to a "?" popover; T5 "candidate" badge + "loading · filename" on every card is noisy — quiet
  placeholder, subtle dashed border for candidates; T6 frame labels clipped when the frame starts off-screen — pin
  to the visible left edge; T7 sidebar may show a node not drawn at this band — say so.
- Owner decisions to queue: (a) reorder by drag among linked nodes: refuse with a notice (built) vs rewrite links;
  (b) big-graph edit round trip >60 ms (server apply ~45–50 ms on 1465 nodes) and upload/pin fsync 17–75 ms;
  (c) re-seed resurrects owner-deleted nodes; (d) renamed beat title → second beat on re-seed.
- [~] Tasks 9+10 review fixes + taste T1–T7 — cb89cab; orchestrator rerun 10 render+smokes, cjs 27/35/21/20.
  Taste re-check on taste2 screenshots: summaries now full, quieter candidates, image-only 2×; nit left: meta line
  wraps unevenly. Final review round (r2) of cb89cab running.
- [→] Server perf lane: graph read cache in story_graph_http (big graph: apply 45–80 ms, node lookups 120–235 ms
  under 12-way concurrency → a drag took ~300 ms). Owner trade-off only for what remains after it.
- [→] Task 11 keyboard — assets lane.
- Open flakes (author, Task 9/10 batch): edit smoke rename totalMax 169 ms once; one SG_SHOTS render run failed
  once; both passed on rerun.
- [~] Task 11 keyboard — built, uncommitted (keys.js, keys.cjs 11/11; arrow step <1 ms client on 1465 nodes).
  Commit held: edit smoke's group round trip 101.7 ms twice while the perf lane edits http and benchmarks (void
  timing). Rerun when perf lane lands. Uncommitted seed/summaries edits = perf lane's optional `graph=` params.
- [~] Task 11 keyboard — afbe41a. Edit smoke fails only on server round-trip timing (67–102 ms, page 0–0.2 ms);
  perf round 2 (engine-check memo in cli.py, from_dict copy=False) running. Rerun the smoke once after it.
- [x] Server read cache — 2db30d3 (GET graph 50→20 ms, node 27→17 ms; engine check 16–18 ms/request remains).
- [x] Perf round 2 — 8801240: engine check re-reads only changed files (16–18 → 2.3 ms), from_dict copy=False for
  freshly parsed data. 1450 nodes: apply 49→24 ms, GET graph 3.6 ms, node ×12 249→38 ms. Orchestrator rerun 157
  (3.12) + 101 (3.9); Task 11 edit smoke now passes. Review (locking/shared state → required) running.
- [→] Task 12 step 1 story-only shell + README — assets lane.

### 2026-11-27 Task 12 step 2 gate (install into SI)
- [ ] BLOCKED on owner ruling. `install()` always writes SI-root `.gitignore` (`_ensure_local_state_ignored`); serve/refresh write SI-root `.vizzer/` (`runtime_path` is configurable in vizzer.toml, but `developer_store.py:42`, `evolution.py:53,173`, `radar.py:80` are hardcoded). Both are outside the allowed paths (vizzer/, viz folder, AGENTS.md after backup). Option B is not possible without code changes. Nothing written to SI yet; viz folder and vizzer/ still absent.
- [x] Perf review round 2 (sonnet, non-author) on 705dc31 incl. 7a7ae89: all 4 round-1 findings fixed, no regressions, verdict ship. Reviewer ran test_render_identity + test_story_graph_http: 62 passed (single run). Non-blocking: a server started during constant package churn refuses until restart (conservative); stale _memo entries for deleted paths (negligible).
- [x] 2026-11-28 Task 12 step 2: owner said "yes install" (option A: .gitignore + root .vizzer/ allowed). AGENTS.md backed up to `Spurious Interrupt - viz/backups/AGENTS.md.2026-11-28.bak` (sha256 1bf30149… matches). Install exit 0, 0.45 s; AGENTS.md diff = managed block only; .gitignore 3 lines; vizzer/ 6.2 MB. Hash before/after install (1177 files, excl. vizzer/, viz folder, .vizzer, .gitignore, AGENTS.md): 0 added, 0 removed, 9 changed — all .DS_Store (Finder). First hash took 35 min wall / 1.3 s CPU (iCloud fetch, likely).
- [→] Step 3: dry-run exit 0: 136 nodes, 166 files, 0 duplicates, 11 unplaced, 14 placeholders. Full output in scratchpad si-install/seed-dry-run.txt. Waiting on owner go. 40 numbered opening-scene prompts land in an unplaced "Numbered prompts" scene (only 22 is linked from a beat).
- [x] 2026-11-28 Step 3 seed (owner: "seed story graph"): exit 0, 0.36 s, 136 nodes, 166 files, 0 duplicates, 11 unplaced, 14 placeholders. Hash before/after seed (1177 files): identical, .DS_Store included. `check: up to date`. Report: scratchpad si-install/seed-report.txt.
- [→] Step 4: 94 text nodes pending summaries; sonnet writer lane drafting to scratchpad si-install/summaries.json.
- Open Questions: UNCONFIRMED: owner said "learn during seed" — meaning not yet clarified.
- [x] 2026-11-28 Step 4: 94 text summaries (sonnet lane, 7/7 spot-checks OK) + 38 roll-ups over 3 more passes (opus; placeholder scenes reuse their single beat's text). `pending` = 0, `check` exit 0. Papercut: roll-ups surface one layer per `pending` pass (4 passes total).
- [x] Found + fixed: `refresh` (used by install) never wrote story-graph.html → 404 on fresh install. RED test then fix, 65a4813; 8 scoped tests pass. Live SI was unblocked with `render`.
- [x] Step 5: served at http://127.0.0.1:59605/story-graph.html (background shell). Live timing (single run, headless Chrome, DPR 2, 136 nodes): load→cards 528 ms; frame max pan 15.9, zoom 17.0, cross-band 13.3, select 15.6 ms; all < 60.
- Findings (not fixed): unplaced panel overlaps the right-most cards at movement level; SI has ~9 images, so cards show "no image" (renders live outside the project).
- [→] Owner asked "learn matching while seeding". Spike (read-only, scratchpad spike-align/align.py): in-order alignment of 41 numbered prompts to 14 opening beats by word overlap ≈ 33/41 plausible; misses cluster at 01–06 (pulled to the Deadpan beat) and 21 grub jump. Needs a story before build (§3).
- [~] 2026-11-28 Task 13 (story-graph-seed-suggestions, specced 753e49b; owner rulings: "seed can suggest. put them in questions", "use vizzer's question mechanism… show them on the graph", "answers get recorded in the wiki"). Sonnet lane commits 657d5c2 (backend) + 24fc096 (view). Orchestrator rerun: 67 passed (questions, seed, question_http, question_answers, browser smoke), single run. Deviations: id `question:sg-place-<node>` (Vizzer kind:slug rule); 3 options not 4 (model.py caps 2–3) → owner question; prompt without literal angle quotes. Open flake: browser_story_graph_smoke.js:238 DPR assert, once in a 98 s combined run (implementer), pre-existing section. Codex terra-high review running (T2).
- [~] 2026-11-28 Task 13 after Codex round 2 (cap reached): rework d357189 = store-owned `<store>/questions.json` (seed never writes the activity feed), server-side regenerated validation in place(), `<store>/question-applications.json` state, reconcile before duplicate 409. Orchestrator rerun 200 passed (single). No third review run: owner question pending (cap vs locking-touch rule).
- [x] Deployed to SI: server stopped, `update` (AGENTS.md unchanged), refresh wrote story-graph.html (fix live), re-seed: 0 new nodes, 40 placement questions; hash before/after re-seed identical (1177 files). Served /api/questions = 40 in 23 ms; "? 40" mark on Numbered prompts tray entry. Timing run 2 (single): frame max 17.9 ms, load→cards 247 ms. Server: http://127.0.0.1:59605/story-graph.html (background).
- Spec wording to amend (owner approval): questions live in `<store>/questions.json`, not the feed; id `question:sg-place-…`; 3 options (pending ruling); no refresh after seed; new `question-applications.json`.
- Observation: the second-choice beat ignores story order (e.g. 00 coffee shop → 2nd choice "Grav-system failure"); it is the next-best score anywhere.

### 2026-11-28 — Task 14: edge add + minimap
- [~] Stories specced: product-spec/stories/story-graph-edge-add.md, story-graph-minimap.md (owner "a" = top/bottom are branch lanes).
- Commits 756e57b (red), f41f0ed (impl), 14c7c55 (Codex r1 blockers: drawn-sequence neighbours, group endpoints), bf3757d (Codex r2 medium: cross-parent neighbour; unreviewed, cap reached).
- Orchestrator rerun on bf3757d: node edit/layout/canvas 0 FAIL; test_render_story_graph.py 15 passed.
- Deployed to SI: install.update + refresh; hashes identical except .DS_Store; AGENTS.md unchanged; server restarted on 59605; live screenshot shows the minimap bottom-left.
- Open: help text omits + and minimap; minimap not tested after level change/graph reload; edit smoke ran 3x (over the 2-run cap).

### 2026-11-29 — owner: "+ doesn't appear on hover", "adding failed"
- Cause 1: hover band was inside-only (10 px); 6 px outside gave nothing. Fixed 5060bf2 (band 10 px in / 14 px out). Orchestrator rerun green; live probe now hovers 6 px outside all tested sides.
- Cause 2 (adding failed): I stopped the server for the update; then updating the engine under a running server left it refusing every request with 409 ("package bytes changed" / "engine changed without updating RENDER_ID") until a stopped-server update + refresh + restart. Rule for SI deploys: stop server → update → refresh → check → start. Never update under a live server.
- Open finding: GET /api/story-graph stalled >8 s twice on 2026-11-29 ~14:20 on the long-running single-threaded server (broken pipes in log); not reproduced after restart.
