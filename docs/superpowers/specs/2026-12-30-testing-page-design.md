# Testing page (design)

Status: approved by the owner on 2026-12-31. Built in steps, one Story each.
Created: 2026-12-30

## Intent

The owner, 2026-12-30: "need a strategy for human testing. (me) and machine testing where
mechanical tests can be automated ... and human centric testing is targeted at me ... testing
needs to be tracked in vizzer as well to understand coverage and blind spots."

The page answers three questions for one project:

1. What have machines proved, and on which commit?
2. What has the owner judged, and on which build?
3. What has nobody checked?

It also gives the owner one short list to test next.

## Already decided by the owner (2026-12-30)

- The facts are **worked out from records**. Nobody keeps a list
  (`question:testing-coverage-approach`).
- The owner tests **the main jobs plus what changed visibly**, and ten minutes of free use,
  about 20 minutes a session (`question:owner-release-test-scope`).

## Approaches considered

| | Gives | Costs |
|---|---|---|
| **Work it out from records (chosen)** | Cannot drift, works for every project | Each project's test run has to hand over its results once |
| A coverage table kept by hand | Quick to start | Goes out of date unnoticed |
| A separate testing tool | More features | A second place to look, which knows nothing about stories |

## What the owner sees

```
Testing                                             last build tested: 412

  Next for you: 7 rows, about 15 minutes                 [ Start testing ]

  Area        Machines             You                         Blind spots
  Drawing     41 of 50 passed      2 of 6 jobs passed          4
  Colour      12 of 12 passed      not tested                  1
  Export      11 of 18 passed      passed on 398, out of date  9

  Blind spots (14)
    Export PDF        shipped 12 Nov, no test is named
    Colour wheel      changed 3 Dec, you last judged it 25 Oct
    Save a copy       its test is named, but no run is recorded
```

(Made-up figures.)

- An area opens to its stories, and a story shows its tests, their last results and the
  owner's verdicts.
- "Start testing" opens the existing review page at the first row. This page records nothing
  itself.
- A figure that is not known reads as unknown, never as 0 and never as passed.

## Records

### 1. Tests a story names (names exist, matching is new)

Stories already name their tests. New is that vizzer reads those names from the story's test and
acceptance sections (a file path, a path with a test name, or a class with a test name) and
looks for them in the project's test files. A name that fits several tests, or that vizzer cannot
read, is shown as unknown. A name marked "(planned)" is not a test yet.

### 2. Test results (new)

One command turns a finished test run into results:

```
vizzer results add <file> --commit <sha> --target <name>
```

- It reads JUnit XML, which pytest, Playwright and most runners already write, and the JSON that
  Apple's `xcresulttool` gives for a Swift run. No project has to invent a format.
- `--target` says where it ran, for example `mac` or `ipad`. The same test can pass on one and
  fail on the other, and both are kept.
- It keeps the newest result for each test and target: passed, failed or skipped, with commit,
  date and duration. Runs can be partial: tests that were not in the run keep their older result.
- The file is `vizzer/test-results.json`, outside git, because it changes with every run.
- A project adds this one line to the end of its test script. That is the one-time change.

### 3. The owner's verdicts (exists, gains two fields)

Vizzer's review plans and run records. A run record today does not say which build was tested,
so it gains two optional fields: the build (number and commit) and the target. Records without
them stay valid and show as "build not recorded".

The main jobs become one review plan per app. Ten minutes of free use is one row in that plan:
its notes become stories or fixes. Only a verdict the owner gave counts as the owner's.

A project that keeps its verdicts in another form gets a reader for it. Vizzer never rewrites
that project's record.

### 4. Merged changes (exists, with limits)

Vizzer records merges with their stories and files. Three limits, which the page must respect:

- A merge may name no story. Such merges are counted on the page as "changes no story names".
- "Visible" there means that the merge touched product source, not that a user can see it. It is
  used as it is. A story can say `Visible: no` to leave the owner's list.
- Old entries are dropped. When the record does not reach back to the check, the page says that
  it cannot tell whether the check is still current.

## States of one story

There are two states, always shown side by side, so neither can hide the other.

**Machines**, per target (Mac and iPad are never mixed):

| State | Rule, first match wins |
|---|---|
| Not checked | No test is named |
| Test missing | At least one named test does not exist |
| Failed | The newest result of a named test is a fail |
| Not run | At least one named test has no result here, or was skipped |
| Out of date | All passed, and later a merge naming the story landed or a named test's file changed |
| Passed | All named tests passed |

**You**:

| State | Rule, first match wins |
|---|---|
| Nothing to judge | No review row covers it |
| Failed | Your newest verdict is a fail |
| Out of date | You passed it, and later a merge naming the story landed |
| Passed | Your newest verdict is a pass |
| Skipped | You skipped it |
| Ready | You have not judged it, and the row can be offered (see the next list) |
| Held | You have not judged it, and the row cannot be offered yet. The reason is shown |

## Blind spots, in this order

1. A machine or owner fail with nothing recorded after it: no note and no follow-up. For a machine
   fail this means that no newer run exists.
2. Shipped, and no test is named.
3. A test is named, and it does not exist.
4. Shipped with a merge that touched product source after the owner's newest verdict, and no
   review row covers it.
5. Checked, then changed.
6. A test exists, and no run is recorded.
7. A row has been ready for the owner for more than 14 days. Vizzer writes down the day a row
   first became ready.

A story appears once, with all its reasons together. Until a project has recorded its first
results, number 6 and machine fails are one line that says so. Otherwise the first day would
list every story.

## The owner's next list

Main jobs not passed on the current build come first, then product changes with no verdict,
newest first. It holds at most 10 rows; the rest waits and is counted. Mac and iPad are separate
lists.

A row is offered when its named tests passed on that same target and nothing unbuilt or
undecided is behind it. A row that only a person can judge names no test and says so
(`Machine check: none, because ...`). It is offered as well, marked "no machine check".

## Order of building

Each step is merged and usable before the next.

1. The page with named tests, the owner's verdicts, and blind spots 2, 3, 4, 5 and 7, as far as
   the records reach. Projects with reviews switched off see the machine half.
2. `vizzer results add`, the machine states, and blind spots 1 and 6. Vizzer's own test run is the
   first to use it.
3. Build and target in the run record, the main jobs as review plans, and "Next for you". I draft
   the main jobs for each app and the owner corrects them.
4. One count on the hub's block for each project: rows waiting for the owner to test.
5. Projects that run their own copy of the engine: the hub's engine reads their records and
   shows the page for them.

## Not included

- Running tests from the page.
- Code coverage in percent of lines. It says which lines ran, not whether a feature works.
- Changing any project's test suite, or deciding which tests are good.
- Blocking a merge or a release. The page informs; the owner decides.

## What would make this a failure

- A green figure that nobody can trace to a run or a verdict.
- A list so long that nobody reads it.
- Any step where somebody has to update coverage by hand.

## Checks

- Every state and every blind spot has a test with records that lead to it, and one that comes
  close and does not.
- A missing, old or unreadable record gives "unknown".
- The page opens and reacts within 60 ms on a project with 1,300 stories.
- The first version is compared by hand with 20 stories picked at random from a real project.

## My calls, for the owner to correct

- Results stay out of git. The cost: a run on another computer is not seen here until there is
  one hub for all computers, or its results file is copied over.
- A row for the iPad needs its tests passed on the iPad. A pass on the Mac does not stand in.
- "Out of date" follows merges that name the story. A change that breaks a feature without naming
  its story is not noticed by this rule; only the tests notice it.
- 10 rows and 14 days are first guesses, to be adjusted after three sessions.
